package com.findmycrew.dto;

import java.time.Instant;
import java.util.List;

public record RoomChatDeliveryAckDto(
    String roomId,
    String userId,
    long deliveredUpToSeq,
    List<String> deliveredMessageIds,
    Instant deliveredAt
) {
}
