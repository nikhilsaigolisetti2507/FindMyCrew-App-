package com.findmycrew.controller;

import com.findmycrew.dto.MessageResponseDto;
import com.findmycrew.dto.RoomMemberDto;
import com.findmycrew.dto.UpdateMemberRoleRequest;
import com.findmycrew.security.UserPrincipal;
import com.findmycrew.service.LocationService;
import com.findmycrew.service.MemberService;
import com.findmycrew.websocket.RoomChatEventPublisher;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/rooms/{roomId}/members")
public class MemberController {

    private final MemberService memberService;
    private final LocationService locationService;
    private final RoomChatEventPublisher roomChatEventPublisher;

    public MemberController(
        MemberService memberService,
        LocationService locationService,
        RoomChatEventPublisher roomChatEventPublisher
    ) {
        this.memberService = memberService;
        this.locationService = locationService;
        this.roomChatEventPublisher = roomChatEventPublisher;
    }

    @GetMapping
    public ResponseEntity<List<RoomMemberDto>> getMembers(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId
    ) {
        return ResponseEntity.ok(memberService.getRoomMembers(roomId, principal.getId()));
    }

    @DeleteMapping("/{userId}")
    public ResponseEntity<MessageResponseDto> removeMember(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @PathVariable UUID userId
    ) {
        memberService.removeMember(roomId, userId, principal.getId());
        roomChatEventPublisher.publishRoomSystemEvent(roomId, "MEMBER_REMOVED", userId);
        locationService.handleMemberRemovedFromRoom(roomId, userId, "MEMBER_REMOVED");
        return ResponseEntity.ok(new MessageResponseDto("Member removed from room."));
    }

    @PutMapping("/{userId}/role")
    public ResponseEntity<RoomMemberDto> updateMemberRole(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @PathVariable UUID userId,
        @Valid @RequestBody UpdateMemberRoleRequest request
    ) {
        return ResponseEntity.ok(
            memberService.updateMemberRole(roomId, userId, request, principal.getId())
        );
    }
}
