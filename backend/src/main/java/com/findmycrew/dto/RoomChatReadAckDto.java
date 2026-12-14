package com.findmycrew.dto;

import java.time.Instant;

public record RoomChatReadAckDto(
    String roomId,
    String userId,
    long lastReadSeq,
    long unreadCount,
    Instant readAt
) {
}
