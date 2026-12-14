package com.findmycrew.dto;

import java.time.Instant;

public record ChatRoomSummaryDto(
    String roomId,
    String roomName,
    String description,
    String iconName,
    String accentColor,
    String currentUserRole,
    int memberCount,
    int activeMemberCount,
    int onlineMemberCount,
    RoomChatMessageDto lastMessage,
    long unreadCount,
    long lastReadSeq,
    Instant latestActivityAt
) {
}
