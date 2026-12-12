package com.findmycrew.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record RegisterPushTokenRequest(
    @NotBlank(message = "Push token is required.")
    @Size(max = 255, message = "Push token is too long.")
    String pushToken,
    @NotBlank(message = "Device platform is required.")
    @Size(max = 16, message = "Platform must be android, ios, or web.")
    String platform,
    @Size(max = 32, message = "Provider name must be 32 characters or fewer.")
    String provider
) {
}
