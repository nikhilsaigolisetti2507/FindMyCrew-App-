package com.findmycrew.service;

import com.findmycrew.exception.EmailDeliveryException;
import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Locale;
import java.util.Properties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.stereotype.Service;

/**
 * Sends transactional FindMyCrew security emails (such as 8-character Forgot Password reset codes)
 * through Spring Boot's configured JavaMailSender (Gmail SMTP via MAIL_USERNAME / MAIL_APP_PASSWORD).
 */
@Service
public class EmailService {

    private static final Logger log = LoggerFactory.getLogger(EmailService.class);
    private static final int DEFAULT_RESET_EXPIRY_MINUTES = 30;
    private static final String DEFAULT_RESET_PASSWORD_URL = "http://localhost:8081/reset-password";

    public enum DeliveryOutcome {
        SENT,
        SKIPPED_UNCONFIGURED
    }

    private final JavaMailSender javaMailSender;
    private final Environment environment;
    private final String mailHost;
    private final String mailUsername;
    private final String mailPassword;
    private final String mailFrom;
    private final String resetPasswordUrl;

    public EmailService(
        ObjectProvider<JavaMailSender> mailSenderProvider,
        Environment environment,
        String mailHost,
        String mailUsername,
        String mailPassword,
        String mailFrom
    ) {
        this(
            mailSenderProvider,
            environment,
            mailHost,
            mailUsername,
            mailPassword,
            mailFrom,
            DEFAULT_RESET_PASSWORD_URL
        );
    }

    @Autowired
    public EmailService(
        ObjectProvider<JavaMailSender> mailSenderProvider,
        Environment environment,
        @Value("${spring.mail.host:}") String mailHost,
        @Value("${spring.mail.username:}") String mailUsername,
        @Value("${spring.mail.password:}") String mailPassword,
        @Value("${app.mail.from:}") String mailFrom,
        @Value("${app.auth.reset-password-url:http://localhost:8081/reset-password}") String resetPasswordUrl
    ) {
        this.javaMailSender = mailSenderProvider.getIfAvailable();
        this.environment = environment;
        this.mailHost = mailHost != null ? mailHost.trim() : "";
        String resolvedUsername = stripSurroundingQuotes(mailUsername);
        String resolvedPassword = normalizeAppPassword(this.mailHost, mailPassword);
        String resolvedFrom = stripSurroundingQuotes(mailFrom);
        this.resetPasswordUrl = resetPasswordUrl != null && !resetPasswordUrl.isBlank()
            ? resetPasswordUrl.trim()
            : DEFAULT_RESET_PASSWORD_URL;

        // In dev profile, if OS env overrides MAIL_USERNAME with a malformed address (such as duplicated domain),
        // recover cleanly from local .env files while preserving intentionally blank unconfigured test setups.
        if (environment != null
            && environment.acceptsProfiles(Profiles.of("dev"))
            && !resolvedUsername.isEmpty()
            && !isValidEmailAddress(resolvedUsername)) {
            DotEnvMailFallback fallback = readValidMailFromLocalDotEnv();
            if (fallback != null) {
                if (!this.mailHost.isEmpty() && !fallback.password().isEmpty()) {
                    resolvedPassword = normalizeAppPassword(this.mailHost, fallback.password());
                }
                resolvedUsername = fallback.username();
                if (resolvedFrom.isEmpty() && !fallback.from().isEmpty()) {
                    resolvedFrom = fallback.from();
                }
                log.warn("Configured MAIL_USERNAME failed RFC address check; using valid local .env MAIL_USERNAME in dev profile.");
            }
        }

        this.mailUsername = resolvedUsername;
        this.mailPassword = resolvedPassword;
        this.mailFrom = resolvedFrom;

        // Ensure Gmail App Passwords pasted with 4-char spacing and TLS settings work cleanly on JavaMailSenderImpl
        if (this.javaMailSender instanceof JavaMailSenderImpl impl && isConfigured()) {
            if ((impl.getHost() == null || impl.getHost().isBlank()) && !this.mailHost.isEmpty()) {
                impl.setHost(this.mailHost);
            }
            if (impl.getPort() <= 0) {
                impl.setPort(587);
            }
            impl.setUsername(this.mailUsername);
            impl.setPassword(this.mailPassword);
            Properties props = impl.getJavaMailProperties();
            if (props != null) {
                props.putIfAbsent("mail.transport.protocol", "smtp");
                props.putIfAbsent("mail.smtp.auth", "true");
                props.putIfAbsent("mail.smtp.starttls.enable", "true");
                props.putIfAbsent("mail.smtp.starttls.required", "true");
                props.putIfAbsent("mail.smtp.connectiontimeout", "15000");
                props.putIfAbsent("mail.smtp.timeout", "15000");
                props.putIfAbsent("mail.smtp.writetimeout", "15000");
                props.putIfAbsent("mail.smtp.ssl.protocols", "TLSv1.2 TLSv1.3");
                if (!this.mailHost.isEmpty()) {
                    props.putIfAbsent("mail.smtp.ssl.trust", this.mailHost);
                }
            }
        }
    }

