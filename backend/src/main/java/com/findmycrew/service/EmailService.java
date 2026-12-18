package com.findmycrew.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.exception.EmailDeliveryException;
import jakarta.annotation.PostConstruct;
import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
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
 * through Spring Boot's configured JavaMailSender (SMTP port 587 STARTTLS / 465 SSL via
 * MAIL_USERNAME + MAIL_APP_PASSWORD) or optional Resend HTTPS API (RESEND_API_KEY) when
 * cloud environments restrict outbound SMTP ports.
 */
@Service
public class EmailService {

    private static final Logger log = LoggerFactory.getLogger(EmailService.class);
    private static final int DEFAULT_RESET_EXPIRY_MINUTES = 30;
    private static final int DEFAULT_SMTP_PORT = 587;
    private static final String DEFAULT_RESET_PASSWORD_URL = "http://localhost:8081/reset-password";
    private static final String RESEND_EMAILS_ENDPOINT = "https://api.resend.com/emails";
    private static final ObjectMapper SHARED_MAPPER = new ObjectMapper();

    public enum DeliveryOutcome {
        SENT,
        SKIPPED_UNCONFIGURED
    }

    private final JavaMailSender javaMailSender;
    private final Environment environment;
    private final String mailHost;
    private final int mailPort;
    private final String mailUsername;
    private final String mailPassword;
    private final String mailFrom;
    private final String resetPasswordUrl;
    private final String resendApiKey;
    private final HttpClient httpClient;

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
            DEFAULT_SMTP_PORT,
            mailUsername,
            mailPassword,
            mailFrom,
            DEFAULT_RESET_PASSWORD_URL,
            ""
        );
    }

    public EmailService(
        ObjectProvider<JavaMailSender> mailSenderProvider,
        Environment environment,
        String mailHost,
        String mailUsername,
        String mailPassword,
        String mailFrom,
        String resetPasswordUrl
    ) {
        this(
            mailSenderProvider,
            environment,
            mailHost,
            DEFAULT_SMTP_PORT,
            mailUsername,
            mailPassword,
            mailFrom,
            resetPasswordUrl,
            ""
        );
    }

    @Autowired
    public EmailService(
        ObjectProvider<JavaMailSender> mailSenderProvider,
        Environment environment,
        @Value("${spring.mail.host:}") String mailHost,
        @Value("${spring.mail.port:587}") int mailPort,
        @Value("${spring.mail.username:}") String mailUsername,
        @Value("${spring.mail.password:}") String mailPassword,
        @Value("${app.mail.from:}") String mailFrom,
        @Value("${app.auth.reset-password-url:http://localhost:8081/reset-password}") String resetPasswordUrl,
        @Value("${app.mail.resend-api-key:}") String resendApiKey
    ) {
        this.javaMailSender = mailSenderProvider != null ? mailSenderProvider.getIfAvailable() : null;
        this.environment = environment;
        this.mailHost = mailHost != null ? mailHost.trim() : "";
        this.mailPort = mailPort > 0 ? mailPort : DEFAULT_SMTP_PORT;
        String resolvedUsername = stripSurroundingQuotes(mailUsername);
        String resolvedPassword = normalizeAppPassword(this.mailHost, mailPassword);
        String resolvedFrom = stripSurroundingQuotes(mailFrom);
        this.resetPasswordUrl = resetPasswordUrl != null && !resetPasswordUrl.isBlank()
            ? resetPasswordUrl.trim()
            : DEFAULT_RESET_PASSWORD_URL;
        this.resendApiKey = stripSurroundingQuotes(resendApiKey);
        this.httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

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

        // Ensure Gmail App Passwords pasted with spaces and port 587 STARTTLS vs 465 SSL work cleanly
        if (this.javaMailSender instanceof JavaMailSenderImpl impl && isSmtpConfigured()) {
            if ((impl.getHost() == null || impl.getHost().isBlank()) && !this.mailHost.isEmpty()) {
                impl.setHost(this.mailHost);
            }
            if (impl.getPort() <= 0) {
                impl.setPort(this.mailPort);
            }
            int effectivePort = impl.getPort() > 0 ? impl.getPort() : this.mailPort;
            impl.setUsername(this.mailUsername);
            impl.setPassword(this.mailPassword);
            Properties props = impl.getJavaMailProperties();
            if (props != null) {
                props.putIfAbsent("mail.transport.protocol", "smtp");
                props.putIfAbsent("mail.smtp.auth", "true");
                props.putIfAbsent("mail.smtp.connectiontimeout", "15000");
                props.putIfAbsent("mail.smtp.timeout", "15000");
                props.putIfAbsent("mail.smtp.writetimeout", "15000");
                props.putIfAbsent("mail.smtp.ssl.protocols", "TLSv1.2 TLSv1.3");
                if (!this.mailHost.isEmpty()) {
                    props.putIfAbsent("mail.smtp.ssl.trust", this.mailHost);
                }
                if (effectivePort == 465) {
                    props.put("mail.smtp.ssl.enable", "true");
                    props.put("mail.smtp.starttls.enable", "false");
                    props.put("mail.smtp.starttls.required", "false");
                    props.put("mail.smtp.socketFactory.port", "465");
                    props.put("mail.smtp.socketFactory.class", "javax.net.ssl.SSLSocketFactory");
                } else {
                    props.putIfAbsent("mail.smtp.starttls.enable", "true");
                    props.putIfAbsent("mail.smtp.starttls.required", "true");
                }
            }
        }
    }

    @PostConstruct
    void logMailReadiness() {
        log.info(
            "Mail configuration initialized host={} port={} smtpConfigured={} resendApiConfigured={} fromConfigured={} resetPasswordUrl={}",
            mailHost.isEmpty() ? "(none)" : mailHost,
            mailPort,
            isSmtpConfigured(),
            isResendApiConfigured(),
            !mailFrom.isEmpty(),
            resetPasswordUrl
        );
    }

    public boolean isSmtpConfigured() {
        return javaMailSender != null
            && !mailUsername.isEmpty()
            && !mailPassword.isEmpty();
    }

    public boolean isResendApiConfigured() {
        return !resendApiKey.isEmpty() && isValidEmailAddress(resolveEffectiveSender());
    }

    public boolean isConfigured() {
        return isSmtpConfigured() || isResendApiConfigured();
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
            boolean isDevOrTest = environment != null
                && environment.acceptsProfiles(Profiles.of("dev", "test"));
            if (!isDevOrTest) {
                throw new EmailDeliveryException(
                    "EMAIL_DELIVERY_FAILED",
                    "Email service is not configured. Set MAIL_USERNAME and MAIL_APP_PASSWORD (or RESEND_API_KEY + MAIL_FROM).",
                    null
                );
            }
            log.warn(
                "Skipping transactional email delivery because neither SMTP nor RESEND_API_KEY is configured."
            );
            return DeliveryOutcome.SKIPPED_UNCONFIGURED;
        }

        String sender = resolveEffectiveSender();
        if (!isValidEmailAddress(sender)) {
            log.error("Configured email sender (MAIL_FROM / MAIL_USERNAME) is invalid; unable to send transactional email.");
            throw new EmailDeliveryException(
                "EMAIL_DELIVERY_FAILED",
                failureMessage,
                null
            );
        }
        String cleanRecipient = recipientEmail.trim().toLowerCase(Locale.ROOT);

        if (isSmtpConfigured()) {
            SimpleMailMessage message = new SimpleMailMessage();
            message.setFrom(sender);
            message.setTo(cleanRecipient);
            message.setSubject(subject);
            message.setText(body);

            try {
                javaMailSender.send(message);
                log.info("Dispatched transactional email via SMTP host={} port={}", mailHost, mailPort);
                return DeliveryOutcome.SENT;
            } catch (MailException ex) {
                Throwable root = unwrapRootCause(ex);
                log.error(
                    "SMTP delivery failed host={} port={} senderConfigured={} causeType={} causeMessage={}",
                    mailHost,
                    mailPort,
                    !sender.isEmpty(),
                    root.getClass().getSimpleName(),
                    sanitizeDiagnostics(root.getMessage(), codeForRedaction)
                );
                if (!isResendApiConfigured()) {
                    throw new EmailDeliveryException(
                        "EMAIL_DELIVERY_FAILED",
                        failureMessage,
                        ex
                    );
                }
                log.info("Attempting HTTPS fallback via Resend API after SMTP failure.");
            }
        }

        if (isResendApiConfigured()) {
            sendViaResendHttpApi(sender, cleanRecipient, subject, body, codeForRedaction, failureMessage);
            return DeliveryOutcome.SENT;
        }

        throw new EmailDeliveryException("EMAIL_DELIVERY_FAILED", failureMessage, null);
    }

    private String resolveEffectiveSender() {
        String candidate = (!mailFrom.isEmpty() && isValidEmailAddress(mailFrom))
            ? mailFrom
            : (isValidEmailAddress(mailUsername) ? mailUsername : "");
        if (mailHost.toLowerCase(Locale.ROOT).contains("gmail.com")
            && isValidEmailAddress(mailUsername)
            && !candidate.equalsIgnoreCase(mailUsername)) {
            log.warn("Configured MAIL_FROM does not match authenticated Gmail MAIL_USERNAME; using MAIL_USERNAME as sender.");
            candidate = mailUsername;
        }
        return candidate;
    }

    private void sendViaResendHttpApi(
        String sender,
        String recipient,
        String subject,
        String textBody,
        String codeForRedaction,
        String failureMessage
    ) {
        try {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("from", sender);
            payload.put("to", List.of(recipient));
            payload.put("subject", subject);
            payload.put("text", textBody);

            String json = SHARED_MAPPER.writeValueAsString(payload);
            HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(RESEND_EMAILS_ENDPOINT))
                .timeout(Duration.ofSeconds(12))
                .header("Authorization", "Bearer " + resendApiKey)
                .header("Content-Type", "application/json")
                .header("Accept", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json))
                .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                log.error(
                    "Resend HTTPS email delivery failed status={} body={}",
                    response.statusCode(),
                    sanitizeDiagnostics(response.body(), codeForRedaction)
                );
                throw new EmailDeliveryException("EMAIL_DELIVERY_FAILED", failureMessage, null);
            }
            log.info("Dispatched transactional email via Resend HTTPS API.");
        } catch (EmailDeliveryException ex) {
            throw ex;
        } catch (Exception ex) {
            log.error(
                "Resend HTTPS email delivery error causeType={} message={}",
                ex.getClass().getSimpleName(),
                sanitizeDiagnostics(ex.getMessage(), codeForRedaction)
            );
            throw new EmailDeliveryException("EMAIL_DELIVERY_FAILED", failureMessage, ex);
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
        if (!resendApiKey.isEmpty()) {
            sanitized = sanitized.replace(resendApiKey, "***");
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
