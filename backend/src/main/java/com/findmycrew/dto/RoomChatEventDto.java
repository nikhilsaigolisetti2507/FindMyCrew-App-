package com.findmycrew.dto;

import java.time.Instant;

public record RoomChatEventDto(
    String eventType,
    String roomId,
    String userId,
    RoomChatMessageDto message,
    RoomChatReadAckDto readAck,
    Instant eventTimestamp
) {
}
