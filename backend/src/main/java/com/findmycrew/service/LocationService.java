package com.findmycrew.service;

import com.findmycrew.config.LocationProperties;
import com.findmycrew.dto.LocationBatchSyncRequest;
import com.findmycrew.dto.LocationBatchSyncResponseDto;
import com.findmycrew.dto.LocationBroadcastEventDto;
import com.findmycrew.dto.LocationShareStartRequest;
import com.findmycrew.dto.LocationUpdateRequest;
import com.findmycrew.dto.MemberLocationDto;
import com.findmycrew.dto.OfflineLocationPointRequest;
import com.findmycrew.dto.RoomDestinationDto;
import com.findmycrew.dto.RoomDto;
import com.findmycrew.dto.RoomLocationSnapshotDto;
import com.findmycrew.dto.SharingStatusDto;
import com.findmycrew.dto.UserDto;
import com.findmycrew.exception.BadRequestException;
import com.findmycrew.exception.ForbiddenException;
import com.findmycrew.exception.ResourceNotFoundException;
import com.findmycrew.model.LocationQuality;
import com.findmycrew.model.MemberLocationStatus;
import com.findmycrew.model.MembershipStatus;
import com.findmycrew.model.Room;
import com.findmycrew.model.RoomMember;
import com.findmycrew.model.SyncedLocationFix;
import com.findmycrew.model.User;
import com.findmycrew.model.UserLatestLocation;
import com.findmycrew.repository.RoomDestinationRepository;
import com.findmycrew.repository.RoomMemberRepository;
import com.findmycrew.repository.RoomRepository;
import com.findmycrew.repository.SyncedLocationFixRepository;
import com.findmycrew.repository.UserLatestLocationRepository;
import com.findmycrew.repository.UserRepository;
import com.findmycrew.websocket.RoomLocationEventPublisher;
import com.findmycrew.websocket.WebSocketSessionRegistry;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class LocationService {

    private static final Logger log = LoggerFactory.getLogger(LocationService.class);

    private final UserLatestLocationRepository latestLocationRepository;
    private final SyncedLocationFixRepository syncedLocationFixRepository;
    private final RoomMemberRepository roomMemberRepository;
    private final RoomRepository roomRepository;
    private final UserRepository userRepository;
    private final RoomService roomService;
    private final LocationProperties locationProperties;
    private final WebSocketSessionRegistry sessionRegistry;
    private final RoomLocationEventPublisher eventPublisher;
    private final NotificationService notificationService;
    private final RoomActivityService roomActivityService;
    private RoomDestinationRepository roomDestinationRepository;

    @Autowired(required = false)
    public void setRoomDestinationRepository(RoomDestinationRepository roomDestinationRepository) {
        this.roomDestinationRepository = roomDestinationRepository;
    }

    public LocationService(
        UserLatestLocationRepository latestLocationRepository,
        SyncedLocationFixRepository syncedLocationFixRepository,
        RoomMemberRepository roomMemberRepository,
        RoomRepository roomRepository,
        UserRepository userRepository,
        RoomService roomService,
        LocationProperties locationProperties,
        WebSocketSessionRegistry sessionRegistry,
        RoomLocationEventPublisher eventPublisher,
        NotificationService notificationService,
        RoomActivityService roomActivityService
    ) {
        this.latestLocationRepository = latestLocationRepository;
        this.syncedLocationFixRepository = syncedLocationFixRepository;
        this.roomMemberRepository = roomMemberRepository;
        this.roomRepository = roomRepository;
        this.userRepository = userRepository;
        this.roomService = roomService;
        this.locationProperties = locationProperties;
        this.sessionRegistry = sessionRegistry;
        this.eventPublisher = eventPublisher;
        this.notificationService = notificationService;
        this.roomActivityService = roomActivityService;
    }

    @Transactional
    public SharingStatusDto startSharing(UUID userId, LocationShareStartRequest request) {
        User user = userRepository.findById(userId)
            .orElseThrow(() -> new ResourceNotFoundException("USER_NOT_FOUND", "User account not found."));

        List<RoomMember> activeMemberships = getActiveMemberships(userId);
        if (activeMemberships.isEmpty()) {
            throw new BadRequestException(
                "NO_ACTIVE_ROOMS",
                "Join or create at least one crew room before enabling live location sharing."
            );
        }

        Instant now = Instant.now();
        UserLatestLocation latest = latestLocationRepository.findByUserIdWithUser(userId)
            .orElseGet(() -> {
                UserLatestLocation created = new UserLatestLocation();
                created.setUser(user);
                created.setSharingEnabled(false);
                created.setServerReceivedAt(now);
                return created;
            });

        boolean hasInitialCoordinates = request != null
            && request.latitude() != null
            && request.longitude() != null;

        if (hasInitialCoordinates) {
            LocationUpdateRequest updateReq = new LocationUpdateRequest(
                request.latitude(),
                request.longitude(),
                request.accuracy(),
                request.altitude(),
                request.speed(),
                request.heading(),
                request.deviceTimestamp() != null ? request.deviceTimestamp() : now.toEpochMilli(),
                request.updateSequence(),
                request.batteryLevel(),
                request.placeLabel()
            );
            validateIncomingCoordinates(updateReq, now);
            ensureMonotonicSequenceAndTimestamp(latest, updateReq, now);
            latest.setSharingEnabled(true);
            latest.setBuffered(false);
            applyCoordinates(latest, updateReq, now);
        } else {
            latest.setSharingEnabled(true);
            latest.setBuffered(false);
            if (request != null && request.batteryLevel() != null) {
                latest.setBatteryLevel(clampBattery(request.batteryLevel()));
            }
            if (request != null && request.placeLabel() != null && !request.placeLabel().isBlank()) {
                latest.setPlaceLabel(sanitizePlaceLabel(request.placeLabel()));
            }
            latest.setServerReceivedAt(now);
            latest.setUpdateSequence(latest.getUpdateSequence() + 1L);
        }

        sessionRegistry.markUserActiveViaUpdate(userId);
        UserLatestLocation saved = latestLocationRepository.save(latest);

        String eventType = saved.getLatitude() != null && saved.getLongitude() != null
            ? "LOCATION_UPDATED"
            : "SHARING_STARTED";
        List<RoomMember> sharingMemberships = filterSharingMemberships(activeMemberships);
        broadcastUserStateToRooms(sharingMemberships, saved, eventType, now);
        notifyRoomsEvent(user, sharingMemberships, true, false);
        for (RoomMember rm : sharingMemberships) {
            roomActivityService.recordEvent(
                rm.getRoom(),
                user,
                "SHARING_STARTED",
                user.getFullName() + " started sharing live location",
                saved.getPlaceLabel() != null ? saved.getPlaceLabel() : rm.getRoom().getRoomName(),
                saved.getPlaceLabel(),
                saved.getAccuracy()
            );
        }

        log.info(
            "Location sharing enabled for userId={} across {} active room(s)",
            userId,
            activeMemberships.size()
        );
        return toSharingStatusDto(saved, user, activeMemberships, now);
    }

    @Transactional
    public SharingStatusDto stopSharing(UUID userId) {
        User user = userRepository.findById(userId)
            .orElseThrow(() -> new ResourceNotFoundException("USER_NOT_FOUND", "User account not found."));

        Instant now = Instant.now();
        List<RoomMember> activeMemberships = getActiveMemberships(userId);

        Optional<UserLatestLocation> existingOpt = latestLocationRepository.findByUserIdWithUser(userId);
        UserLatestLocation saved;
        if (existingOpt.isPresent()) {
            UserLatestLocation existing = existingOpt.get();
            existing.clearCoordinates(now);
            saved = latestLocationRepository.save(existing);
        } else {
            UserLatestLocation blank = new UserLatestLocation();
            blank.setUser(user);
            blank.clearCoordinates(now);
            saved = latestLocationRepository.save(blank);
        }

        if (!activeMemberships.isEmpty()) {
            List<RoomMember> sharingMemberships = filterSharingMemberships(activeMemberships);
            broadcastUserStateToRooms(sharingMemberships, saved, "SHARING_STOPPED", now);
            notifyRoomsEvent(user, sharingMemberships, false, false);
            for (RoomMember rm : sharingMemberships) {
                roomActivityService.recordEvent(
                    rm.getRoom(),
                    user,
                    "SHARING_STOPPED",
                    user.getFullName() + " paused location sharing",
                    rm.getRoom().getRoomName(),
                    null,
                    null
                );
            }
        }
        sessionRegistry.clearBackgroundHeartbeat(userId);
        syncedLocationFixRepository.deleteAllByUserId(userId);

        log.info("Location sharing disabled and coordinates cleared for userId={}", userId);
        return toSharingStatusDto(saved, user, activeMemberships, now);
    }

    @Transactional
    public MemberLocationDto updateLocation(
        UUID userId,
        LocationUpdateRequest request,
        UUID scopedRoomId
    ) {
        if (request == null) {
            throw new BadRequestException("INVALID_LOCATION", "Location payload is required.");
        }

        if (scopedRoomId != null) {
            roomService.requireActiveRoom(scopedRoomId);
            roomService.requireActiveMembership(scopedRoomId, userId);
        }

        Instant now = Instant.now();
        validateIncomingCoordinates(request, now);

        List<RoomMember> activeMemberships = getActiveMemberships(userId);
        if (activeMemberships.isEmpty()) {
            throw new BadRequestException(
                "NO_ACTIVE_ROOMS",
                "Join or create an active room before broadcasting location updates."
            );
        }

        UserLatestLocation latest = latestLocationRepository.findByUserIdWithUser(userId)
            .orElseThrow(() -> new ForbiddenException(
                "SHARING_NOT_ENABLED",
                "Location sharing is currently OFF. Explicitly start sharing before sending GPS updates."
            ));

        if (!latest.isSharingEnabled()) {
            throw new ForbiddenException(
                "SHARING_NOT_ENABLED",
                "Location sharing is currently OFF. Explicitly start sharing before sending GPS updates."
            );
        }

        String previousPlace = latest.getPlaceLabel();
        ensureMonotonicSequenceAndTimestamp(latest, request, now);
        latest.setBuffered(false);
        applyCoordinates(latest, request, now);

        sessionRegistry.markUserActiveViaUpdate(userId);
        UserLatestLocation saved = latestLocationRepository.save(latest);

        List<RoomMember> sharingMemberships = filterSharingMemberships(activeMemberships);
        broadcastUserStateToRooms(sharingMemberships, saved, "LOCATION_UPDATED", now);

        String nextPlace = saved.getPlaceLabel();
        if (nextPlace != null && !nextPlace.equals(previousPlace)) {
            for (RoomMember rm : sharingMemberships) {
                roomActivityService.recordEvent(
                    rm.getRoom(),
                    saved.getUser(),
                    "LOCATION_ARRIVAL",
                    saved.getUser().getFullName() + " arrived at " + nextPlace,
                    rm.getRoom().getRoomName(),
                    nextPlace,
                    saved.getAccuracy()
                );
            }
        }

        boolean lowAccuracy = saved.getAccuracy() != null && saved.getAccuracy() > 35.0;
        boolean lowBattery = saved.getBatteryLevel() != null && saved.getBatteryLevel() <= 15;
        if ((lowAccuracy || lowBattery) && !sharingMemberships.isEmpty()) {
            String alertDetail = lowBattery
                ? saved.getUser().getFullName() + "'s battery dropped to " + saved.getBatteryLevel() + "%."
                : saved.getUser().getFullName() + "'s GPS accuracy dropped to ±"
                    + Math.round(saved.getAccuracy()) + " m"
                    + (nextPlace != null ? " near " + nextPlace + "." : ".");
            for (RoomMember rm : sharingMemberships) {
                List<RoomMember> peers = roomMemberRepository.findAllByRoomIdAndStatusWithUser(
                    rm.getRoom().getId(),
                    MembershipStatus.ACTIVE
                );
                notificationService.notifyLowSignalAlert(saved.getUser(), rm.getRoom(), peers, alertDetail);
            }
        }

        String markerColor = activeMemberships.get(0).getMarkerColor();
        if (scopedRoomId != null) {
            markerColor = activeMemberships.stream()
                .filter(rm -> rm.getRoom().getId().equals(scopedRoomId))
                .map(RoomMember::getMarkerColor)
                .findFirst()
                .orElse(markerColor);
        }

        return toMemberLocationDto(saved.getUser(), markerColor, saved, now);
    }

    @Transactional
    public LocationBatchSyncResponseDto syncOfflineBatch(
        UUID userId,
        LocationBatchSyncRequest request
    ) {
        if (request == null || request.points() == null || request.points().isEmpty()) {
            throw new BadRequestException("INVALID_BATCH", "At least one buffered location fix is required.");
        }

        List<RoomMember> activeMemberships = getActiveMemberships(userId);
        if (activeMemberships.isEmpty()) {
            throw new BadRequestException(
                "NO_ACTIVE_ROOMS",
                "Join or create an active room before syncing buffered location updates."
            );
        }

        UserLatestLocation latest = latestLocationRepository.findByUserIdWithUser(userId)
            .orElseThrow(() -> new ForbiddenException(
                "SHARING_NOT_ENABLED",
                "Location sharing is currently OFF. Explicitly start sharing before syncing GPS updates."
            ));
        if (!latest.isSharingEnabled()) {
            throw new ForbiddenException(
                "SHARING_NOT_ENABLED",
                "Location sharing is currently OFF. Explicitly start sharing before syncing GPS updates."
            );
        }

        Instant now = Instant.now();
        syncedLocationFixRepository.deleteOlderThan(now.minus(48L, ChronoUnit.HOURS));

        List<OfflineLocationPointRequest> sorted = request.points().stream()
            .sorted(Comparator
                .comparingLong((OfflineLocationPointRequest p) -> p.deviceTimestamp() != null ? p.deviceTimestamp() : 0L)
                .thenComparingLong(p -> p.updateSequence() != null ? p.updateSequence() : 0L))
            .toList();

        List<String> incomingIds = sorted.stream()
            .map(OfflineLocationPointRequest::clientFixId)
            .filter(id -> id != null && !id.isBlank())
            .distinct()
            .toList();
        Set<String> alreadySyncedIds = incomingIds.isEmpty()
            ? Set.of()
            : syncedLocationFixRepository.findExistingFixIds(userId, incomingIds);

        Set<String> seenInRequest = new HashSet<>();
        List<String> syncedFixIds = new ArrayList<>();
        List<String> rejectedFixIds = new ArrayList<>();
        List<SyncedLocationFix> newDedupRows = new ArrayList<>();

        int acceptedCount = 0;
        int duplicateCount = 0;
        int ignoredOlderCount = 0;
        int rejectedCount = 0;

        Instant maxPastCutoff = now.minus(locationProperties.getMaxOfflineBatchAgeHours(), ChronoUnit.HOURS);
        Instant maxFutureCutoff = now.plusSeconds(locationProperties.getMaxFutureSkewSeconds());

        OfflineLocationPointRequest newestValidPoint = null;
        Instant currentLatestTs = latest.getDeviceTimestamp();

        for (OfflineLocationPointRequest point : sorted) {
            String fixId = point.clientFixId() != null ? point.clientFixId().trim() : "";
            if (fixId.isEmpty()) {
                rejectedCount++;
                continue;
            }
            if (!seenInRequest.add(fixId) || alreadySyncedIds.contains(fixId)) {
                duplicateCount++;
                syncedFixIds.add(fixId);
                continue;
            }
            if (!isValidOfflinePoint(point, maxPastCutoff, maxFutureCutoff)) {
                rejectedCount++;
                rejectedFixIds.add(fixId);
                continue;
            }

            Instant pointTs = Instant.ofEpochMilli(point.deviceTimestamp());
            SyncedLocationFix dedupRow = new SyncedLocationFix();
            dedupRow.setUser(latest.getUser());
            dedupRow.setClientFixId(fixId);
            dedupRow.setDeviceTimestamp(pointTs);
            dedupRow.setSyncedAt(now);
            newDedupRows.add(dedupRow);

            // Never allow an older buffered GPS fix to overwrite a newer valid location
            if (currentLatestTs != null && pointTs.isBefore(currentLatestTs)) {
                ignoredOlderCount++;
                syncedFixIds.add(fixId);
                continue;
            }

            acceptedCount++;
            syncedFixIds.add(fixId);
            if (newestValidPoint == null || !pointTs.isBefore(Instant.ofEpochMilli(newestValidPoint.deviceTimestamp()))) {
                newestValidPoint = point;
                currentLatestTs = pointTs;
            }
        }

        if (!newDedupRows.isEmpty()) {
            syncedLocationFixRepository.saveAll(newDedupRows);
        }

        UserLatestLocation saved = latest;
        if (newestValidPoint != null) {
            boolean wasDisconnectedOrBuffered =
                sessionRegistry.wasDisconnectedAfterSession(userId) || latest.isBuffered();
            LocationUpdateRequest applyReq = new LocationUpdateRequest(
                newestValidPoint.latitude(),
                newestValidPoint.longitude(),
                newestValidPoint.accuracy(),
                newestValidPoint.altitude(),
                newestValidPoint.speed(),
                newestValidPoint.heading(),
                newestValidPoint.deviceTimestamp(),
                newestValidPoint.updateSequence(),
                newestValidPoint.batteryLevel(),
                newestValidPoint.placeLabel()
            );
            latest.setBuffered(true);
            applyCoordinates(latest, applyReq, now);
            sessionRegistry.markUserActiveViaUpdate(userId);
            saved = latestLocationRepository.save(latest);
            List<RoomMember> sharingMemberships = filterSharingMemberships(activeMemberships);
            broadcastUserStateToRooms(sharingMemberships, saved, "LOCATION_UPDATED", now);
            if (wasDisconnectedOrBuffered) {
                notifyRoomsEvent(saved.getUser(), sharingMemberships, true, true);
            }
        }

        String primaryColor = activeMemberships.get(0).getMarkerColor();
        MemberLocationDto latestDto = toMemberLocationDto(saved.getUser(), primaryColor, saved, now);
        log.info(
            "Offline batch sync userId={} received={} accepted={} duplicates={} ignoredOlder={} rejected={}",
            userId,
            sorted.size(),
            acceptedCount,
            duplicateCount,
            ignoredOlderCount,
            rejectedCount
        );

        return new LocationBatchSyncResponseDto(
            sorted.size(),
            acceptedCount,
            duplicateCount,
            ignoredOlderCount,
            rejectedCount,
            syncedFixIds,
            rejectedFixIds,
            latestDto
        );
    }

    private boolean isValidOfflinePoint(
        OfflineLocationPointRequest p,
        Instant maxPastCutoff,
        Instant maxFutureCutoff
    ) {
        if (p.latitude() == null || !Double.isFinite(p.latitude()) || p.latitude() < -90.0 || p.latitude() > 90.0) {
            return false;
        }
        if (p.longitude() == null || !Double.isFinite(p.longitude()) || p.longitude() < -180.0 || p.longitude() > 180.0) {
            return false;
        }
        if (p.accuracy() != null && (!Double.isFinite(p.accuracy()) || p.accuracy() < 0.0)) {
            return false;
        }
        if (p.altitude() != null && !Double.isFinite(p.altitude())) {
            return false;
        }
        if (p.speed() != null && (!Double.isFinite(p.speed()) || p.speed() < 0.0)) {
            return false;
        }
        if (p.heading() != null && !Double.isFinite(p.heading())) {
            return false;
        }
        if (p.deviceTimestamp() == null || p.deviceTimestamp() <= 0L) {
            return false;
        }
        Instant ts = Instant.ofEpochMilli(p.deviceTimestamp());
        return !ts.isBefore(maxPastCutoff) && !ts.isAfter(maxFutureCutoff);
    }

    @Transactional(readOnly = true)
    public SharingStatusDto getSharingStatus(UUID userId) {
        User user = userRepository.findById(userId)
            .orElseThrow(() -> new ResourceNotFoundException("USER_NOT_FOUND", "User account not found."));
        List<RoomMember> activeMemberships = getActiveMemberships(userId);
        UserLatestLocation latest = latestLocationRepository.findByUserIdWithUser(userId).orElse(null);
        return toSharingStatusDto(latest, user, activeMemberships, Instant.now());
    }

    @Transactional(readOnly = true)
    public RoomLocationSnapshotDto getRoomLocationsSnapshot(UUID roomId, UUID requesterId) {
        Room room = roomService.requireActiveRoom(roomId);
        roomService.requireActiveMembership(roomId, requesterId);

        List<RoomMember> members = roomMemberRepository.findAllByRoomIdAndStatusWithUser(
            roomId,
            MembershipStatus.ACTIVE
        );
        Set<UUID> userIds = members.stream()
            .map(m -> m.getUser().getId())
            .collect(Collectors.toSet());

        Map<UUID, UserLatestLocation> locationMap = userIds.isEmpty()
            ? Map.of()
            : latestLocationRepository.findAllByUserIdsWithUser(userIds)
                .stream()
                .collect(Collectors.toMap(loc -> loc.getUser().getId(), loc -> loc));

        Instant now = Instant.now();
        List<MemberLocationDto> memberLocations = members.stream()
            .map(member -> toMemberLocationDto(
                member.getUser(),
                member.getMarkerColor(),
                member.isLocationShared() ? locationMap.get(member.getUser().getId()) : null,
                now
            ))
            .toList();

        int sharingCount = (int) memberLocations.stream()
            .filter(MemberLocationDto::sharingEnabled)
            .count();
        int liveCount = (int) memberLocations.stream()
            .filter(dto -> dto.status() == MemberLocationStatus.LIVE)
            .count();

        RoomDestinationDto activeDestination = roomDestinationRepository != null
            ? roomDestinationRepository.findByRoomId(roomId).map(RoomDestinationDto::from).orElse(null)
            : null;

        return new RoomLocationSnapshotDto(
            room.getId().toString(),
            room.getRoomName(),
            memberLocations.size(),
            sharingCount,
            liveCount,
            now,
            memberLocations,
            activeDestination
        );
    }

    @Transactional(readOnly = true)
    public void handleUserWebSocketConnected(UUID userId) {
        Optional<UserLatestLocation> latestOpt = latestLocationRepository.findByUserIdWithUser(userId);
        if (latestOpt.isEmpty() || !latestOpt.get().isSharingEnabled()) {
            return;
        }
        List<RoomMember> activeMemberships = filterSharingMemberships(getActiveMemberships(userId));
        if (activeMemberships.isEmpty()) {
            return;
        }
        UserLatestLocation latest = latestOpt.get();
        Instant now = Instant.now();
        String eventType = latest.getLatitude() != null && latest.getLongitude() != null
            ? "LOCATION_UPDATED"
            : "SHARING_STARTED";
        broadcastUserStateToRooms(activeMemberships, latest, eventType, now);
    }

    public void recordBackgroundServiceHeartbeat(UUID userId) {
        sessionRegistry.recordBackgroundHeartbeat(userId);
    }

    @Transactional(readOnly = true)
    public void handleUserWebSocketDisconnected(UUID userId) {
        Optional<UserLatestLocation> latestOpt = latestLocationRepository.findByUserIdWithUser(userId);
        if (latestOpt.isEmpty() || !latestOpt.get().isSharingEnabled()) {
            return;
        }
        UserLatestLocation latest = latestOpt.get();
        Instant now = Instant.now();
        // If native background ForegroundService recently uploaded a fresh coordinate within
        // the stale threshold, do NOT flash premature OFFLINE simply because the UI WS socket closed
        // (for instance when swiped from Recent Apps or during temporary Wi-Fi -> LTE handoff).
        if (sessionRegistry.hasRecentBackgroundHeartbeat(
            userId,
            now,
            locationProperties.getStaleThresholdSeconds()
        )) {
            return;
        }
        List<RoomMember> activeMemberships = getActiveMemberships(userId);
        if (activeMemberships.isEmpty()) {
            return;
        }
        broadcastUserStateToRooms(activeMemberships, latest, "MEMBER_OFFLINE", now);
    }

    @Transactional
    public void handleMemberRemovedFromRoom(UUID roomId, UUID userId, String eventType) {
        sessionRegistry.revokeUserFromRoom(userId, roomId);

        Optional<Room> roomOpt = roomRepository.findByIdWithCreator(roomId).filter(Room::isActive);
        if (roomOpt.isPresent()) {
            User user = userRepository.findById(userId).orElse(null);
            MemberLocationDto offlineDto = user != null
                ? new MemberLocationDto(
                    user.getId().toString(),
                    user.getFullName(),
                    user.getUsername(),
                    user.getAvatarColor(),
                    UserDto.from(user).avatarInitials(),
                    user.getProfileImage(),
                    "#789579",
                    false,
                    MemberLocationStatus.SHARING_DISABLED,
                    false,
                    null,
                    null,
                    null,
                    LocationQuality.UNAVAILABLE,
                    null,
                    null,
                    null,
                    null,
                    Instant.now(),
                    0L,
                    false
                )
                : null;
            eventPublisher.publishRoomEvent(roomId, eventType, userId, offlineDto);
        }

        // Privacy rule: if user no longer belongs to any active room, automatically disable sharing.
        if (getActiveMemberships(userId).isEmpty()) {
            latestLocationRepository.findByUserIdWithUser(userId).ifPresent(latest -> {
                if (latest.isSharingEnabled()) {
                    latest.clearCoordinates(Instant.now());
                    latestLocationRepository.save(latest);
                    log.info("Auto-stopped location sharing for userId={} after leaving final room", userId);
                }
            });
        }
    }

    @Transactional(readOnly = true)
    public void handleRoomDeleted(UUID roomId) {
        eventPublisher.publishRoomEvent(roomId, "ROOM_DELETED", null, null);
        sessionRegistry.revokeAllSubscribersFromRoom(roomId);
    }

    @Transactional
    public void broadcastUserJoinedRoom(UUID userId, UUID roomId) {
        Optional<RoomMember> membershipOpt = roomMemberRepository
            .findByRoomIdAndUserIdAndMembershipStatus(roomId, userId, MembershipStatus.ACTIVE);
        if (membershipOpt.isEmpty()) {
            return;
        }
        RoomMember membership = membershipOpt.get();
        List<RoomMember> allMembers = roomMemberRepository.findAllByRoomIdAndStatusWithUser(
            roomId,
            MembershipStatus.ACTIVE
        );
        notificationService.notifyMemberJoinedRoom(
            membership.getRoom(),
            membership.getUser(),
            allMembers
        );

        UserLatestLocation latest = membership.isLocationShared()
            ? latestLocationRepository.findByUserIdWithUser(userId).orElse(null)
            : null;
        Instant now = Instant.now();
        MemberLocationDto dto = toMemberLocationDto(
            membership.getUser(),
            membership.getMarkerColor(),
            latest,
            now
        );
        String eventType = (latest != null && latest.isSharingEnabled() && latest.getLatitude() != null)
            ? "LOCATION_UPDATED"
            : "MEMBER_JOINED_ROOM";
        eventPublisher.publishRoomEvent(roomId, eventType, userId, dto);
    }

    @Transactional(readOnly = true)
    public void handleMemberSharingToggledForRoom(UUID roomId, UUID userId, boolean shared) {
        Optional<RoomMember> membershipOpt = roomMemberRepository
            .findByRoomIdAndUserIdAndMembershipStatus(roomId, userId, MembershipStatus.ACTIVE);
        if (membershipOpt.isEmpty()) {
            return;
        }
        RoomMember membership = membershipOpt.get();
        UserLatestLocation latest = shared
            ? latestLocationRepository.findByUserIdWithUser(userId).orElse(null)
            : null;
        Instant now = Instant.now();
        MemberLocationDto dto = toMemberLocationDto(
            membership.getUser(),
            membership.getMarkerColor(),
            latest,
            now
        );
        String eventType = (shared && latest != null && latest.isSharingEnabled())
            ? "LOCATION_UPDATED"
            : "SHARING_STOPPED";
        eventPublisher.publishRoomEvent(roomId, eventType, userId, dto);
    }

    @Transactional(readOnly = true)
    public void broadcastProfileUpdated(UUID userId) {
        if (userId == null) {
            return;
        }
        Optional<UserLatestLocation> latestOpt = latestLocationRepository.findByUserIdWithUser(userId);
        List<RoomMember> activeMemberships = getActiveMemberships(userId);
        if (activeMemberships.isEmpty()) {
            return;
        }
        Instant now = Instant.now();
        UserLatestLocation latest = latestOpt.orElse(null);
        for (RoomMember membership : activeMemberships) {
            Room room = membership.getRoom();
            if (room == null || !room.isActive()) {
                continue;
            }
            boolean shareActive = latest != null && latest.isSharingEnabled() && membership.isLocationShared();
            MemberLocationDto dto = toMemberLocationDto(
                membership.getUser(),
                membership.getMarkerColor(),
                shareActive ? latest : null,
                now
            );
            String eventType = (shareActive && latest.getLatitude() != null)
                ? "LOCATION_UPDATED"
                : "MEMBER_JOINED_ROOM";
            eventPublisher.publishRoomEvent(room.getId(), eventType, userId, dto);
        }
    }

    @Transactional(readOnly = true)
    public List<RoomDto> enrichRoomsWithActiveCounts(List<RoomDto> rooms) {
        if (rooms == null || rooms.isEmpty()) {
            return List.of();
        }
        List<UUID> roomIds = rooms.stream().map(r -> UUID.fromString(r.id())).toList();
        List<RoomMember> allMembers = roomMemberRepository.findAllByRoomIdsAndStatusWithUser(
            roomIds,
            MembershipStatus.ACTIVE
        );
        Map<UUID, Set<UUID>> sharingUserIdsByRoom = new LinkedHashMap<>();
        Set<UUID> allUserIds = new java.util.HashSet<>();
        for (RoomMember rm : allMembers) {
            if (rm.isLocationShared()) {
                sharingUserIdsByRoom
                    .computeIfAbsent(rm.getRoom().getId(), unused -> new java.util.HashSet<>())
                    .add(rm.getUser().getId());
                allUserIds.add(rm.getUser().getId());
            }
        }
        Map<UUID, UserLatestLocation> latestByUser = allUserIds.isEmpty()
            ? Map.of()
            : latestLocationRepository.findAllByUserIdsWithUser(allUserIds)
                .stream()
                .collect(Collectors.toMap(l -> l.getUser().getId(), l -> l));

        Instant now = Instant.now();
        return rooms.stream().map(room -> {
            Set<UUID> roomUsers = sharingUserIdsByRoom.getOrDefault(UUID.fromString(room.id()), Set.of());
            int activeCount = 0;
            for (UUID uid : roomUsers) {
                UserLatestLocation loc = latestByUser.get(uid);
                if (loc != null && loc.isSharingEnabled()) {
                    MemberLocationStatus st = computeMemberStatus(loc, uid, now);
                    if (st == MemberLocationStatus.LIVE
                        || st == MemberLocationStatus.BUFFERED
                        || st == MemberLocationStatus.STALE) {
                        activeCount++;
                    }
                }
            }
            return new RoomDto(
                room.id(),
                room.name(),
                room.description(),
                room.inviteCode(),
                room.iconName(),
                room.accentColor(),
                room.createdByUserId(),
                room.createdByName(),
                room.currentUserRole(),
                room.isActive(),
                room.memberCount(),
                activeCount,
                room.createdAt(),
                room.updatedAt(),
                room.currentUserLocationShared(),
                room.requireApproval(),
                room.latestActivitySummary(),
                room.latestActivityAt()
            );
        }).toList();
    }

    @Transactional(readOnly = true)
    public RoomDto enrichRoomDtoWithActiveCount(RoomDto room) {
        UUID roomId = UUID.fromString(room.id());
        List<RoomMember> members = roomMemberRepository.findAllByRoomIdAndStatusWithUser(
            roomId,
            MembershipStatus.ACTIVE
        );
        Set<UUID> memberUserIds = members.stream()
            .filter(RoomMember::isLocationShared)
            .map(m -> m.getUser().getId())
            .collect(Collectors.toSet());
        if (memberUserIds.isEmpty()) {
            return room;
        }
        Instant now = Instant.now();
        int activeCount = (int) latestLocationRepository.findAllByUserIdsWithUser(memberUserIds)
            .stream()
            .filter(UserLatestLocation::isSharingEnabled)
            .filter(loc -> {
                MemberLocationStatus st = computeMemberStatus(loc, loc.getUser().getId(), now);
                return st == MemberLocationStatus.LIVE
                    || st == MemberLocationStatus.BUFFERED
                    || st == MemberLocationStatus.STALE;
            })
            .count();

        return new RoomDto(
            room.id(),
            room.name(),
            room.description(),
            room.inviteCode(),
            room.iconName(),
            room.accentColor(),
            room.createdByUserId(),
            room.createdByName(),
            room.currentUserRole(),
            room.isActive(),
            room.memberCount(),
            activeCount,
            room.createdAt(),
            room.updatedAt(),
            room.currentUserLocationShared(),
            room.requireApproval(),
            room.latestActivitySummary(),
            room.latestActivityAt()
        );
    }

    private List<RoomMember> filterSharingMemberships(List<RoomMember> memberships) {
        return memberships.stream()
            .filter(RoomMember::isLocationShared)
            .toList();
    }

    private void notifyRoomsEvent(
        User actor,
        List<RoomMember> memberships,
        boolean sharingStarted,
        boolean recoveredAfterOfflineSync
    ) {
        if (actor == null || memberships == null || memberships.isEmpty()) {
            return;
        }
        for (RoomMember membership : memberships) {
            Room room = membership.getRoom();
            List<RoomMember> peers = roomMemberRepository.findAllByRoomIdAndStatusWithUser(
                room.getId(),
                MembershipStatus.ACTIVE
            );
            if (recoveredAfterOfflineSync) {
                notificationService.notifyLocationRecoveredAfterSync(actor, room, peers);
            } else if (sharingStarted) {
                notificationService.notifySharingStarted(actor, room, peers);
            } else {
                notificationService.notifySharingStopped(actor, room, peers);
            }
        }
    }

    private List<RoomMember> getActiveMemberships(UUID userId) {
        // Deduplicate by room ID cleanly using insertion-ordered map
        Map<UUID, RoomMember> byRoomId = new LinkedHashMap<>();
        for (RoomMember rm : roomMemberRepository.findAllByUserIdAndStatusWithRoom(
            userId,
            MembershipStatus.ACTIVE
        )) {
            if (rm.getRoom() != null && rm.getRoom().isActive()) {
                byRoomId.putIfAbsent(rm.getRoom().getId(), rm);
            }
        }
        return List.copyOf(byRoomId.values());
    }

    private void broadcastUserStateToRooms(
        List<RoomMember> activeMemberships,
        UserLatestLocation latest,
        String eventType,
        Instant now
    ) {
        User user = latest.getUser();
        for (RoomMember membership : activeMemberships) {
            MemberLocationDto dto = toMemberLocationDto(
                user,
                membership.getMarkerColor(),
                latest,
                now
            );
            eventPublisher.publishRoomEvent(
                membership.getRoom().getId(),
                eventType,
                user.getId(),
                dto
            );
        }
    }

    private void validateIncomingCoordinates(LocationUpdateRequest request, Instant now) {
        if (request.latitude() == null
            || !Double.isFinite(request.latitude())
            || request.latitude() < -90.0
            || request.latitude() > 90.0) {
            throw new BadRequestException("INVALID_LATITUDE", "Latitude must be between -90 and 90.");
        }
        if (request.longitude() == null
            || !Double.isFinite(request.longitude())
            || request.longitude() < -180.0
            || request.longitude() > 180.0) {
            throw new BadRequestException("INVALID_LONGITUDE", "Longitude must be between -180 and 180.");
        }
        if (request.accuracy() != null
            && (!Double.isFinite(request.accuracy()) || request.accuracy() < 0.0)) {
            throw new BadRequestException("INVALID_ACCURACY", "GPS accuracy must be a non-negative number.");
        }
        if (request.altitude() != null && !Double.isFinite(request.altitude())) {
            throw new BadRequestException("INVALID_ALTITUDE", "Altitude must be a finite number.");
        }
        if (request.speed() != null
            && (!Double.isFinite(request.speed()) || request.speed() < 0.0)) {
            throw new BadRequestException("INVALID_SPEED", "Speed must be a non-negative number.");
        }
        if (request.heading() != null && !Double.isFinite(request.heading())) {
            throw new BadRequestException("INVALID_HEADING", "Heading must be a finite number.");
        }

        if (request.deviceTimestamp() == null || request.deviceTimestamp() <= 0L) {
            throw new BadRequestException("INVALID_LOCATION_TIMESTAMP", "Valid device GPS timestamp is required.");
        }

        Instant deviceTs = Instant.ofEpochMilli(request.deviceTimestamp());
        Instant oldestAllowed = now.minus(
            locationProperties.getMaxPastDeviceTimestampMinutes(),
            ChronoUnit.MINUTES
        );
        if (deviceTs.isBefore(oldestAllowed)) {
            throw new BadRequestException(
                "STALE_LOCATION_TIMESTAMP",
                "GPS timestamp is too old to be accepted as a live location."
            );
        }

        Instant latestAllowed = now.plusSeconds(locationProperties.getMaxFutureSkewSeconds());
        if (deviceTs.isAfter(latestAllowed)) {
            throw new BadRequestException(
                "INVALID_LOCATION_TIMESTAMP",
                "Device GPS timestamp is too far ahead of server time."
            );
        }
    }

    private void ensureMonotonicSequenceAndTimestamp(
        UserLatestLocation latest,
        LocationUpdateRequest request,
        Instant now
    ) {
        if (latest.getDeviceTimestamp() == null) {
            return;
        }
        Instant incomingDeviceTs = Instant.ofEpochMilli(request.deviceTimestamp());
        if (incomingDeviceTs.isBefore(latest.getDeviceTimestamp())) {
            throw new BadRequestException(
                "OUT_OF_ORDER_LOCATION",
                "Incoming location update has an older timestamp than the latest location."
            );
        }
        if (incomingDeviceTs.equals(latest.getDeviceTimestamp())
            && request.updateSequence() != null
            && request.updateSequence() <= latest.getUpdateSequence()) {
            throw new BadRequestException(
                "STALE_SEQUENCE",
                "Duplicate or out-of-order location sequence rejected."
            );
        }
    }

    private void applyCoordinates(
        UserLatestLocation latest,
        LocationUpdateRequest request,
        Instant now
    ) {
        latest.setLatitude(request.latitude());
        latest.setLongitude(request.longitude());
        latest.setAccuracy(request.accuracy());
        latest.setAltitude(request.altitude());
        latest.setSpeed(request.speed());

        Double heading = request.heading();
        if (heading != null && (heading < 0.0 || heading > 360.0)) {
            heading = null;
        }
        latest.setHeading(heading);

        if (request.batteryLevel() != null) {
            latest.setBatteryLevel(clampBattery(request.batteryLevel()));
        }
        if (request.placeLabel() != null) {
            String cleaned = sanitizePlaceLabel(request.placeLabel());
            if (cleaned != null) {
                latest.setPlaceLabel(cleaned);
            }
        }

        latest.setDeviceTimestamp(Instant.ofEpochMilli(request.deviceTimestamp()));
        latest.setServerReceivedAt(now);

        long nextSequence = latest.getUpdateSequence() + 1L;
        if (request.updateSequence() != null && request.updateSequence() >= nextSequence) {
            nextSequence = request.updateSequence();
        }
        latest.setUpdateSequence(nextSequence);
    }

    private Integer clampBattery(Integer raw) {
        if (raw == null) {
            return null;
        }
        return Math.max(0, Math.min(100, raw));
    }

    private String sanitizePlaceLabel(String raw) {
        if (raw == null) {
            return null;
        }
        String clean = raw.replaceAll("[\\x00-\\x1F\\x7F]", " ").trim();
        if (clean.isEmpty()) {
            return null;
        }
        return clean.length() > 160 ? clean.substring(0, 160) : clean;
    }

    private SharingStatusDto toSharingStatusDto(
        UserLatestLocation latest,
        User user,
        List<RoomMember> activeMemberships,
        Instant now
    ) {
        boolean sharingEnabled = latest != null && latest.isSharingEnabled();
        List<String> roomIds = activeMemberships.stream()
            .map(rm -> rm.getRoom().getId().toString())
            .toList();
        String markerColor = activeMemberships.isEmpty()
            ? user.getAvatarColor()
            : activeMemberships.get(0).getMarkerColor();

        MemberLocationDto memberLocation = toMemberLocationDto(user, markerColor, latest, now);
        MemberLocationStatus status = memberLocation.status();
        Instant lastUpdated = latest != null ? latest.getServerReceivedAt() : null;

        MemberLocationDto visibleLatest = sharingEnabled && memberLocation.latitude() != null
            ? memberLocation
            : null;

        return new SharingStatusDto(
            sharingEnabled,
            roomIds.size(),
            roomIds,
            status,
            lastUpdated,
            visibleLatest
        );
    }

    public MemberLocationDto toMemberLocationDto(
        User user,
        String markerColor,
        UserLatestLocation latest,
        Instant now
    ) {
        UserDto userDto = UserDto.from(user);
        MemberLocationStatus status = computeMemberStatus(latest, user.getId(), now);

        if (latest == null || !latest.isSharingEnabled()) {
            return new MemberLocationDto(
                user.getId().toString(),
                userDto.fullName(),
                userDto.username(),
                userDto.avatarColor(),
                userDto.avatarInitials(),
                userDto.profileImageUrl(),
                markerColor,
                false,
                MemberLocationStatus.SHARING_DISABLED,
                false,
                null,
                null,
                null,
                LocationQuality.UNAVAILABLE,
                null,
                null,
                null,
                null,
                latest != null ? latest.getServerReceivedAt() : null,
                latest != null ? latest.getUpdateSequence() : 0L,
                false,
                latest != null ? latest.getBatteryLevel() : null,
                null
            );
        }

        boolean online = status == MemberLocationStatus.LIVE
            || status == MemberLocationStatus.BUFFERED
            || status == MemberLocationStatus.STALE
            || (status == MemberLocationStatus.LOCATION_UNAVAILABLE
                && sessionRegistry.isUserConnected(user.getId()));

        return new MemberLocationDto(
            user.getId().toString(),
            userDto.fullName(),
            userDto.username(),
            userDto.avatarColor(),
            userDto.avatarInitials(),
            userDto.profileImageUrl(),
            markerColor,
            true,
            status,
            online,
            latest.getLatitude(),
            latest.getLongitude(),
            latest.getAccuracy(),
            LocationQuality.classify(latest.getAccuracy()),
            latest.getAltitude(),
            latest.getSpeed(),
            latest.getHeading(),
            latest.getDeviceTimestamp(),
            latest.getServerReceivedAt(),
            latest.getUpdateSequence(),
            latest.isBuffered(),
            latest.getBatteryLevel(),
            latest.getPlaceLabel()
        );
    }

    public MemberLocationStatus computeMemberStatus(
        UserLatestLocation latest,
        UUID userId,
        Instant now
    ) {
        if (latest == null || !latest.isSharingEnabled()) {
            return MemberLocationStatus.SHARING_DISABLED;
        }
        boolean activeBackgroundService = sessionRegistry.hasRecentBackgroundHeartbeat(
            userId,
            now,
            locationProperties.getStaleThresholdSeconds()
        );
        boolean wsDisconnected = sessionRegistry.wasDisconnectedAfterSession(userId);

        if (latest.getLatitude() == null
            || latest.getLongitude() == null
            || latest.getDeviceTimestamp() == null) {
            if (wsDisconnected && !activeBackgroundService) {
                return MemberLocationStatus.OFFLINE;
            }
            return MemberLocationStatus.LOCATION_UNAVAILABLE;
        }

        long serverAgeSec = latest.getServerReceivedAt() != null
            ? Math.max(0L, Duration.between(latest.getServerReceivedAt(), now).getSeconds())
            : Long.MAX_VALUE;
        long deviceAgeSec = Math.max(0L, Duration.between(latest.getDeviceTimestamp(), now).getSeconds());

        if (serverAgeSec >= locationProperties.getOfflineThresholdSeconds()) {
            return MemberLocationStatus.OFFLINE;
        }
        if (wsDisconnected && !activeBackgroundService) {
            return MemberLocationStatus.OFFLINE;
        }
        if (latest.isBuffered()) {
            return MemberLocationStatus.BUFFERED;
        }
        if (serverAgeSec >= locationProperties.getStaleThresholdSeconds()
            || deviceAgeSec >= locationProperties.getStaleThresholdSeconds()) {
            return MemberLocationStatus.STALE;
        }
        return MemberLocationStatus.LIVE;
    }
}
