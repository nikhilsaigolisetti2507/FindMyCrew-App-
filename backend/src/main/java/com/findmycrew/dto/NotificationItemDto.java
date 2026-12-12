package com.findmycrew.dto;

import com.findmycrew.model.NotificationEventType;
import com.findmycrew.model.UserNotification;
import java.time.Instant;

public record NotificationItemDto(
    String id,
    String title,
    String message,
    Instant timestamp,
    boolean isRead,
    String type,
    String eventType,
    String relatedRoomId,
    String actorName
) {
    public static NotificationItemDto from(UserNotification n) {
        String category = switch (n.getEventType()) {
            case ROOM_INVITATION -> "INVITE";
            case MEMBER_JOINED, MEMBER_LEFT, MEMBER_REMOVED -> "ROOM";
            case SHARING_STARTED, SHARING_STOPPED -> "PRIVACY";
            case MEMBER_EXTENDED_OFFLINE, LOCATION_RECOVERED_AFTER_SYNC -> "SYSTEM";
        };
        return new NotificationItemDto(
            n.getId().toString(),
            n.getTitle(),
            n.getBody(),
            n.getCreatedAt(),
            n.isRead(),
            category,
            n.getEventType().name(),
            n.getRoom() != null ? n.getRoom().getId().toString() : null,
            n.getActor() != null ? n.getActor().getFullName() : null
        );
    }
}