    public boolean isConfigured() {
        return javaMailSender != null
            && !mailUsername.isEmpty()
            && !mailPassword.isEmpty();
    }

    public DeliveryOutcome sendPasswordResetEmail(
        String recipientEmail,
        String recipientName,
        String resetCode
    ) {
        return sendPasswordResetEmail(
            recipientEmail,
            recipientName,
            resetCode,
            DEFAULT_RESET_EXPIRY_MINUTES
        );
    }

    public DeliveryOutcome sendPasswordResetEmail(
        String recipientEmail,
        String recipientName,
        String resetCode,
        int expiryMinutes
    ) {
        String safeName = (recipientName != null && !recipientName.isBlank())
            ? recipientName.trim()
            : "there";
        int effectiveExpiry = expiryMinutes > 0 ? expiryMinutes : DEFAULT_RESET_EXPIRY_MINUTES;

        String resetLink = buildResetPasswordLink(resetCode);
        String body =
            "Hi " + safeName + ",\n\n"
                + "We received a request to reset your FindMyCrew account password.\n\n"
                + "Your 8-character password reset code is:\n"
                + resetCode + "\n\n"
                + (resetLink != null
                    ? "Or open this link to reset your password:\n" + resetLink + "\n\n"
                    : "")
                + "Enter this code in the FindMyCrew app within " + effectiveExpiry + " minutes to choose a new password.\n"
                + "If you did not request a password reset, you can safely ignore this email.\n\n"
                + "FindMyCrew Security";

        return sendTransactionalCodeEmail(
            recipientEmail,
            "FindMyCrew – Password Reset Code",
            body,
            resetCode,
            "We couldn't send the reset email. Please try again later."
        );
    }

    public DeliveryOutcome sendEmailChangeVerificationEmail(
        String recipientEmail,
        String recipientName,
        String verificationCode,
        int expiryMinutes
    ) {
        String safeName = (recipientName != null && !recipientName.isBlank())
            ? recipientName.trim()
            : "there";
        int effectiveExpiry = expiryMinutes > 0 ? expiryMinutes : DEFAULT_RESET_EXPIRY_MINUTES;

        String body =
            "Hi " + safeName + ",\n\n"
                + "We received a request to change your FindMyCrew account email address to this address.\n\n"
                + "Your 8-character email verification code is:\n"
                + verificationCode + "\n\n"
                + "Enter this code in Edit Profile within " + effectiveExpiry + " minutes to confirm the change.\n"
                + "If you did not request this change, you can safely ignore this email.\n\n"
                + "FindMyCrew Security";

        return sendTransactionalCodeEmail(
            recipientEmail,
            "FindMyCrew – Verify Your New Email Address",
            body,
            verificationCode,
            "We couldn't send the verification email to your new address. Please try again."
        );
    }

    private DeliveryOutcome sendTransactionalCodeEmail(
        String recipientEmail,
        String subject,
        String body,
        String codeForRedaction,
        String failureMessage
    ) {
        if (!isConfigured()) {
            boolean isDevOrTest = environment.acceptsProfiles(Profiles.of("dev", "test"));
            if (!isDevOrTest) {
                throw new EmailDeliveryException(
                    "Email service is not configured. Set MAIL_USERNAME and MAIL_APP_PASSWORD.",
                    null
                );
            }
            log.warn(
                "Skipping transactional email delivery because MAIL_USERNAME / MAIL_APP_PASSWORD are not set."
            );
            return DeliveryOutcome.SKIPPED_UNCONFIGURED;
        }

        if (!isValidEmailAddress(mailUsername)) {
            log.error("Configured MAIL_USERNAME is invalid; unable to send transactional email.");
            throw new EmailDeliveryException(
                "EMAIL_DELIVERY_FAILED",
                failureMessage,
                null
            );
        }

        String sender = (!mailFrom.isEmpty() && isValidEmailAddress(mailFrom))
            ? mailFrom
            : mailUsername;
        if (mailHost.toLowerCase(Locale.ROOT).contains("gmail.com")
            && !sender.equalsIgnoreCase(mailUsername)) {
            log.warn("Configured MAIL_FROM does not match authenticated Gmail MAIL_USERNAME; using MAIL_USERNAME as sender.");
            sender = mailUsername;
        }
        String cleanRecipient = recipientEmail.trim().toLowerCase(Locale.ROOT);

        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(sender);
        message.setTo(cleanRecipient);
        message.setSubject(subject);
        message.setText(body);

        try {
            javaMailSender.send(message);
            log.info("Dispatched transactional email via SMTP host={}", mailHost);
            return DeliveryOutcome.SENT;
        } catch (MailException ex) {
            Throwable root = unwrapRootCause(ex);
            log.error(
                "SMTP delivery failed host={} senderConfigured={} causeType={} causeMessage={}",
                mailHost,
                !sender.isEmpty(),
                root.getClass().getSimpleName(),
                sanitizeDiagnostics(root.getMessage(), codeForRedaction)
            );
            throw new EmailDeliveryException(
                "EMAIL_DELIVERY_FAILED",
                failureMessage,
                ex
            );
        }
    }

