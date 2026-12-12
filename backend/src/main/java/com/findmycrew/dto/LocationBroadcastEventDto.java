package com.findmycrew.dto;

import java.time.Instant;

public record LocationBroadcastEventDto(
    String eventType,
    String roomId,
    String userId,
    MemberLocationDto memberLocation,
    Instant eventTimestamp
) {
}
