package com.findmycrew.dto;

import jakarta.validation.constraints.NotNull;

public record RoomPrivacyUpdateRequest(
    @NotNull(message = "requireApproval is required.")
    Boolean requireApproval
) {
}