    private Throwable unwrapRootCause(Throwable ex) {
        Throwable cursor = ex;
        int depth = 0;
        while (cursor.getCause() != null && cursor.getCause() != cursor && depth < 10) {
            cursor = cursor.getCause();
            depth++;
        }
        return cursor;
    }

    private String sanitizeDiagnostics(String raw, String resetCode) {
        if (raw == null || raw.isBlank()) {
            return "(no message)";
        }
        String sanitized = raw.replaceAll("token=[^&\\s]+", "token=***");
        if (resetCode != null && !resetCode.isBlank()) {
            sanitized = sanitized.replace(resetCode, "***");
        }
        if (!mailPassword.isEmpty()) {
            sanitized = sanitized.replace(mailPassword, "***");
        }
        if (!mailUsername.isEmpty()) {
            sanitized = sanitized.replace(mailUsername, "***@***");
        }
        return sanitized;
    }

    static String normalizeAppPassword(String host, String rawPassword) {
        String trimmed = stripSurroundingQuotes(rawPassword);
        if (trimmed.isEmpty()) {
            return "";
        }
        // Google displays 16-char Gmail App Passwords grouped in fours with spaces; strip spaces for Gmail SMTP
        if (host != null && host.toLowerCase(Locale.ROOT).contains("gmail.com")) {
            return trimmed.replaceAll("\\s+", "");
        }
        return trimmed;
    }

    private String buildResetPasswordLink(String resetCode) {
        if (resetPasswordUrl == null || resetPasswordUrl.isBlank() || resetCode == null || resetCode.isBlank()) {
            return null;
        }
        String sep = resetPasswordUrl.contains("?") ? "&" : "?";
        return resetPasswordUrl + sep + "token=" + URLEncoder.encode(resetCode, StandardCharsets.UTF_8);
    }

    private static String stripSurroundingQuotes(String value) {
        if (value == null) {
            return "";
        }
        String trimmed = value.trim();
        if (trimmed.length() >= 2) {
            char first = trimmed.charAt(0);
            char last = trimmed.charAt(trimmed.length() - 1);
            if ((first == '"' && last == '"') || (first == '\'' && last == '\'')) {
                return trimmed.substring(1, trimmed.length() - 1).trim();
            }
        }
        return trimmed;
    }

    private record DotEnvMailFallback(String username, String password, String from) {
    }

    private static boolean isValidEmailAddress(String value) {
        if (value == null || value.isBlank()) {
            return false;
        }
        try {
            InternetAddress address = new InternetAddress(value.trim(), true);
            address.validate();
            return true;
        } catch (AddressException ex) {
            return false;
        }
    }

    private static DotEnvMailFallback readValidMailFromLocalDotEnv() {
        for (Path candidate : new Path[] { Path.of(".env"), Path.of("backend", ".env"), Path.of("..", ".env") }) {
            if (!Files.isRegularFile(candidate)) {
                continue;
            }
            try {
                String user = "";
                String pass = "";
                String from = "";
                for (String raw : Files.readAllLines(candidate)) {
                    String line = raw.trim();
                    if (line.isEmpty() || line.startsWith("#")) {
                        continue;
                    }
                    int eq = line.indexOf('=');
                    if (eq <= 0) {
                        continue;
                    }
                    String key = line.substring(0, eq).trim();
                    String val = stripSurroundingQuotes(line.substring(eq + 1));
                    if ("MAIL_USERNAME".equals(key)) {
                        user = val;
                    } else if ("MAIL_APP_PASSWORD".equals(key)) {
                        pass = val;
                    } else if ("MAIL_FROM".equals(key)) {
                        from = val;
                    }
                }
                if (isValidEmailAddress(user) && !pass.isBlank()) {
                    return new DotEnvMailFallback(user, pass, from);
                }
            } catch (Exception ignored) {
                // Ignore unreadable .env fallback
            }
        }
        return null;
    }
}
