package com.findmycrew.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record ShareDestinationRequest(
    @NotBlank(message = "Destination name is required.")
    @Size(max = 160, message = "Destination name cannot exceed 160 characters.")
    String name,

    @Size(max = 320, message = "Destination address cannot exceed 320 characters.")
    String address,

    @Size(max = 255, message = "Place ID cannot exceed 255 characters.")
    String placeId,

    @NotNull(message = "Latitude is required.")
    @DecimalMin(value = "-90.0", message = "Latitude must be >= -90.")
    @DecimalMax(value = "90.0", message = "Latitude must be <= 90.")
    Double latitude,

    @NotNull(message = "Longitude is required.")
    @DecimalMin(value = "-180.0", message = "Longitude must be >= -180.")
    @DecimalMax(value = "180.0", message = "Longitude must be <= 180.")
    Double longitude,

    @Size(max = 64, message = "Client message ID cannot exceed 64 characters.")
    String clientMessageId
) {
}
