package com.findmycrew.dto;

import java.time.Instant;

/**
 * Public non-PII invitation metadata shown before login on web fallback pages
 * and App Link confirmation screens. Never exposes user emails, user IDs, or coordinates.
 */
public record InvitationPreviewDto(
    boolean valid,
    String status,
    String invitationCode,
    String roomName,
    String roomIconName,
    String roomAccentColor,
    boolean requireApproval,
    int memberCount,
    Instant expiresAt,
    String message
) {
}
