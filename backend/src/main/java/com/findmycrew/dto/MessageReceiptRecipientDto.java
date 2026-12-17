package com.findmycrew.dto;

import java.time.Instant;

public record MessageReceiptRecipientDto(
    String userId,
    String fullName,
    String username,
    String avatarColor,
    String avatarInitials,
    String profileImageUrl,
    Instant deliveredAt,
    Instant readAt
) {
}
