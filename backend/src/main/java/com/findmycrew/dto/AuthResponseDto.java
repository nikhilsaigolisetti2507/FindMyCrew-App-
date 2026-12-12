package com.findmycrew.dto;

import java.time.Instant;

public record AuthResponseDto(
    UserDto user,
    String accessToken,
    String tokenType,
    Instant expiresAt
) {
}
