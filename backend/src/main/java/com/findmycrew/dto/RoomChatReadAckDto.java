package com.findmycrew.dto;

import java.time.Instant;
import java.util.List;

public record RoomChatReadAckDto(
    String roomId,
    String userId,
    long lastReadSeq,
    long unreadCount,
    Instant readAt,
    List<String> readMessageIds
) {
    public RoomChatReadAckDto(
        String roomId,
        String userId,
        long lastReadSeq,
        long unreadCount,
        Instant readAt
    ) {
        this(roomId, userId, lastReadSeq, unreadCount, readAt, List.of());
    }
}
