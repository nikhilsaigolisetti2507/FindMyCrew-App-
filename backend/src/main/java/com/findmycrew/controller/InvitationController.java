package com.findmycrew.controller;

import com.findmycrew.dto.CreateInvitationRequest;
import com.findmycrew.dto.InvitationPreviewDto;
import com.findmycrew.dto.JoinRoomRequest;
import com.findmycrew.dto.MessageResponseDto;
import com.findmycrew.dto.RoomDetailsDto;
import com.findmycrew.dto.RoomInvitationDto;
import com.findmycrew.security.UserPrincipal;
import com.findmycrew.service.InvitationService;
import com.findmycrew.service.LocationService;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class InvitationController {

    private final InvitationService invitationService;
    private final LocationService locationService;

    public InvitationController(
        InvitationService invitationService,
        LocationService locationService
    ) {
        this.invitationService = invitationService;
        this.locationService = locationService;
    }

    @PostMapping("/rooms/{roomId}/invitations")
    public ResponseEntity<RoomInvitationDto> createInvitation(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @Valid @RequestBody(required = false) CreateInvitationRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(invitationService.createInvitation(roomId, principal.getId(), request));
    }

    @GetMapping("/rooms/{roomId}/invitations")
    public ResponseEntity<List<RoomInvitationDto>> listRoomInvitations(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId
    ) {
        return ResponseEntity.ok(invitationService.listRoomInvitations(roomId, principal.getId()));
    }

    @DeleteMapping("/rooms/{roomId}/invitations/{invitationId}")
    public ResponseEntity<RoomInvitationDto> revokeInvitation(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @PathVariable UUID invitationId
    ) {
        return ResponseEntity.ok(
            invitationService.revokeInvitation(roomId, invitationId, principal.getId())
        );
    }

    @PostMapping("/rooms/join-by-code")
    public ResponseEntity<RoomDetailsDto> joinByCode(
        @AuthenticationPrincipal UserPrincipal principal,
        @Valid @RequestBody JoinRoomRequest request
    ) {
        RoomDetailsDto details = invitationService.joinRoomByCode(principal.getId(), request);
        if ("JOINED".equals(details.membershipOutcome())) {
            locationService.broadcastUserJoinedRoom(
                principal.getId(),
                UUID.fromString(details.room().id())
            );
        }
        return ResponseEntity.ok(details);
    }

    @PostMapping("/rooms/join-by-qr")
    public ResponseEntity<RoomDetailsDto> joinByQr(
        @AuthenticationPrincipal UserPrincipal principal,
        @Valid @RequestBody JoinRoomRequest request
    ) {
        return joinByCode(principal, request);
    }

    @GetMapping("/invitations/preview/{code}")
    public ResponseEntity<InvitationPreviewDto> previewInvitation(@PathVariable String code) {
        return ResponseEntity.ok(invitationService.previewInvitationByCode(code));
    }

    @GetMapping("/invitations/incoming")
    public ResponseEntity<List<RoomInvitationDto>> listIncomingInvitations(
        @AuthenticationPrincipal UserPrincipal principal
    ) {
        return ResponseEntity.ok(invitationService.listIncomingInvitations(principal.getId()));
    }

    @PostMapping("/invitations/{invitationId}/accept")
    public ResponseEntity<RoomDetailsDto> acceptIncomingInvitation(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID invitationId
    ) {
        RoomDetailsDto details = invitationService.acceptIncomingInvitation(invitationId, principal.getId());
        if ("JOINED".equals(details.membershipOutcome())) {
            locationService.broadcastUserJoinedRoom(
                principal.getId(),
                UUID.fromString(details.room().id())
            );
        }
        return ResponseEntity.ok(details);
    }

    @PostMapping("/invitations/{invitationId}/decline")
    public ResponseEntity<MessageResponseDto> declineIncomingInvitation(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID invitationId
    ) {
        invitationService.declineIncomingInvitation(invitationId, principal.getId());
        return ResponseEntity.ok(new MessageResponseDto("Invitation declined."));
    }

    @GetMapping("/rooms/{roomId}/join-requests")
    public ResponseEntity<List<com.findmycrew.dto.RoomMemberDto>> listPendingJoinRequests(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId
    ) {
        return ResponseEntity.ok(invitationService.listPendingJoinRequests(roomId, principal.getId()));
    }

    @PostMapping("/rooms/{roomId}/join-requests/{userId}/approve")
    public ResponseEntity<com.findmycrew.dto.RoomMemberDto> approveJoinRequest(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @PathVariable UUID userId
    ) {
        var approved = invitationService.approveJoinRequest(roomId, userId, principal.getId());
        locationService.broadcastUserJoinedRoom(userId, roomId);
        return ResponseEntity.ok(approved);
    }

    @PostMapping("/rooms/{roomId}/join-requests/{userId}/decline")
    public ResponseEntity<MessageResponseDto> declineJoinRequest(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @PathVariable UUID userId
    ) {
        invitationService.declineJoinRequest(roomId, userId, principal.getId());
        return ResponseEntity.ok(new MessageResponseDto("Join request declined."));
    }
}
