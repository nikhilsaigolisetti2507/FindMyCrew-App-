package com.findmycrew.dto;

import com.findmycrew.model.Room;
import com.findmycrew.model.RoomRole;
import java.time.Instant;

public record RoomDto(
    String id,
    String name,
    String description,
    String inviteCode,
    String iconName,
    String accentColor,
    String createdByUserId,
    String createdByName,
    String currentUserRole,
    boolean isActive,
    int memberCount,
    int activeMemberCount,
    Instant createdAt,
    Instant updatedAt,
    boolean currentUserLocationShared,
    boolean requireApproval,
    String latestActivitySummary,
    Instant latestActivityAt
) {

    public RoomDto(
        String id,
        String name,
        String description,
        String inviteCode,
        String iconName,
        String accentColor,
        String createdByUserId,
        String createdByName,
        String currentUserRole,
        boolean isActive,
        int memberCount,
        int activeMemberCount,
        Instant createdAt,
        Instant updatedAt,
        boolean currentUserLocationShared
    ) {
        this(
            id,
            name,
            description,
            inviteCode,
            iconName,
            accentColor,
            createdByUserId,
            createdByName,
            currentUserRole,
            isActive,
            memberCount,
            activeMemberCount,
            createdAt,
            updatedAt,
            currentUserLocationShared,
            false,
            null,
            null
        );
    }

    public static RoomDto from(Room room, RoomRole currentUserRole, int memberCount) {
        return from(room, currentUserRole, memberCount, 0, true, null, null);
    }

    public static RoomDto from(
        Room room,
        RoomRole currentUserRole,
        int memberCount,
        int activeMemberCount
    ) {
        return from(room, currentUserRole, memberCount, activeMemberCount, true, null, null);
    }

    public static RoomDto from(
        Room room,
        RoomRole currentUserRole,
        int memberCount,
        int activeMemberCount,
        boolean currentUserLocationShared
    ) {
        return from(
            room,
            currentUserRole,
            memberCount,
            activeMemberCount,
            currentUserLocationShared,
            null,
            null
        );
    }

    public static RoomDto from(
        Room room,
        RoomRole currentUserRole,
        int memberCount,
        int activeMemberCount,
        boolean currentUserLocationShared,
        String latestActivitySummary,
        Instant latestActivityAt
    ) {
        return new RoomDto(
            room.getId().toString(),
            room.getRoomName(),
            room.getDescription() != null ? room.getDescription() : "",
            room.getInviteCode(),
            room.getIconName(),
            room.getAccentColor(),
            room.getCreatedBy().getId().toString(),
            room.getCreatedBy().getFullName(),
            currentUserRole != null ? currentUserRole.name() : RoomRole.MEMBER.name(),
            room.isActive(),
            memberCount,
            activeMemberCount,
            room.getCreatedAt(),
            room.getUpdatedAt(),
            currentUserLocationShared,
            room.isRequireApproval(),
            latestActivitySummary,
            latestActivityAt
        );
    }
}
