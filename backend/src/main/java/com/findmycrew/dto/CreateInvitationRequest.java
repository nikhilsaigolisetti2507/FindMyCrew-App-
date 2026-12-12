package com.findmycrew.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.util.UUID;

public record CreateInvitationRequest(
    @Min(value = 1, message = "Expiration must be at least 1 hour.")
    @Max(value = 720, message = "Expiration cannot exceed 720 hours.")
    Integer expiresInHours,

    @Min(value = 1, message = "Maximum uses must be at least 1.")
    @Max(value = 500, message = "Maximum uses cannot exceed 500.")
    Integer maxUses,

    UUID invitedUserId,

    Boolean rotateRoomCode
) {
}
