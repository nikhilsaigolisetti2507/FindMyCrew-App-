package com.findmycrew.service;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Immutable privacy-safe push payload passed after DB commit to push transports.
 * Never holds GPS coordinates, street addresses, or user credentials.
 */
public record PushNotificationPayload(
    String notificationId,
    String eventType,
    String roomId,
    String roomName,
    String senderId,
    String senderName,
    String messageId,
    String conversationType,
    String title,
    String body
) {
    public Map<String, String> toDataMap() {
        Map<String, String> data = new LinkedHashMap<>();
        if (notificationId != null && !notificationId.isBlank()) {
            data.put("notificationId", notificationId);
        }
        if (eventType != null && !eventType.isBlank()) {
            data.put("eventType", eventType);
        }
        if (roomId != null && !roomId.isBlank()) {
            data.put("roomId", roomId);
            data.put("screen", "RoomChat");
        } else {
            data.put("screen", "Notifications");
        }
        if (roomName != null && !roomName.isBlank()) {
            data.put("roomName", roomName);
        }
        if (senderId != null && !senderId.isBlank()) {
            data.put("senderId", senderId);
        }
        if (senderName != null && !senderName.isBlank()) {
            data.put("senderName", senderName);
        }
        if (messageId != null && !messageId.isBlank()) {
            data.put("messageId", messageId);
        }
        if (conversationType != null && !conversationType.isBlank()) {
            data.put("conversationType", conversationType);
        }
        return data;
    }
}
