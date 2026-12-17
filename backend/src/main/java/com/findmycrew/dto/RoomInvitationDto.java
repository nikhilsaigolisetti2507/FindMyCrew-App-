package com.findmycrew.dto;

import com.findmycrew.model.InvitationStatus;
import com.findmycrew.model.RoomInvitation;
import java.time.Instant;

public record RoomInvitationDto(
    String id,
    String roomId,
    String roomName,
    String roomIconName,
    String roomAccentColor,
    String invitedByUserId,
    String invitedByName,
    String invitedUserId,
    String invitationCode,
    String qrPayload,
    String status,
    Instant expiresAt,
    Instant createdAt,
    Integer maxUses,
    int usageCount
) {

    public RoomInvitationDto(
        String id,
        String roomId,
        String roomName,
        String roomIconName,
        String roomAccentColor,
        String invitedByUserId,
        String invitedByName,
        String invitedUserId,
        String invitationCode,
        String status,
        Instant expiresAt,
        Instant createdAt,
        Integer maxUses,
        int usageCount
    ) {
        this(
            id,
            roomId,
            roomName,
            roomIconName,
            roomAccentColor,
            invitedByUserId,
            invitedByName,
            invitedUserId,
            invitationCode,
            buildQrPayload(invitationCode),
            status,
            expiresAt,
            createdAt,
            maxUses,
            usageCount
        );
    }

    public static String buildQrPayload(String invitationCode) {
        if (invitationCode == null || invitationCode.isBlank()) {
            return "";
        }
        return "findmycrew://join/" + invitationCode.trim();
    }

    public static RoomInvitationDto from(RoomInvitation invitation) {
        InvitationStatus effectiveStatus = invitation.getStatus();
        if (effectiveStatus == InvitationStatus.ACTIVE
            && invitation.getExpiresAt().isBefore(Instant.now())) {
            effectiveStatus = InvitationStatus.EXPIRED;
        } else if (effectiveStatus == InvitationStatus.ACTIVE
            && invitation.getMaxUses() != null
            && invitation.getUsageCount() >= invitation.getMaxUses()) {
            effectiveStatus = InvitationStatus.FULL;
        }

        return new RoomInvitationDto(
            invitation.getId().toString(),
            invitation.getRoom().getId().toString(),
            invitation.getRoom().getRoomName(),
            invitation.getRoom().getIconName(),
            invitation.getRoom().getAccentColor(),
            invitation.getInvitedBy().getId().toString(),
            invitation.getInvitedBy().getFullName(),
            invitation.getInvitedUser() != null ? invitation.getInvitedUser().getId().toString() : null,
            invitation.getInvitationCode(),
            buildQrPayload(invitation.getInvitationCode()),
            effectiveStatus.name(),
            invitation.getExpiresAt(),
            invitation.getCreatedAt(),
            invitation.getMaxUses(),
            invitation.getUsageCount()
        );
    }
}
