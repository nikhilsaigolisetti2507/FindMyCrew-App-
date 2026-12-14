package com.findmycrew.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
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
    Long updateSequence,
    @Min(value = 0, message = "Battery level must be >= 0.")
    @Max(value = 100, message = "Battery level must be <= 100.")
    Integer batteryLevel,
    @Size(max = 160, message = "Place label must be 160 characters or less.")
    String placeLabel
) {

    public OfflineLocationPointRequest(
        String clientFixId,
        Double latitude,
        Double longitude,
        Double accuracy,
        Double altitude,
        Double speed,
        Double heading,
        Long deviceTimestamp,
        Long updateSequence
    ) {
        this(
            clientFixId,
            latitude,
            longitude,
            accuracy,
            altitude,
            speed,
            heading,
            deviceTimestamp,
            updateSequence,
            null,
            null
        );
    }
}
