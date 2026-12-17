package com.findmycrew.service;

import com.findmycrew.model.PushDeviceToken;
import com.findmycrew.model.UserNotification;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Push notification dispatch integration point for Expo Push / FCM / APNs.
 * Disabled by default until provider configuration (PUSH_NOTIFICATIONS_ENABLED=true
 * and valid provider credentials/project setup) is supplied on deployment.
 */
@Component
public class PushNotificationDispatcher {

    private static final Logger log = LoggerFactory.getLogger(PushNotificationDispatcher.class);

    private final boolean pushEnabled;
    private final String expoPushEndpoint;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public PushNotificationDispatcher(
        @Value("${app.notifications.push.enabled:false}") boolean pushEnabled,
        @Value("${app.notifications.push.expo-endpoint:https://exp.host/--/api/v2/push/send}") String expoPushEndpoint,
        ObjectMapper objectMapper
    ) {
        this.pushEnabled = pushEnabled;
        this.expoPushEndpoint = expoPushEndpoint;
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();
    }

    public boolean isPushEnabled() {
        return pushEnabled;
    }

    public void dispatch(UserNotification notification, List<PushDeviceToken> deviceTokens) {
        if (!pushEnabled || deviceTokens == null || deviceTokens.isEmpty()) {
            return;
        }

        UUID roomId = notification.getRoom() != null ? notification.getRoom().getId() : null;
        for (PushDeviceToken device : deviceTokens) {
            String rawToken = device.getPushToken();
            if (rawToken == null || rawToken.isBlank()) {
                continue;
            }
            boolean isExpoToken = rawToken.startsWith("ExponentPushToken[")
                || rawToken.startsWith("ExpoPushToken[")
                || "EXPO_PUSH".equalsIgnoreCase(device.getProvider());
            if (!isExpoToken) {
                log.debug("Skipping non-Expo push token for Expo Push endpoint platform={} provider={}",
                    device.getPlatform(), device.getProvider());
                continue;
            }
            try {
                // Strictly privacy-safe payload: NO latitude, longitude, address, or telemetry fields
                Map<String, Object> payload = Map.of(
                    "to", rawToken,
                    "title", notification.getTitle(),
                    "body", notification.getBody(),
                    "sound", "default",
                    "data", Map.of(
                        "eventType", notification.getEventType().name(),
                        "roomId", roomId != null ? roomId.toString() : ""
                    )
                );
                String json = objectMapper.writeValueAsString(payload);
                HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(expoPushEndpoint))
                    .timeout(Duration.ofSeconds(6))
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json))
                    .build();
                HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
                if (resp.statusCode() >= 400) {
                    log.warn("Push dispatch failed status={} platform={}", resp.statusCode(), device.getPlatform());
                }
            } catch (Exception ex) {
                log.debug("Push notification dispatch error for platform={}: {}", device.getPlatform(), ex.getMessage());
            }
        }
    }
}
