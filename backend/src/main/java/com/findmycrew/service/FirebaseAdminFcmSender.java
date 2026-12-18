package com.findmycrew.service;

import com.google.auth.oauth2.GoogleCredentials;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.AndroidConfig;
import com.google.firebase.messaging.AndroidNotification;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingException;
import com.google.firebase.messaging.Message;
import com.google.firebase.messaging.MessagingErrorCode;
import com.google.firebase.messaging.Notification;
import jakarta.annotation.PostConstruct;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Firebase Admin SDK FCM HTTP v1 sender.
 * Remains gracefully disabled when FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_CREDENTIALS_PATH
 * are not configured on deployment. Never invents or hardcodes Firebase credentials.
 */
@Component
public class FirebaseAdminFcmSender implements FcmMessageSender {

    private static final Logger log = LoggerFactory.getLogger(FirebaseAdminFcmSender.class);
    private static final String ANDROID_ALERT_CHANNEL = "findmycrew-alerts";

    private final boolean pushEnabled;
    private final String serviceAccountJson;
    private final String credentialsPath;
    private final String projectId;

    private volatile FirebaseMessaging firebaseMessaging;

    public FirebaseAdminFcmSender(
        @Value("${app.notifications.push.enabled:false}") boolean pushEnabled,
        @Value("${app.notifications.push.fcm-service-account-json:}") String serviceAccountJson,
        @Value("${app.notifications.push.fcm-credentials-path:}") String credentialsPath,
        @Value("${app.notifications.push.fcm-project-id:}") String projectId
    ) {
        this.pushEnabled = pushEnabled;
        this.serviceAccountJson = serviceAccountJson == null ? "" : serviceAccountJson.trim();
        this.credentialsPath = credentialsPath == null ? "" : credentialsPath.trim();
        this.projectId = projectId == null ? "" : projectId.trim();
    }

    @PostConstruct
    public void initializeIfConfigured() {
        if (!pushEnabled) {
            log.info("Push notifications disabled (PUSH_NOTIFICATIONS_ENABLED=false). In-app and WebSocket notifications remain active.");
            return;
        }
        try (InputStream credStream = openCredentialsStream()) {
            if (credStream == null) {
                log.warn(
                    "PUSH_NOTIFICATIONS_ENABLED=true but Firebase credentials (FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_CREDENTIALS_PATH) are missing. FCM delivery is inactive."
                );
                return;
            }
            GoogleCredentials credentials = GoogleCredentials.fromStream(credStream);
            FirebaseApp app = resolveOrCreateFirebaseApp(credentials);
            this.firebaseMessaging = FirebaseMessaging.getInstance(app);
            log.info("Firebase Cloud Messaging (FCM HTTP v1) initialized successfully.");
        } catch (Exception ex) {
            log.warn("Unable to initialize Firebase Admin SDK ({}): {}", ex.getClass().getSimpleName(), ex.getMessage());
            this.firebaseMessaging = null;
        }
    }

    @Override
    public boolean isReady() {
        return pushEnabled && firebaseMessaging != null;
    }

    @Override
    public SendOutcome sendToToken(String fcmToken, PushNotificationPayload payload) {
        FirebaseMessaging messaging = this.firebaseMessaging;
        if (!pushEnabled || messaging == null) {
            return SendOutcome.NOT_CONFIGURED;
        }
        if (fcmToken == null || fcmToken.isBlank() || payload == null) {
            return SendOutcome.INVALID_TOKEN;
        }

        String tag = payload.messageId() != null && !payload.messageId().isBlank()
            ? "msg-" + payload.messageId()
            : (payload.notificationId() != null && !payload.notificationId().isBlank()
                ? "notif-" + payload.notificationId()
                : null);

        AndroidNotification.Builder androidNotifBuilder = AndroidNotification.builder()
            .setChannelId(ANDROID_ALERT_CHANNEL)
            .setSound("default");
        if (tag != null) {
            androidNotifBuilder.setTag(tag);
        }

        Message message = Message.builder()
            .setToken(fcmToken)
            .setNotification(
                Notification.builder()
                    .setTitle(payload.title())
                    .setBody(payload.body())
                    .build()
            )
            .setAndroidConfig(
                AndroidConfig.builder()
                    .setPriority(AndroidConfig.Priority.HIGH)
                    .setNotification(androidNotifBuilder.build())
                    .build()
            )
            .putAllData(payload.toDataMap())
            .build();

        try {
            messaging.send(message);
            return SendOutcome.SENT;
        } catch (FirebaseMessagingException ex) {
            MessagingErrorCode code = ex.getMessagingErrorCode();
            if (code == MessagingErrorCode.UNREGISTERED || code == MessagingErrorCode.INVALID_ARGUMENT) {
                log.info("Pruning invalid/unregistered FCM token due to errorCode={}", code);
                return SendOutcome.INVALID_TOKEN;
            }
            log.warn("FCM dispatch failed with errorCode={}: {}", code, ex.getMessage());
            return SendOutcome.TRANSIENT_FAILURE;
        } catch (Exception ex) {
            log.warn("Unexpected FCM dispatch error: {}", ex.getMessage());
            return SendOutcome.TRANSIENT_FAILURE;
        }
    }

    private synchronized FirebaseApp resolveOrCreateFirebaseApp(GoogleCredentials credentials) {
        List<FirebaseApp> apps = FirebaseApp.getApps();
        for (FirebaseApp existing : apps) {
            if (FirebaseApp.DEFAULT_APP_NAME.equals(existing.getName())) {
                return existing;
            }
        }
        FirebaseOptions.Builder builder = FirebaseOptions.builder().setCredentials(credentials);
        if (!projectId.isBlank()) {
            builder.setProjectId(projectId);
        }
        return FirebaseApp.initializeApp(builder.build());
    }

    private InputStream openCredentialsStream() {
        if (!serviceAccountJson.isEmpty()) {
            String trimmed = serviceAccountJson;
            if (trimmed.startsWith("{")) {
                return new ByteArrayInputStream(trimmed.getBytes(StandardCharsets.UTF_8));
            }
            try {
                byte[] decoded = Base64.getDecoder().decode(trimmed.replaceAll("\\s+", ""));
                return new ByteArrayInputStream(decoded);
            } catch (IllegalArgumentException ex) {
                log.warn("FIREBASE_SERVICE_ACCOUNT_JSON is neither raw JSON nor valid base64.");
                return null;
            }
        }
        if (!credentialsPath.isEmpty()) {
            Path path = Path.of(credentialsPath);
            if (Files.isRegularFile(path) && Files.isReadable(path)) {
                try {
                    return Files.newInputStream(path);
                } catch (Exception ex) {
                    log.warn("Unable to read FIREBASE_CREDENTIALS_PATH: {}", ex.getMessage());
                }
            } else {
                log.warn("Configured FIREBASE_CREDENTIALS_PATH does not exist or is unreadable.");
            }
        }
        return null;
    }
}
