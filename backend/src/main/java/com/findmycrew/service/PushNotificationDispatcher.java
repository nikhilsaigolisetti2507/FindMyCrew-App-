package com.findmycrew.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.model.PushDeviceToken;
import com.findmycrew.model.UserNotification;
import com.findmycrew.repository.PushDeviceTokenRepository;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Push notification dispatch integration point for FCM HTTP v1 (Firebase Admin SDK)
 * and Expo Push fallback. Disabled by default until provider configuration
 * (PUSH_NOTIFICATIONS_ENABLED=true and valid Firebase service-account credentials)
 * is supplied on deployment.
 */
@Component
public class PushNotificationDispatcher {

    private static final Logger log = LoggerFactory.getLogger(PushNotificationDispatcher.class);

    private final boolean pushEnabled;
    private final String expoPushEndpoint;
    private final ObjectMapper objectMapper;
    private final PushDeviceTokenRepository pushTokenRepository;
    private final FcmMessageSender fcmMessageSender;
    private final HttpClient httpClient;

    public PushNotificationDispatcher(
        boolean pushEnabled,
        String expoPushEndpoint,
        ObjectMapper objectMapper
    ) {
        this(
            pushEnabled,
            expoPushEndpoint,
            objectMapper,
            (PushDeviceTokenRepository) null,
            (FcmMessageSender) null
        );
    }

    @Autowired
    public PushNotificationDispatcher(
        @Value("${app.notifications.push.enabled:false}") boolean pushEnabled,
        @Value("${app.notifications.push.expo-endpoint:https://exp.host/--/api/v2/push/send}") String expoPushEndpoint,
        ObjectMapper objectMapper,
        ObjectProvider<PushDeviceTokenRepository> pushTokenRepositoryProvider,
        ObjectProvider<FcmMessageSender> fcmMessageSenderProvider
    ) {
        this(
            pushEnabled,
            expoPushEndpoint,
            objectMapper,
            pushTokenRepositoryProvider != null ? pushTokenRepositoryProvider.getIfAvailable() : null,
            fcmMessageSenderProvider != null ? fcmMessageSenderProvider.getIfAvailable() : null
        );
    }

    PushNotificationDispatcher(
        boolean pushEnabled,
        String expoPushEndpoint,
        ObjectMapper objectMapper,
        PushDeviceTokenRepository pushTokenRepository,
        FcmMessageSender fcmMessageSender
    ) {
        this.pushEnabled = pushEnabled;
        this.expoPushEndpoint = expoPushEndpoint;
        this.objectMapper = objectMapper;
        this.pushTokenRepository = pushTokenRepository;
        this.fcmMessageSender = fcmMessageSender;
        this.httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();
    }

    public boolean isPushEnabled() {
        return pushEnabled;
    }

    public boolean isFcmReady() {
        return pushEnabled && fcmMessageSender != null && fcmMessageSender.isReady();
    }

    public void dispatch(UserNotification notification, List<PushDeviceToken> deviceTokens) {
        if (notification == null) {
            return;
        }
        UUID roomId = notification.getRoom() != null ? notification.getRoom().getId() : null;
        String roomName = notification.getRoom() != null ? notification.getRoom().getRoomName() : "";
        String senderId = notification.getActor() != null ? notification.getActor().getId().toString() : "";
        String senderName = notification.getActor() != null ? notification.getActor().getFullName() : "";

        PushNotificationPayload payload = new PushNotificationPayload(
            notification.getId() != null ? notification.getId().toString() : "",
            notification.getEventType().name(),
            roomId != null ? roomId.toString() : "",
            roomName,
            senderId,
            senderName,
            null,
            null,
            notification.getTitle(),
            notification.getBody()
        );
        dispatch(payload, deviceTokens);
    }

    public void dispatch(PushNotificationPayload payload, List<PushDeviceToken> deviceTokens) {
        if (!pushEnabled || payload == null || deviceTokens == null || deviceTokens.isEmpty()) {
            return;
        }

        List<String> invalidTokens = new ArrayList<>();
        for (PushDeviceToken device : deviceTokens) {
            String rawToken = device.getPushToken();
            if (rawToken == null || rawToken.isBlank()) {
                continue;
            }
            boolean isExpoToken = rawToken.startsWith("ExponentPushToken[")
                || rawToken.startsWith("ExpoPushToken[")
                || "EXPO_PUSH".equalsIgnoreCase(device.getProvider());

            if (!isExpoToken) {
                if (fcmMessageSender != null && fcmMessageSender.isReady()) {
                    FcmMessageSender.SendOutcome outcome = fcmMessageSender.sendToToken(rawToken, payload);
                    if (outcome == FcmMessageSender.SendOutcome.INVALID_TOKEN) {
                        invalidTokens.add(rawToken);
                    }
                } else {
                    log.debug(
                        "Skipping FCM push token because Firebase Admin SDK credentials are not configured platform={}",
                        device.getPlatform()
                    );
                }
                continue;
            }

            sendExpoPush(rawToken, device, payload, invalidTokens);
        }

        if (!invalidTokens.isEmpty() && pushTokenRepository != null) {
            try {
                pushTokenRepository.deleteByPushTokenIn(invalidTokens);
            } catch (Exception ex) {
                log.warn("Unable to prune invalid push tokens: {}", ex.getMessage());
            }
        }
    }

    private void sendExpoPush(
        String rawToken,
        PushDeviceToken device,
        PushNotificationPayload payload,
        List<String> invalidTokens
    ) {
        try {
            // Strictly privacy-safe payload: NO latitude, longitude, address, or telemetry fields
            Map<String, Object> bodyMap = new LinkedHashMap<>();
            bodyMap.put("to", rawToken);
            bodyMap.put("title", payload.title());
            bodyMap.put("body", payload.body());
            bodyMap.put("sound", "default");
            bodyMap.put("channelId", "findmycrew-alerts");
            bodyMap.put("data", payload.toDataMap());

            String json = objectMapper.writeValueAsString(bodyMap);
            HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create(expoPushEndpoint))
                .timeout(Duration.ofSeconds(6))
                .header("Content-Type", "application/json")
                .header("Accept", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json))
                .build();
            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() >= 400) {
                log.warn("Expo push dispatch failed status={} platform={}", resp.statusCode(), device.getPlatform());
            } else if (resp.body() != null && resp.body().contains("DeviceNotRegistered")) {
                try {
                    JsonNode root = objectMapper.readTree(resp.body());
                    JsonNode data = root.path("data");
                    JsonNode ticket = data.isArray() && !data.isEmpty() ? data.get(0) : data;
                    if ("DeviceNotRegistered".equalsIgnoreCase(ticket.path("details").path("error").asText())) {
                        invalidTokens.add(rawToken);
                    }
                } catch (Exception ignored) {
                    // Best-effort ticket parse
                }
            }
        } catch (Exception ex) {
            log.debug("Expo push dispatch error for platform={}: {}", device.getPlatform(), ex.getMessage());
        }
    }
}
