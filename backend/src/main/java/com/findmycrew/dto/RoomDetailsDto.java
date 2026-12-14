package com.findmycrew.dto;

import java.util.List;

public record RoomDetailsDto(
    RoomDto room,
    List<RoomMemberDto> members,
    List<RoomInvitationDto> invitations,
    String membershipOutcome
) {

    public RoomDetailsDto(
        RoomDto room,
        List<RoomMemberDto> members,
        List<RoomInvitationDto> invitations
    ) {
        this(room, members, invitations, "JOINED");
    }
}
