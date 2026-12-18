package com.findmycrew.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record RegisterPushTokenRequest(
    @NotBlank(message = "Push token is required.")
    @Size(max = 512, message = "Push token is too long.")
    String pushToken,
    @NotBlank(message = "Device platform is required.")
    @Size(max = 16, message = "Platform must be android, ios, or web.")
    String platform,
    @Size(max = 32, message = "Provider name must be 32 characters or fewer.")
    String provider,
    @Size(max = 128, message = "Device ID must be 128 characters or fewer.")
    String deviceId,
    @Size(max = 120, message = "Device name must be 120 characters or fewer.")
    String deviceName
) {
    public RegisterPushTokenRequest(String pushToken, String platform, String provider) {
        this(pushToken, platform, provider, null, null);
    }
}
