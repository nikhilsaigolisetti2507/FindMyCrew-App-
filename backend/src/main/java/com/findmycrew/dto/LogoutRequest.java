package com.findmycrew.dto;

public record LogoutRequest(
    String refreshToken,
    String pushToken
) {
}
