package com.findmycrew.dto;

import java.util.List;

public record LocationBatchSyncResponseDto(
    int receivedCount,
    int acceptedCount,
    int duplicateCount,
    int ignoredOlderCount,
    int rejectedCount,
    List<String> syncedFixIds,
    List<String> rejectedFixIds,
    MemberLocationDto latestLocation
) {
}
