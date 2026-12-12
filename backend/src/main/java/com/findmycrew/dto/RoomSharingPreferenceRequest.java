package com.findmycrew.dto;

import jakarta.validation.constraints.NotNull;

public record RoomSharingPreferenceRequest(
    @NotNull(message = "shared flag is required.")
    Boolean shared
) {
}
