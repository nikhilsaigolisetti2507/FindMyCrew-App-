package com.findmycrew.controller;

import com.findmycrew.dto.RoomDestinationDto;
import com.findmycrew.dto.RoomDestinationShareResponseDto;
import com.findmycrew.dto.ShareDestinationRequest;
import com.findmycrew.security.UserPrincipal;
import com.findmycrew.service.RoomDestinationService;
import jakarta.validation.Valid;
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
@RequestMapping("/api/rooms/{roomId}/destination")
public class RoomDestinationController {

    private final RoomDestinationService destinationService;

    public RoomDestinationController(RoomDestinationService destinationService) {
        this.destinationService = destinationService;
    }

    @GetMapping
    public ResponseEntity<RoomDestinationDto> getActiveDestination(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId
    ) {
        RoomDestinationDto active = destinationService.getActiveDestination(roomId, principal.getId());
        if (active == null) {
            return ResponseEntity.noContent().build();
        }
        return ResponseEntity.ok(active);
    }

    @PostMapping
    public ResponseEntity<RoomDestinationShareResponseDto> shareDestination(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId,
        @Valid @RequestBody ShareDestinationRequest request
    ) {
        RoomDestinationShareResponseDto response = destinationService.shareDestination(
            roomId,
            principal.getId(),
            request
        );
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @DeleteMapping
    public ResponseEntity<Void> clearDestination(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId
    ) {
        destinationService.clearDestination(roomId, principal.getId());
        return ResponseEntity.noContent().build();
    }
}
