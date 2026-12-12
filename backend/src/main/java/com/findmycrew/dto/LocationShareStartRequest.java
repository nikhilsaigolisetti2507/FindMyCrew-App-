package com.findmycrew.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;

public record LocationShareStartRequest(
    @DecimalMin(value = "-90.0", message = "Latitude must be >= -90.")
    @DecimalMax(value = "90.0", message = "Latitude must be <= 90.")
    Double latitude,

    @DecimalMin(value = "-180.0", message = "Longitude must be >= -180.")
    @DecimalMax(value = "180.0", message = "Longitude must be <= 180.")
    Double longitude,

    @DecimalMin(value = "0.0", message = "Accuracy must be non-negative.")
    Double accuracy,

    Double altitude,

    @DecimalMin(value = "0.0", message = "Speed must be non-negative.")
    Double speed,

    Double heading,

    Long deviceTimestamp,

    Long updateSequence
) {
}
