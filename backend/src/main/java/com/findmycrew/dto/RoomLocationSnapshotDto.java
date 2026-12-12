package com.findmycrew.dto;

import java.time.Instant;
import java.util.List;

public record RoomLocationSnapshotDto(
    String roomId,
    String roomName,
    int totalMembers,
    int sharingMemberCount,
    int liveMemberCount,
    Instant serverTime,
    List<MemberLocationDto> members
) {
}
