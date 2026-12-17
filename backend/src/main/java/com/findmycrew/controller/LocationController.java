package com.findmycrew.controller;

import com.findmycrew.dto.LocationBatchSyncRequest;
import com.findmycrew.dto.LocationBatchSyncResponseDto;
import com.findmycrew.dto.LocationShareStartRequest;
import com.findmycrew.dto.LocationUpdateRequest;
import com.findmycrew.dto.MemberLocationDto;
import com.findmycrew.dto.RoomLocationSnapshotDto;
import com.findmycrew.dto.SharingStatusDto;
import com.findmycrew.security.UserPrincipal;
import com.findmycrew.service.LocationService;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class LocationController {

    private final LocationService locationService;

    public LocationController(LocationService locationService) {
        this.locationService = locationService;
    }

    @PostMapping({"/locations/share/start", "/locations/share"})
    public ResponseEntity<SharingStatusDto> startSharing(
        @AuthenticationPrincipal UserPrincipal principal,
        @Valid @RequestBody(required = false) LocationShareStartRequest request
    ) {
        return ResponseEntity.ok(locationService.startSharing(principal.getId(), request));
    }

    @PostMapping("/locations/share/stop")
    public ResponseEntity<SharingStatusDto> stopSharingPost(
        @AuthenticationPrincipal UserPrincipal principal
    ) {
        return ResponseEntity.ok(locationService.stopSharing(principal.getId()));
    }

    @DeleteMapping("/locations/share")
    public ResponseEntity<SharingStatusDto> stopSharingDelete(
        @AuthenticationPrincipal UserPrincipal principal
    ) {
        return ResponseEntity.ok(locationService.stopSharing(principal.getId()));
    }

    @GetMapping("/locations/share/status")
    public ResponseEntity<SharingStatusDto> getSharingStatus(
        @AuthenticationPrincipal UserPrincipal principal
    ) {
        return ResponseEntity.ok(locationService.getSharingStatus(principal.getId()));
    }

    @PutMapping("/locations/update")
    public ResponseEntity<MemberLocationDto> updateLocation(
        @AuthenticationPrincipal UserPrincipal principal,
        @Valid @RequestBody LocationUpdateRequest request,
        @RequestHeader(value = "X-FindMyCrew-Tracking-Mode", required = false) String trackingMode
    ) {
        if ("background-service".equalsIgnoreCase(trackingMode)) {
            locationService.recordBackgroundServiceHeartbeat(principal.getId());
        }
        return ResponseEntity.ok(locationService.updateLocation(principal.getId(), request, null));
    }

    @PostMapping("/locations/sync-batch")
    public ResponseEntity<LocationBatchSyncResponseDto> syncOfflineBatch(
        @AuthenticationPrincipal UserPrincipal principal,
        @Valid @RequestBody LocationBatchSyncRequest request,
        @RequestHeader(value = "X-FindMyCrew-Tracking-Mode", required = false) String trackingMode
    ) {
        if ("background-service".equalsIgnoreCase(trackingMode)) {
            locationService.recordBackgroundServiceHeartbeat(principal.getId());
        }
        return ResponseEntity.ok(locationService.syncOfflineBatch(principal.getId(), request));
    }

    @GetMapping({"/rooms/{roomId}/locations", "/rooms/{roomId}/locations/latest"})
    public ResponseEntity<RoomLocationSnapshotDto> getRoomLocations(
        @AuthenticationPrincipal UserPrincipal principal,
        @PathVariable UUID roomId
    ) {
        return ResponseEntity.ok(locationService.getRoomLocationsSnapshot(roomId, principal.getId()));
    }
}
