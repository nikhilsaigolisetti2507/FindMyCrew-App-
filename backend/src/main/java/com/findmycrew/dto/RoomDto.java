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
    boolean currentUserLocationShared
) {

    public static RoomDto from(Room room, RoomRole currentUserRole, int memberCount) {
        return from(room, currentUserRole, memberCount, 0, true);
    }

    public static RoomDto from(
        Room room,
        RoomRole currentUserRole,
        int memberCount,
        int activeMemberCount
    ) {
        return from(room, currentUserRole, memberCount, activeMemberCount, true);
    }

    public static RoomDto from(
        Room room,
        RoomRole currentUserRole,
        int memberCount,
        int activeMemberCount,
        boolean currentUserLocationShared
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
            currentUserLocationShared
        );
    }
}
