package com.findmycrew.dto;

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
    String relatedInvitationId,
    String relatedUserId,
    String actionStatus,
    String actorName,
    String relatedMessageId
) {
    public NotificationItemDto(
        String id,
        String title,
        String message,
        Instant timestamp,
        boolean isRead,
        String type,
        String eventType,
        String relatedRoomId,
        String relatedInvitationId,
        String relatedUserId,
        String actionStatus,
        String actorName
    ) {
        this(
            id,
            title,
            message,
            timestamp,
            isRead,
            type,
            eventType,
            relatedRoomId,
            relatedInvitationId,
            relatedUserId,
            actionStatus,
            actorName,
            null
        );
    }

    public static NotificationItemDto from(UserNotification n) {
        String category = switch (n.getEventType()) {
            case ROOM_INVITATION, JOIN_REQUEST -> "INVITE";
            case CHAT_MESSAGE, CHAT_IMAGE -> "CHAT";
            case MEMBER_JOINED, MEMBER_LEFT, MEMBER_REMOVED, JOIN_APPROVED, JOIN_DECLINED -> "ROOM";
            case SHARING_STARTED, SHARING_STOPPED -> "PRIVACY";
            case MEMBER_EXTENDED_OFFLINE, LOCATION_RECOVERED_AFTER_SYNC, LOW_SIGNAL_ALERT -> "SYSTEM";
        };
        String dedupKey = n.getDedupKey();
        String relatedMsgId = (dedupKey != null && dedupKey.startsWith("chat:"))
            ? dedupKey.substring("chat:".length())
            : null;
        return new NotificationItemDto(
            n.getId().toString(),
            n.getTitle(),
            n.getBody(),
            n.getCreatedAt(),
            n.isRead(),
            category,
            n.getEventType().name(),
            n.getRoom() != null ? n.getRoom().getId().toString() : null,
            n.getRelatedInvitationId() != null ? n.getRelatedInvitationId().toString() : null,
            n.getRelatedUserId() != null ? n.getRelatedUserId().toString() : null,
            n.getActionStatus(),
            n.getActor() != null ? n.getActor().getFullName() : null,
            relatedMsgId
        );
    }
}
