package com.findmycrew.service;

import com.findmycrew.config.DemoProperties;
import com.findmycrew.dto.AuthResponseDto;
import com.findmycrew.dto.ForgotPasswordRequest;
import com.findmycrew.dto.LoginRequest;
import com.findmycrew.dto.LogoutRequest;
import com.findmycrew.dto.MessageResponseDto;
import com.findmycrew.dto.RefreshTokenRequest;
import com.findmycrew.dto.RegisterRequest;
import com.findmycrew.dto.ResetPasswordRequest;
import com.findmycrew.dto.UserDto;
import com.findmycrew.exception.BadRequestException;
import com.findmycrew.exception.ConflictException;
import com.findmycrew.exception.ForbiddenException;
import com.findmycrew.exception.ResourceNotFoundException;
import com.findmycrew.model.PasswordResetToken;
import com.findmycrew.model.User;
import com.findmycrew.repository.PasswordResetTokenRepository;
import com.findmycrew.repository.PushDeviceTokenRepository;
import com.findmycrew.repository.UserRepository;
import com.findmycrew.security.JwtService;
import com.findmycrew.security.TokenSessionService;
import com.findmycrew.security.UserPrincipal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final String CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    private final UserRepository userRepository;
    private final PasswordResetTokenRepository resetTokenRepository;
    private final PushDeviceTokenRepository pushDeviceTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final AuthenticationManager authenticationManager;
    private final JwtService jwtService;
    private final TokenSessionService tokenSessionService;
    private final LocationService locationService;
    private final Environment environment;
    private final DemoProperties demoProperties;

    public AuthService(
        UserRepository userRepository,
        PasswordResetTokenRepository resetTokenRepository,
        PushDeviceTokenRepository pushDeviceTokenRepository,
        PasswordEncoder passwordEncoder,
        AuthenticationManager authenticationManager,
        JwtService jwtService,
        TokenSessionService tokenSessionService,
        LocationService locationService,
        Environment environment,
        DemoProperties demoProperties
    ) {
        this.userRepository = userRepository;
        this.resetTokenRepository = resetTokenRepository;
        this.pushDeviceTokenRepository = pushDeviceTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.authenticationManager = authenticationManager;
        this.jwtService = jwtService;
        this.tokenSessionService = tokenSessionService;
        this.locationService = locationService;
        this.environment = environment;
        this.demoProperties = demoProperties;
    }

    @Transactional
    public AuthResponseDto register(RegisterRequest request) {
        String normalizedEmail = request.email().trim().toLowerCase();
        String normalizedUsername = request.username().trim().toLowerCase();

        if (userRepository.existsByEmailIgnoreCase(normalizedEmail)) {
            throw new ConflictException("An account with this email already exists.");
        }
        if (userRepository.existsByUsernameIgnoreCase(normalizedUsername)) {
            throw new ConflictException("This username is already taken.");
        }

        if (Boolean.FALSE.equals(request.termsAccepted())) {
            throw new BadRequestException(
                "TERMS_REQUIRED",
                "Please agree to the Terms of Service and Privacy Policy to continue."
            );
        }

        User user = new User();
        user.setFullName(request.fullName().trim());
        user.setUsername(normalizedUsername);
        user.setEmail(normalizedEmail);
        user.setPasswordHash(passwordEncoder.encode(request.password()));
        user.setProfileImage(request.profileImageUrl());
        user.setLastActiveAt(Instant.now());
        if (Boolean.TRUE.equals(request.termsAccepted())) {
            user.setTermsAcceptedAt(Instant.now());
        }
        if (request.avatarColor() != null && !request.avatarColor().isBlank()) {
            user.setAvatarColor(request.avatarColor());
        }

        User saved = userRepository.save(user);
        JwtService.TokenResult tokenResult = jwtService.generateToken(saved);
        TokenSessionService.RefreshIssueResult refreshResult = tokenSessionService.issueRefreshToken(saved);
        log.info("Registered new user id={}", saved.getId());

        return new AuthResponseDto(
            UserDto.from(saved),
            tokenResult.token(),
            "Bearer",
            tokenResult.expiresAt(),
            refreshResult.rawToken(),
            refreshResult.expiresAt()
        );
    }

    @Transactional
    public AuthResponseDto login(LoginRequest request) {
        String normalizedEmail = request.email().trim().toLowerCase();

        User user = userRepository.findByEmailIgnoreCase(normalizedEmail)
            .orElseThrow(() -> new ResourceNotFoundException(
                "ACCOUNT_NOT_FOUND",
                "No FindMyCrew account was found for that email address."
            ));

        authenticationManager.authenticate(
            new UsernamePasswordAuthenticationToken(normalizedEmail, request.password())
        );
        user.setLastActiveAt(Instant.now());
        userRepository.save(user);

        JwtService.TokenResult tokenResult = jwtService.generateToken(user);
        TokenSessionService.RefreshIssueResult refreshResult = tokenSessionService.issueRefreshToken(user);
        log.info("User authenticated id={}", user.getId());

        return new AuthResponseDto(
            UserDto.from(user),
            tokenResult.token(),
            "Bearer",
            tokenResult.expiresAt(),
            refreshResult.rawToken(),
            refreshResult.expiresAt()
        );
    }

    @Transactional
    public AuthResponseDto demoLogin() {
        if (!demoProperties.isEnabled()
            || demoProperties.getEmail() == null
            || demoProperties.getEmail().isBlank()
            || demoProperties.getPassword() == null
            || demoProperties.getPassword().isBlank()) {
            throw new ForbiddenException(
                "DEMO_UNAVAILABLE",
                "Demo account sign-in is disabled in this environment."
            );
        }

        String normalizedEmail = demoProperties.getEmail().trim().toLowerCase();
        User demoUser = userRepository.findByEmailIgnoreCase(normalizedEmail)
            .orElseGet(() -> {
                User created = new User();
                created.setFullName(demoProperties.getFullName());
                created.setUsername(demoProperties.getUsername());
                created.setEmail(normalizedEmail);
                created.setPasswordHash(passwordEncoder.encode(demoProperties.getPassword()));
                created.setAvatarColor(demoProperties.getAvatarColor());
                created.setBio(demoProperties.getBio());
                User saved = userRepository.save(created);
                log.info("Provisioned configured demo user id={}", saved.getId());
                return saved;
            });

        authenticationManager.authenticate(
            new UsernamePasswordAuthenticationToken(normalizedEmail, demoProperties.getPassword())
        );
        demoUser.setLastActiveAt(Instant.now());
        userRepository.save(demoUser);

        JwtService.TokenResult tokenResult = jwtService.generateToken(demoUser);
        TokenSessionService.RefreshIssueResult refreshResult = tokenSessionService.issueRefreshToken(demoUser);
        log.info("Demo user authenticated id={}", demoUser.getId());

        return new AuthResponseDto(
            UserDto.from(demoUser),
            tokenResult.token(),
            "Bearer",
            tokenResult.expiresAt(),
            refreshResult.rawToken(),
            refreshResult.expiresAt()
        );
    }

    @Transactional(noRollbackFor = ForbiddenException.class)
    public AuthResponseDto refresh(RefreshTokenRequest request) {
        TokenSessionService.RotationResult rotated =
            tokenSessionService.rotateRefreshToken(request.refreshToken());
        return new AuthResponseDto(
            UserDto.from(rotated.user()),
            rotated.accessToken().token(),
            "Bearer",
            rotated.accessToken().expiresAt(),
            rotated.refreshToken().rawToken(),
            rotated.refreshToken().expiresAt()
        );
    }

    @Transactional
    public MessageResponseDto logout(
        UserPrincipal principal,
        String authHeader,
        LogoutRequest request
    ) {
        String rawAccessToken =
            authHeader != null && authHeader.startsWith("Bearer ")
                ? authHeader.substring(7).trim()
                : null;
        if (rawAccessToken != null && !rawAccessToken.isBlank()) {
            tokenSessionService.revokeAccessToken(rawAccessToken);
        }

        UUID userId = principal != null ? principal.getId() : null;
        if (request != null && request.refreshToken() != null && !request.refreshToken().isBlank()) {
            UUID resolvedFromRefresh = tokenSessionService
                .revokeRefreshTokenAndResolveUserId(request.refreshToken())
                .orElse(null);
            if (userId == null) {
                userId = resolvedFromRefresh;
            }
        }

        if (userId != null) {
            tokenSessionService.revokeAllRefreshTokensForUser(userId);
            String pushToken = request != null && request.pushToken() != null && !request.pushToken().isBlank()
                ? request.pushToken().trim()
                : null;
            pushDeviceTokenRepository.deleteForUserOrToken(userId, pushToken);
            try {
                locationService.stopSharing(userId);
            } catch (Exception ex) {
                log.debug("Logout sharing stop skipped for userId={}: {}", userId, ex.getMessage());
            }
            log.info("Revoked sessions and cleared sharing on logout userId={}", userId);
        }

        return new MessageResponseDto("Logged out successfully.");
    }

    @Transactional
    public MessageResponseDto requestPasswordReset(ForgotPasswordRequest request) {
        String normalizedEmail = request.email().trim().toLowerCase();
        String genericMessage =
            "If an account exists for that email, password reset instructions have been issued.";

        var userOpt = userRepository.findByEmailIgnoreCase(normalizedEmail);
        if (userOpt.isEmpty()) {
            return new MessageResponseDto(genericMessage);
        }

        User user = userOpt.get();
        String rawCode = generateResetCode();
        PasswordResetToken resetToken = new PasswordResetToken();
        resetToken.setUser(user);
        resetToken.setTokenHash(sha256(rawCode));
        resetToken.setExpiresAt(Instant.now().plus(30, ChronoUnit.MINUTES));
        resetTokenRepository.save(resetToken);

        log.info("Issued password reset token for user id={}", user.getId());

        boolean isDevOrTest = environment.acceptsProfiles(Profiles.of("dev", "test"));
        return new MessageResponseDto(genericMessage, isDevOrTest ? rawCode : null);
    }

    @Transactional
    public MessageResponseDto resetPassword(ResetPasswordRequest request) {
        String tokenHash = sha256(request.token().trim().toUpperCase());
        PasswordResetToken tokenEntity = resetTokenRepository
            .findByTokenHashAndUsedFalse(tokenHash)
            .orElseThrow(() -> new BadRequestException("Invalid or expired password reset token."));

        if (tokenEntity.getExpiresAt().isBefore(Instant.now())) {
            throw new BadRequestException("This password reset token has expired.");
        }

        User user = tokenEntity.getUser();
        user.setPasswordHash(passwordEncoder.encode(request.newPassword()));
        userRepository.save(user);

        tokenEntity.setUsed(true);
        resetTokenRepository.save(tokenEntity);
        tokenSessionService.revokeAllRefreshTokensForUser(user.getId());
        log.info("Password updated via reset token for user id={}", user.getId());

        return new MessageResponseDto("Password has been reset successfully.");
    }

    private String generateResetCode() {
        StringBuilder sb = new StringBuilder(8);
        for (int i = 0; i < 8; i++) {
            sb.append(CODE_CHARS.charAt(SECURE_RANDOM.nextInt(CODE_CHARS.length())));
        }
        return sb.toString();
    }

    private String sha256(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] bytes = digest.digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(bytes);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }
}
