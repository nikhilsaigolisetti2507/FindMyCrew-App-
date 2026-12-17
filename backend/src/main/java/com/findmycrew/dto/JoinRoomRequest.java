package com.findmycrew.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record JoinRoomRequest(
    @NotBlank(message = "Invitation code is required.")
    @Size(min = 4, max = 256, message = "Enter a valid invitation code or QR link.")
    String invitationCode
) {
}
