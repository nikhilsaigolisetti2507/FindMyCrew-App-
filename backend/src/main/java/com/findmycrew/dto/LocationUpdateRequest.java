package com.findmycrew.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record LocationUpdateRequest(
    @NotNull(message = "Latitude is required.")
    @DecimalMin(value = "-90.0", message = "Latitude must be >= -90.")
    @DecimalMax(value = "90.0", message = "Latitude must be <= 90.")
    Double latitude,

    @NotNull(message = "Longitude is required.")
    @DecimalMin(value = "-180.0", message = "Longitude must be >= -180.")
    @DecimalMax(value = "180.0", message = "Longitude must be <= 180.")
    Double longitude,

    @DecimalMin(value = "0.0", message = "Accuracy must be non-negative.")
    Double accuracy,

    Double altitude,

    @DecimalMin(value = "0.0", message = "Speed must be non-negative.")
    Double speed,

    Double heading,

    @NotNull(message = "Device timestamp is required.")
    Long deviceTimestamp,

    Long updateSequence,

    @Min(value = 0, message = "Battery level must be >= 0.")
    @Max(value = 100, message = "Battery level must be <= 100.")
    Integer batteryLevel,

    @Size(max = 160, message = "Place label must be 160 characters or less.")
    String placeLabel
) {

    public LocationUpdateRequest(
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
