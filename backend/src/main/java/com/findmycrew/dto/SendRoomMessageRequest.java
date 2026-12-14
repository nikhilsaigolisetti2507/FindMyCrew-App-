package com.findmycrew.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Size;

public record SendRoomMessageRequest(
    @Size(max = 2000, message = "Message cannot exceed 2000 characters.")
    String content,
    @Size(max = 64, message = "Client message ID cannot exceed 64 characters.")
    String clientMessageId,
    @Size(max = 24, message = "Message type must be 24 characters or less.")
    String messageType,
    @Size(max = 2000000, message = "Media attachment exceeds size limit.")
    String mediaUrl,
    @DecimalMin(value = "-90.0", message = "Latitude must be >= -90.")
    @DecimalMax(value = "90.0", message = "Latitude must be <= 90.")
    Double latitude,
    @DecimalMin(value = "-180.0", message = "Longitude must be >= -180.")
    @DecimalMax(value = "180.0", message = "Longitude must be <= 180.")
    Double longitude,
    @DecimalMin(value = "0.0", message = "Location accuracy must be non-negative.")
    Double locationAccuracy,
    @Size(max = 160, message = "Place label cannot exceed 160 characters.")
    String placeLabel
) {

    public SendRoomMessageRequest(String content, String clientMessageId) {
        this(content, clientMessageId, null, null, null, null, null, null);
    }
}
