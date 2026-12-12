package com.findmycrew.dto;

import java.time.Instant;

public record AuthResponseDto(
    UserDto user,
    String accessToken,
    String tokenType,
    Instant expiresAt,
    String refreshToken,
    Instant refreshExpiresAt
) {
    public AuthResponseDto(
        UserDto user,
        String accessToken,
        String tokenType,
        Instant expiresAt
    ) {
        this(user, accessToken, tokenType, expiresAt, null, null);
    }
}
