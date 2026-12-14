package com.findmycrew.dto;

import com.findmycrew.model.RoomMember;
import java.time.Instant;

public record RoomMemberDto(
    String id,
    String roomId,
    String userId,
    UserDto user,
    String role,
    String membershipStatus,
    String markerColor,
    Instant joinedAt,
    boolean locationShared,
    boolean online,
    Instant lastActiveAt
) {

    public static RoomMemberDto from(RoomMember member) {
        return from(member, false, null);
    }

    public static RoomMemberDto from(RoomMember member, boolean online, Instant lastActiveAt) {
        return new RoomMemberDto(
            member.getId().toString(),
            member.getRoom().getId().toString(),
            member.getUser().getId().toString(),
            UserDto.from(member.getUser()),
            member.getRole().name(),
            member.getMembershipStatus().name(),
            member.getMarkerColor(),
            member.getJoinedAt(),
            member.isLocationShared(),
            online,
            lastActiveAt
        );
    }
}
