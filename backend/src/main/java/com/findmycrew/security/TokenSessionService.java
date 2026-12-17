package com.findmycrew.security;

import com.findmycrew.config.JwtProperties;
import com.findmycrew.exception.ForbiddenException;
import com.findmycrew.model.RefreshToken;
import com.findmycrew.model.RevokedAccessToken;
import com.findmycrew.model.User;
import com.findmycrew.repository.RefreshTokenRepository;
import com.findmycrew.repository.RevokedAccessTokenRepository;
import com.findmycrew.repository.UserRepository;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.JwtException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Manages opaque refresh token issuance/rotation, replay reuse detection,
 * and JWT access token (jti) revocation on logout and password resets.
 */
@Service
public class TokenSessionService {

    private static final Logger log = LoggerFactory.getLogger(TokenSessionService.class);
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    public record RefreshIssueResult(String rawToken, Instant expiresAt) {
    }

    public record RotationResult(
        User user,
        JwtService.TokenResult accessToken,
        RefreshIssueResult refreshToken
    ) {
    }

    private final RefreshTokenRepository refreshTokenRepository;
    private final RevokedAccessTokenRepository revokedAccessTokenRepository;
    private final UserRepository userRepository;
    private final JwtService jwtService;
    private final JwtProperties jwtProperties;

    public TokenSessionService(
        RefreshTokenRepository refreshTokenRepository,
        RevokedAccessTokenRepository revokedAccessTokenRepository,
        UserRepository userRepository,
        JwtService jwtService,
        JwtProperties jwtProperties
    ) {
        this.refreshTokenRepository = refreshTokenRepository;
        this.revokedAccessTokenRepository = revokedAccessTokenRepository;
        this.userRepository = userRepository;
        this.jwtService = jwtService;
        this.jwtProperties = jwtProperties;
    }

    @Transactional
    public RefreshIssueResult issueRefreshToken(User user) {
        Instant now = Instant.now();
        refreshTokenRepository.deleteExpiredBefore(now);

        byte[] randomBytes = new byte[48];
        SECURE_RANDOM.nextBytes(randomBytes);
        String rawToken = "fmc_rt_" + Base64.getUrlEncoder().withoutPadding().encodeToString(randomBytes);

        RefreshToken entity = new RefreshToken();
        entity.setUser(user);
        entity.setTokenHash(sha256(rawToken));
        entity.setSessionId(user.getActiveSessionId());
        entity.setExpiresAt(now.plusMillis(jwtProperties.getRefreshExpirationMs()));
        entity.setRevoked(false);
        refreshTokenRepository.save(entity);

        return new RefreshIssueResult(rawToken, entity.getExpiresAt());
    }

    @Transactional(noRollbackFor = ForbiddenException.class)
    public RotationResult rotateRefreshToken(String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            throw new ForbiddenException("INVALID_REFRESH_TOKEN", "Refresh token is required.");
        }

        Instant now = Instant.now();
        String incomingHash = sha256(rawRefreshToken.trim());
        RefreshToken stored = refreshTokenRepository.findByTokenHashWithUser(incomingHash)
            .orElseThrow(() -> new ForbiddenException(
                "INVALID_REFRESH_TOKEN",
                "Session refresh token is invalid. Please sign in again."
            ));

        User user = userRepository.findByIdForUpdate(stored.getUser().getId())
            .orElse(stored.getUser());

        if (stored.getSessionId() != null) {
            String activeSessionId = user.getActiveSessionId();
            if (activeSessionId == null) {
                throw new ForbiddenException(
                    "TOKEN_REVOKED",
                    "Your session has been signed out or revoked. Please sign in again."
                );
            }
            if (!stored.getSessionId().equals(activeSessionId)) {
                throw new ForbiddenException(
                    "SESSION_REPLACED",
                    "Your account was logged in on another device. You have been logged out."
                );
            }
        }

        if (stored.isRevoked()) {
            // Replay/reuse of an already-rotated token invalidates all active sessions for safety
            refreshTokenRepository.revokeAllActiveForUser(user.getId(), now);
            user.setActiveSessionId(null);
            userRepository.save(user);
            log.warn("Detected refresh token reuse; revoked all sessions for userId={}", user.getId());
            throw new ForbiddenException(
                "REFRESH_TOKEN_REUSED",
                "Session token was already used or signed out. Please sign in again."
            );
        }

        if (stored.getExpiresAt().isBefore(now)) {
            stored.setRevoked(true);
            stored.setRevokedAt(now);
            refreshTokenRepository.save(stored);
            throw new ForbiddenException(
                "REFRESH_TOKEN_EXPIRED",
                "Your refresh session has expired. Please sign in again."
            );
        }

        RefreshIssueResult nextRefresh = issueRefreshToken(user);
        stored.setRevoked(true);
        stored.setRevokedAt(now);
        stored.setReplacedByTokenHash(sha256(nextRefresh.rawToken()));
        refreshTokenRepository.save(stored);

        JwtService.TokenResult nextAccess = jwtService.generateToken(user);
        return new RotationResult(user, nextAccess, nextRefresh);
    }

    @Transactional
    public void revokeAccessToken(String rawAccessToken) {
        if (rawAccessToken == null || rawAccessToken.isBlank()) {
            return;
        }
        try {
            Claims claims = jwtService.parseClaims(rawAccessToken.trim());
            persistRevokedClaim(claims);
        } catch (ExpiredJwtException expiredEx) {
            if (expiredEx.getClaims() != null) {
                persistRevokedClaim(expiredEx.getClaims());
            }
        } catch (JwtException | IllegalArgumentException ignored) {
            // Ignore malformed tokens safely on logout
        }
    }

    private void persistRevokedClaim(Claims claims) {
        String jti = jwtService.extractJti(claims);
        if (jti == null || jti.isBlank() || revokedAccessTokenRepository.existsByJti(jti)) {
            return;
        }
        UUID userId = UUID.fromString(claims.getSubject());
        Optional<User> userOpt = userRepository.findById(userId);
        if (userOpt.isEmpty()) {
            return;
        }
        Instant now = Instant.now();
        revokedAccessTokenRepository.deleteExpiredBefore(now);

        RevokedAccessToken revoked = new RevokedAccessToken();
        revoked.setJti(jti);
        revoked.setUser(userOpt.get());
        revoked.setExpiresAt(
            claims.getExpiration() != null
                ? claims.getExpiration().toInstant()
                : now.plusMillis(jwtProperties.getExpirationMs())
        );
        revoked.setRevokedAt(now);
        revokedAccessTokenRepository.save(revoked);
    }

    @Transactional(readOnly = true)
    public boolean isAccessTokenRevoked(String jti) {
        if (jti == null || jti.isBlank()) {
            return false;
        }
        return revokedAccessTokenRepository.existsByJti(jti);
    }

    @Transactional
    public void revokeAllRefreshTokensForUser(UUID userId) {
        if (userId != null) {
            refreshTokenRepository.revokeAllActiveForUser(userId, Instant.now());
        }
    }

    @Transactional
    public Optional<UUID> revokeRefreshTokenAndResolveUserId(String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            return Optional.empty();
        }
        Optional<RefreshToken> found = refreshTokenRepository.findByTokenHashWithUser(sha256(rawRefreshToken.trim()));
        if (found.isEmpty()) {
            return Optional.empty();
        }
        RefreshToken token = found.get();
        UUID userId = token.getUser().getId();
        refreshTokenRepository.revokeAllActiveForUser(userId, Instant.now());
        return Optional.of(userId);
    }

    public String sha256(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] bytes = digest.digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(bytes);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }
}
