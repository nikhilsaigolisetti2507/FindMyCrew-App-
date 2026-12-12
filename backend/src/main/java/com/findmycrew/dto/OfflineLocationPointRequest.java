package com.findmycrew.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record OfflineLocationPointRequest(
    @NotBlank(message = "clientFixId is required for deduplication.")
    @Size(max = 128, message = "clientFixId must be 128 characters or fewer.")
    String clientFixId,
    @NotNull(message = "Latitude is required.") Double latitude,
    @NotNull(message = "Longitude is required.") Double longitude,
    Double accuracy,
    Double altitude,
    Double speed,
    Double heading,
    @NotNull(message = "Device GPS timestamp is required.") Long deviceTimestamp,
    Long updateSequence
) {
}
