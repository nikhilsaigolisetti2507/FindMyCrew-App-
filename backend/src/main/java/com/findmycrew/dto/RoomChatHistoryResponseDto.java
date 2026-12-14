package com.findmycrew.dto;

import java.util.List;

public record RoomChatHistoryResponseDto(
    String roomId,
    List<RoomChatMessageDto> messages,
    boolean hasMore,
    Long nextCursorSeq,
    long unreadCount,
    long lastReadSeq
) {
}
