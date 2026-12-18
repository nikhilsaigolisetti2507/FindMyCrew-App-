package com.findmycrew.controller;

import com.findmycrew.dto.CreateRoomRequest;
import com.findmycrew.dto.MessageResponseDto;
import com.findmycrew.dto.RoomActivityEventDto;
import com.findmycrew.dto.RoomChatMuteDto;
import com.findmycrew.dto.RoomDetailsDto;
import com.findmycrew.dto.RoomDto;
import com.findmycrew.dto.RoomMemberDto;
import com.findmycrew.dto.RoomPrivacyUpdateRequest;
import com.findmycrew.dto.RoomSharingPreferenceRequest;
import com.findmycrew.security.UserPrincipal;
import com.findmycrew.service.LocationService;
import com.findmycrew.service.RoomActivityService;
import com.findmycrew.service.RoomService;
import com.findmycrew.websocket.RoomChatEventPublisher;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/rooms")
public class RoomController {

    private final RoomService roomService;
    private final LocationService locationService;
    private final RoomChatEventPublisher roomChatEventPublisher;
    private final RoomActivityService roomActivityService;

    public RoomController(
        RoomService roomService,
        LocationService locationService,
        RoomChatEventPublisher roomChatEventPublisher,
        RoomActivityService roomActivityService
    ) {
        this.roomService = roomService;
        this.locationService = locationService;
        this.roomChatEventPublisher = roomChatEventPublisher;
        this.roomActivityService = roomActivityService;
    }

    @PostMapping
    public ResponseEntity<RoomDto> createRoom(
        @AuthenticationPrincipal UserPrincipal principal,
        @Valid @RequestBody CreateRoomRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(roomService.createRoom(principal.getId(), request));
    }

    @GetMapping
    public ResponseEntity<List<RoomDto>> getRooms(@AuthenticationPrincipal UserPrincipal principal) {
        return ResponseEntity.ok(
            locationService.enrichRoomsWithActiveCounts(
                roomService.getRoomsForUser(principal.getId())
            )
        );
    }

    @GetMapping("/activity")
    public ResponseEntity<List<RoomActivityEventDto>> getRecentActivity(
        @AuthenticationPrincipal UserPrincipal principal,
        @RequestParam(defaultValue = "20") int limit
    ) {
        return ResponseEntity.ok(
            roomActivityService.getRecentActivityForUser(principal.getId(), limit)
        );
    }

    @PatchMapping("/{roomId}/privacy")
    public ResponseEntity<RoomDto> updateRoomPrivacy(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @Valid @RequestBody RoomPrivacyUpdateRequest request
    ) {
        RoomDto updated = roomService.updateRoomPrivacy(
            roomId,
            principal.getId(),
            Boolean.TRUE.equals(request.requireApproval())
        );
        return ResponseEntity.ok(locationService.enrichRoomDtoWithActiveCount(updated));
    }

    @GetMapping("/{roomId}")
    public ResponseEntity<RoomDetailsDto> getRoomDetails(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId
    ) {
        RoomDetailsDto details = roomService.getRoomDetails(roomId, principal.getId());
        RoomDto enrichedRoom = locationService.enrichRoomDtoWithActiveCount(details.room());
        return ResponseEntity.ok(
            new RoomDetailsDto(enrichedRoom, details.members(), details.invitations())
        );
    }

    @PostMapping("/{roomId}/invite-code/regenerate")
    public ResponseEntity<RoomDto> regenerateInviteCode(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId
    ) {
        RoomDto updated = roomService.regenerateRoomInviteCode(roomId, principal.getId());
        return ResponseEntity.ok(locationService.enrichRoomDtoWithActiveCount(updated));
    }

    @PatchMapping("/{roomId}/location-sharing")
    public ResponseEntity<RoomMemberDto> updateRoomLocationSharing(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @Valid @RequestBody RoomSharingPreferenceRequest request
    ) {
        boolean shared = Boolean.TRUE.equals(request.shared());
        RoomMemberDto updated = roomService.updateRoomLocationSharing(roomId, principal.getId(), shared);
        locationService.handleMemberSharingToggledForRoom(roomId, principal.getId(), shared);
        return ResponseEntity.ok(updated);
    }

    @GetMapping("/{roomId}/notifications/mute")
    public ResponseEntity<RoomChatMuteDto> getRoomChatMute(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId
    ) {
        return ResponseEntity.ok(new RoomChatMuteDto(roomService.isRoomChatMuted(roomId, principal.getId())));
    }

    @PutMapping("/{roomId}/notifications/mute")
    public ResponseEntity<RoomChatMuteDto> updateRoomChatMute(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @Valid @RequestBody RoomChatMuteDto request
    ) {
        boolean muted = roomService.updateRoomChatMute(
            roomId,
            principal.getId(),
            Boolean.TRUE.equals(request.muted())
        );
        return ResponseEntity.ok(new RoomChatMuteDto(muted));
    }

    @DeleteMapping("/{roomId}/leave")
    public ResponseEntity<MessageResponseDto> leaveRoom(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId
    ) {
        roomService.leaveRoom(roomId, principal.getId());
        roomChatEventPublisher.publishRoomSystemEvent(roomId, "MEMBER_LEFT_ROOM", principal.getId());
        locationService.handleMemberRemovedFromRoom(roomId, principal.getId(), "MEMBER_LEFT_ROOM");
        return ResponseEntity.ok(new MessageResponseDto("You have left the room."));
    }

    @DeleteMapping("/{roomId}")
    public ResponseEntity<MessageResponseDto> deleteRoom(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId
    ) {
        roomService.deleteRoom(roomId, principal.getId());
        roomChatEventPublisher.publishRoomSystemEvent(roomId, "ROOM_DELETED", principal.getId());
        locationService.handleRoomDeleted(roomId);
        return ResponseEntity.ok(new MessageResponseDto("Room deleted successfully."));
    }
}
