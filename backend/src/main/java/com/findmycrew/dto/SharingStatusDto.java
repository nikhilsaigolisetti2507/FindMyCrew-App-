package com.findmycrew.dto;

import com.findmycrew.model.MemberLocationStatus;
import java.time.Instant;
import java.util.List;

public record SharingStatusDto(
    boolean sharingEnabled,
    int activeRoomCount,
    List<String> activeRoomIds,
    MemberLocationStatus status,
    Instant lastUpdated,
    MemberLocationDto latestLocation
) {
}
