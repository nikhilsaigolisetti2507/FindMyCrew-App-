package com.findmycrew.dto;

import java.time.Instant;

public record RoomChatDeleteDto(
    String roomId,
    String messageId,
    String deletedByUserId,
    String scope,
    Instant deletedAt,
    RoomChatMessageDto updatedMessage
) {
}
