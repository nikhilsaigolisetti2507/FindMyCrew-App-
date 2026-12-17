package com.findmycrew.dto;

import java.time.Instant;

public record RoomChatClearDto(
    String roomId,
    String clearedByUserId,
    long clearedUpToSeq,
    Instant clearedAt
) {
}
