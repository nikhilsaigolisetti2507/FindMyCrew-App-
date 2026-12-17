package com.findmycrew.service;

import com.findmycrew.config.DemoProperties;
import com.findmycrew.dto.AuthResponseDto;
import com.findmycrew.dto.ChangePasswordRequest;
import com.findmycrew.dto.ConfirmEmailChangeRequest;
import com.findmycrew.dto.ForgotPasswordRequest;
import com.findmycrew.dto.LoginRequest;
import com.findmycrew.dto.LogoutRequest;
import com.findmycrew.dto.MessageResponseDto;
import com.findmycrew.dto.RefreshTokenRequest;
import com.findmycrew.dto.RegisterRequest;
import com.findmycrew.dto.RequestEmailChangeRequest;
import com.findmycrew.dto.ResetPasswordRequest;
import com.findmycrew.dto.UserDto;
import com.findmycrew.exception.BadRequestException;
import com.findmycrew.exception.ConflictException;
import com.findmycrew.exception.EmailDeliveryException;
import com.findmycrew.exception.ForbiddenException;
import com.findmycrew.exception.ResourceNotFoundException;
import com.findmycrew.model.EmailChangeToken;
import com.findmycrew.model.PasswordResetToken;
import com.findmycrew.model.User;
import com.findmycrew.model.UserPasswordHistory;
import com.findmycrew.repository.EmailChangeTokenRepository;
import com.findmycrew.repository.PasswordResetTokenRepository;
import com.findmycrew.repository.PushDeviceTokenRepository;
import com.findmycrew.repository.UserPasswordHistoryRepository;
import com.findmycrew.repository.UserRepository;
import com.findmycrew.security.JwtService;
import com.findmycrew.security.TokenSessionService;
import com.findmycrew.security.UserPrincipal;
import com.findmycrew.websocket.UserSessionEventPublisher;
import com.findmycrew.websocket.WebSocketSessionRegistry;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final String CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final int RESET_CODE_LENGTH = 8;
    private static final int PASSWORD_HISTORY_LIMIT = 5;
    private static final String GENERIC_FORGOT_PASSWORD_MESSAGE =
        "If an account exists for that email address, we have sent a password reset code.";

    private final UserRepository userRepository;
    private final PasswordResetTokenRepository resetTokenRepository;
    private final EmailChangeTokenRepository emailChangeTokenRepository;
    private final UserPasswordHistoryRepository passwordHistoryRepository;
    private final PushDeviceTokenRepository pushDeviceTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final AuthenticationManager authenticationManager;
    private final JwtService jwtService;
    private final TokenSessionService tokenSessionService;
    private final LocationService locationService;
    private final EmailService emailService;
    private final UserSessionEventPublisher userSessionEventPublisher;
    private final WebSocketSessionRegistry webSocketSessionRegistry;
    private final DemoProperties demoProperties;
    private final int resetTokenExpiryMinutes;
    private final boolean exposeDevResetToken;

    public AuthService(
        UserRepository userRepository,
        PasswordResetTokenRepository resetTokenRepository,
        EmailChangeTokenRepository emailChangeTokenRepository,
        UserPasswordHistoryRepository passwordHistoryRepository,
        PushDeviceTokenRepository pushDeviceTokenRepository,
        PasswordEncoder passwordEncoder,
        AuthenticationManager authenticationManager,
        JwtService jwtService,
        TokenSessionService tokenSessionService,
        LocationService locationService,
        EmailService emailService,
        UserSessionEventPublisher userSessionEventPublisher,
        WebSocketSessionRegistry webSocketSessionRegistry,
        DemoProperties demoProperties,
        @Value("${app.auth.reset-token-expiry-minutes:30}") int resetTokenExpiryMinutes,
        @Value("${app.auth.expose-dev-reset-token:false}") boolean exposeDevResetToken
    ) {
        this.userRepository = userRepository;
        this.resetTokenRepository = resetTokenRepository;
        this.emailChangeTokenRepository = emailChangeTokenRepository;
        this.passwordHistoryRepository = passwordHistoryRepository;
        this.pushDeviceTokenRepository = pushDeviceTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.authenticationManager = authenticationManager;
        this.jwtService = jwtService;
        this.tokenSessionService = tokenSessionService;
        this.locationService = locationService;
        this.emailService = emailService;
        this.userSessionEventPublisher = userSessionEventPublisher;
        this.webSocketSessionRegistry = webSocketSessionRegistry;
        this.demoProperties = demoProperties;
        this.resetTokenExpiryMinutes = resetTokenExpiryMinutes > 0 ? resetTokenExpiryMinutes : 30;
        this.exposeDevResetToken = exposeDevResetToken;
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
        user.setProfileImage(
            request.profileImageUrl() != null && !request.profileImageUrl().isBlank()
                ? request.profileImageUrl().trim()
                : null
        );
        user.setBio(
            request.bio() != null && !request.bio().isBlank()
                ? request.bio().trim()
                : null
        );
        user.setLastActiveAt(Instant.now());
        if (Boolean.TRUE.equals(request.termsAccepted())) {
            user.setTermsAcceptedAt(Instant.now());
        }
        if (request.avatarColor() != null && !request.avatarColor().isBlank()) {
            user.setAvatarColor(request.avatarColor());
        }

        user.setActiveSessionId(UUID.randomUUID().toString());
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

        User user = userRepository.findByEmailIgnoreCaseForUpdate(normalizedEmail)
            .orElseThrow(() -> new BadCredentialsException("Invalid email or password."));

        authenticationManager.authenticate(
            new UsernamePasswordAuthenticationToken(normalizedEmail, request.password())
        );
        User saved = establishNewSingleActiveSession(user);

        JwtService.TokenResult tokenResult = jwtService.generateToken(saved);
        TokenSessionService.RefreshIssueResult refreshResult = tokenSessionService.issueRefreshToken(saved);
        log.info("User authenticated id={}", saved.getId());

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
        User demoUser = userRepository.findByEmailIgnoreCaseForUpdate(normalizedEmail)
            .orElseGet(() -> {
                User created = new User();
                created.setFullName(demoProperties.getFullName());
                created.setUsername(demoProperties.getUsername());
                created.setEmail(normalizedEmail);
                created.setPasswordHash(passwordEncoder.encode(demoProperties.getPassword()));
                created.setAvatarColor(demoProperties.getAvatarColor());
                created.setBio(demoProperties.getBio());
                User saved = userRepository.saveAndFlush(created);
                log.info("Provisioned configured demo user id={}", saved.getId());
                return saved;
            });

        authenticationManager.authenticate(
            new UsernamePasswordAuthenticationToken(normalizedEmail, demoProperties.getPassword())
        );
        User savedDemo = establishNewSingleActiveSession(demoUser);

        JwtService.TokenResult tokenResult = jwtService.generateToken(savedDemo);
        TokenSessionService.RefreshIssueResult refreshResult = tokenSessionService.issueRefreshToken(savedDemo);
        log.info("Demo user authenticated id={}", savedDemo.getId());

        return new AuthResponseDto(
            UserDto.from(savedDemo),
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
            userRepository.findByIdForUpdate(userId).ifPresent(user -> {
                user.setActiveSessionId(null);
                userRepository.save(user);
            });
            revokeStaleWebSocketSessionsAfterCommit(userId, "__LOGGED_OUT__");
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
        String normalizedEmail = request.email().trim().toLowerCase(Locale.ROOT);

        User user = userRepository.findByEmailIgnoreCase(normalizedEmail).orElse(null);
        if (user == null) {
            log.info("Password reset requested for unregistered email; returning generic response without token or email");
            return new MessageResponseDto(GENERIC_FORGOT_PASSWORD_MESSAGE);
        }

        String rawCode = generateUniqueResetCode();
        PasswordResetToken resetToken = new PasswordResetToken();
        resetToken.setUser(user);
        resetToken.setTokenHash(sha256(rawCode));
        resetToken.setExpiresAt(Instant.now().plus(resetTokenExpiryMinutes, ChronoUnit.MINUTES));
        resetTokenRepository.save(resetToken);

        EmailService.DeliveryOutcome outcome = emailService.sendPasswordResetEmail(
            user.getEmail(),
            user.getFullName(),
            rawCode,
            resetTokenExpiryMinutes
        );
        if (outcome == EmailService.DeliveryOutcome.SKIPPED_UNCONFIGURED && !exposeDevResetToken) {
            throw new EmailDeliveryException(
                "EMAIL_DELIVERY_FAILED",
                "We couldn't send the reset email because email delivery is not configured on the server.",
                null
            );
        }

        log.info("Issued password reset code for user id={}", user.getId());

        return new MessageResponseDto(
            GENERIC_FORGOT_PASSWORD_MESSAGE,
            exposeDevResetToken ? rawCode : null
        );
    }

    @Transactional
    public MessageResponseDto changePassword(UUID userId, ChangePasswordRequest request) {
        User user = userRepository.findById(userId)
            .orElseThrow(() -> new ResourceNotFoundException("User account not found."));

        if (!passwordEncoder.matches(request.currentPassword(), user.getPasswordHash())) {
            throw new BadRequestException(
                "INVALID_CURRENT_PASSWORD",
                "Current password is incorrect."
            );
        }

        validateAndUpdatePassword(user, request.newPassword());
        log.info("Authenticated user changed password userId={}", user.getId());

        return new MessageResponseDto("Password changed successfully.");
    }

    @Transactional
    public MessageResponseDto requestEmailChange(UUID userId, RequestEmailChangeRequest request) {
        User user = userRepository.findById(userId)
            .orElseThrow(() -> new ResourceNotFoundException("User account not found."));

        if (!passwordEncoder.matches(request.currentPassword(), user.getPasswordHash())) {
            throw new BadRequestException(
                "INVALID_CURRENT_PASSWORD",
                "Current password is incorrect."
            );
        }

        String normalizedNewEmail = request.newEmail().trim().toLowerCase(Locale.ROOT);
        if (normalizedNewEmail.equalsIgnoreCase(user.getEmail())) {
            throw new BadRequestException(
                "SAME_EMAIL",
                "New email address must be different from your current email."
            );
        }
        if (userRepository.existsByEmailIgnoreCase(normalizedNewEmail)) {
            throw new ConflictException(
                "EMAIL_IN_USE",
                "An account with this email already exists."
            );
        }

        emailChangeTokenRepository.invalidateAllActiveByUserId(userId);
        String rawCode = generateUniqueEmailChangeCode();

        EmailChangeToken token = new EmailChangeToken();
        token.setUser(user);
        token.setNewEmail(normalizedNewEmail);
        token.setTokenHash(sha256(rawCode));
        token.setExpiresAt(Instant.now().plus(resetTokenExpiryMinutes, ChronoUnit.MINUTES));
        emailChangeTokenRepository.save(token);

        EmailService.DeliveryOutcome outcome = emailService.sendEmailChangeVerificationEmail(
            normalizedNewEmail,
            user.getFullName(),
            rawCode,
            resetTokenExpiryMinutes
        );
        if (outcome == EmailService.DeliveryOutcome.SKIPPED_UNCONFIGURED && !exposeDevResetToken) {
            throw new EmailDeliveryException(
                "EMAIL_DELIVERY_FAILED",
                "We couldn't send the verification email because email delivery is not configured on the server.",
                null
            );
        }

        log.info("Issued email change verification code userId={}", user.getId());

        return new MessageResponseDto(
            "A verification code has been sent to your new email address.",
            exposeDevResetToken ? rawCode : null
        );
    }

    @Transactional
    public AuthResponseDto confirmEmailChange(UUID userId, ConfirmEmailChangeRequest request) {
        String trimmed = request.code() != null ? request.code().trim() : "";
        if (trimmed.isBlank()) {
            throw new BadRequestException(
                "EMAIL_CHANGE_CODE_INVALID",
                "This verification code is invalid or has already been used."
            );
        }

        EmailChangeToken tokenEntity = emailChangeTokenRepository
            .findByTokenHash(sha256(trimmed.toUpperCase(Locale.ROOT)))
            .orElseGet(() -> emailChangeTokenRepository.findByTokenHash(sha256(trimmed)).orElse(null));

        if (tokenEntity == null
            || tokenEntity.getUser() == null
            || !userId.equals(tokenEntity.getUser().getId())) {
            throw new BadRequestException(
                "EMAIL_CHANGE_CODE_INVALID",
                "This verification code is invalid or has already been used."
            );
        }
        if (tokenEntity.isUsed()) {
            throw new BadRequestException(
                "EMAIL_CHANGE_CODE_USED",
                "This verification code is invalid or has already been used."
            );
        }
        if (tokenEntity.getExpiresAt().isBefore(Instant.now())) {
            throw new BadRequestException(
                "EMAIL_CHANGE_CODE_EXPIRED",
                "This verification code has expired. Request a new code."
            );
        }

        User user = userRepository.findByIdForUpdate(userId)
            .orElseThrow(() -> new ResourceNotFoundException("User account not found."));
        String nextEmail = tokenEntity.getNewEmail().trim().toLowerCase(Locale.ROOT);
        if (!nextEmail.equalsIgnoreCase(user.getEmail())
            && userRepository.existsByEmailIgnoreCase(nextEmail)) {
            throw new ConflictException(
                "EMAIL_IN_USE",
                "An account with this email already exists."
            );
        }

        user.setEmail(nextEmail);
        tokenEntity.setUsed(true);
        emailChangeTokenRepository.save(tokenEntity);
        emailChangeTokenRepository.invalidateAllActiveByUserId(userId);
        User saved = establishNewSingleActiveSession(user);

        JwtService.TokenResult tokenResult = jwtService.generateToken(saved);
        TokenSessionService.RefreshIssueResult refreshResult = tokenSessionService.issueRefreshToken(saved);

        try {
            locationService.broadcastProfileUpdated(saved.getId());
        } catch (Exception ignored) {
            // Non-fatal: DB update and fresh JWT already succeeded
        }

        log.info("Confirmed email address change userId={}", saved.getId());

        return new AuthResponseDto(
            UserDto.from(saved),
            tokenResult.token(),
            "Bearer",
            tokenResult.expiresAt(),
            refreshResult.rawToken(),
            refreshResult.expiresAt()
        );
    }

    @Transactional(readOnly = true)
    public MessageResponseDto validateResetToken(String rawToken) {
        resolveValidResetToken(rawToken);
        return new MessageResponseDto("Reset code is valid.");
    }

    @Transactional
    public MessageResponseDto resetPassword(ResetPasswordRequest request) {
        PasswordResetToken tokenEntity = resolveValidResetToken(request.token());
        User user = tokenEntity.getUser();
        validateAndUpdatePassword(user, request.newPassword());

        tokenEntity.setUsed(true);
        resetTokenRepository.save(tokenEntity);
        resetTokenRepository.invalidateAllActiveByUserId(user.getId());
        tokenSessionService.revokeAllRefreshTokensForUser(user.getId());
        user.setActiveSessionId(null);
        userRepository.save(user);
        revokeStaleWebSocketSessionsAfterCommit(user.getId(), "__PASSWORD_RESET__");
        log.info("Password updated via reset code for user id={}", user.getId());

        return new MessageResponseDto("Password reset successfully.");
    }

    private User establishNewSingleActiveSession(User user) {
        String previousSessionId = user.getActiveSessionId();
        String nextSessionId = UUID.randomUUID().toString();
        user.setActiveSessionId(nextSessionId);
        user.setLastActiveAt(Instant.now());
        User saved = userRepository.saveAndFlush(user);

        tokenSessionService.revokeAllRefreshTokensForUser(saved.getId());
        if (previousSessionId != null && !previousSessionId.isBlank() && !previousSessionId.equals(nextSessionId)) {
            publishSessionReplacedAfterCommit(saved.getId(), nextSessionId, previousSessionId);
        }
        return saved;
    }

    private void publishSessionReplacedAfterCommit(
        UUID userId,
        String activeSessionId,
        String previousSessionId
    ) {
        runAfterCommit(() -> userSessionEventPublisher.publishSessionReplaced(
            userId,
            activeSessionId,
            previousSessionId
        ));
    }

    private void revokeStaleWebSocketSessionsAfterCommit(UUID userId, String sentinelSid) {
        runAfterCommit(() -> webSocketSessionRegistry.revokeStaleUserSessions(userId, sentinelSid));
    }

    private void runAfterCommit(Runnable action) {
        if (TransactionSynchronizationManager.isSynchronizationActive()
            && TransactionSynchronizationManager.isActualTransactionActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    action.run();
                }
            });
        } else {
            action.run();
        }
    }

    private void validateAndUpdatePassword(User user, String nextPassword) {
        if (nextPassword == null || nextPassword.length() < 6 || nextPassword.length() > 128) {
            throw new BadRequestException(
                "VALIDATION_ERROR",
                "Password must be between 6 and 128 characters."
            );
        }

        if (passwordEncoder.matches(nextPassword, user.getPasswordHash())) {
            throw new BadRequestException(
                "PASSWORD_REUSED",
                "You have already used this password. Choose a different password."
            );
        }

        List<UserPasswordHistory> recentHistory = passwordHistoryRepository
            .findByUserIdOrderByCreatedAtDesc(user.getId(), PageRequest.of(0, PASSWORD_HISTORY_LIMIT));
        for (UserPasswordHistory entry : recentHistory) {
            if (passwordEncoder.matches(nextPassword, entry.getPasswordHash())) {
                throw new BadRequestException(
                    "PASSWORD_REUSED",
                    "You have already used this password. Choose a different password."
                );
            }
        }

        recordPreviousPasswordHash(user, user.getPasswordHash());
        user.setPasswordHash(passwordEncoder.encode(nextPassword));
        userRepository.save(user);
    }

    private PasswordResetToken resolveValidResetToken(String rawToken) {
        if (rawToken == null || rawToken.isBlank()) {
            throw new BadRequestException(
                "RESET_TOKEN_INVALID",
                "This reset code is invalid or has already been used."
            );
        }
        String trimmed = rawToken.trim();
        PasswordResetToken tokenEntity = resetTokenRepository
            .findByTokenHash(sha256(trimmed.toUpperCase(Locale.ROOT)))
            .orElseGet(() -> resetTokenRepository.findByTokenHash(sha256(trimmed)).orElse(null));

        if (tokenEntity == null
            || tokenEntity.getUser() == null
            || tokenEntity.getUser().getId() == null
            || !userRepository.existsById(tokenEntity.getUser().getId())) {
            throw new BadRequestException(
                "RESET_TOKEN_INVALID",
                "This reset code is invalid or has already been used."
            );
        }
        if (tokenEntity.isUsed()) {
            throw new BadRequestException(
                "RESET_TOKEN_USED",
                "This reset code is invalid or has already been used."
            );
        }
        if (tokenEntity.getExpiresAt().isBefore(Instant.now())) {
            throw new BadRequestException(
                "RESET_TOKEN_EXPIRED",
                "This reset code has expired. Request a new code."
            );
        }
        return tokenEntity;
    }

    private void recordPreviousPasswordHash(User user, String previousHash) {
        if (previousHash == null || previousHash.isBlank()) {
            return;
        }
        List<UserPasswordHistory> existing = passwordHistoryRepository
            .findAllByUserIdOrderByCreatedAtDesc(user.getId());
        Instant now = Instant.now();
        if (!existing.isEmpty() && !now.isAfter(existing.get(0).getCreatedAt())) {
            now = existing.get(0).getCreatedAt().plusMillis(1);
        }

        UserPasswordHistory entry = new UserPasswordHistory();
        entry.setUser(user);
        entry.setPasswordHash(previousHash);
        entry.setCreatedAt(now);
        passwordHistoryRepository.saveAndFlush(entry);

        List<UserPasswordHistory> updated = passwordHistoryRepository
            .findAllByUserIdOrderByCreatedAtDesc(user.getId());
        if (updated.size() > PASSWORD_HISTORY_LIMIT) {
            passwordHistoryRepository.deleteAll(
                updated.subList(PASSWORD_HISTORY_LIMIT, updated.size())
            );
        }
    }

    private String generateUniqueResetCode() {
        for (int attempt = 0; attempt < 10; attempt++) {
            String candidate = generateResetCode();
            if (resetTokenRepository.findByTokenHash(sha256(candidate)).isEmpty()) {
                return candidate;
            }
        }
        throw new IllegalStateException("Unable to generate unique password reset code.");
    }

    private String generateUniqueEmailChangeCode() {
        for (int attempt = 0; attempt < 10; attempt++) {
            String candidate = generateResetCode();
            if (emailChangeTokenRepository.findByTokenHash(sha256(candidate)).isEmpty()) {
                return candidate;
            }
        }
        throw new IllegalStateException("Unable to generate unique email verification code.");
    }

    private String generateResetCode() {
        StringBuilder sb = new StringBuilder(RESET_CODE_LENGTH);
        for (int i = 0; i < RESET_CODE_LENGTH; i++) {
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
