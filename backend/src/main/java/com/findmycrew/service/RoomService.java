package com.findmycrew.service;

import com.findmycrew.dto.CreateRoomRequest;
import com.findmycrew.dto.RoomDetailsDto;
import com.findmycrew.dto.RoomDto;
import com.findmycrew.dto.RoomInvitationDto;
import com.findmycrew.dto.RoomMemberDto;
import com.findmycrew.exception.BadRequestException;
import com.findmycrew.exception.ForbiddenException;
import com.findmycrew.exception.ResourceNotFoundException;
import com.findmycrew.model.InvitationStatus;
import com.findmycrew.model.MembershipStatus;
import com.findmycrew.model.Room;
import com.findmycrew.model.RoomActivityEvent;
import com.findmycrew.model.RoomInvitation;
import com.findmycrew.model.RoomMember;
import com.findmycrew.model.RoomRole;
import com.findmycrew.model.User;
import com.findmycrew.model.UserLatestLocation;
import com.findmycrew.repository.RoomActivityEventRepository;
import com.findmycrew.repository.RoomChatReadStateRepository;
import com.findmycrew.repository.RoomDestinationRepository;
import com.findmycrew.repository.RoomInvitationRepository;
import com.findmycrew.repository.RoomMemberRepository;
import com.findmycrew.repository.RoomMessageHiddenRepository;
import com.findmycrew.repository.RoomMessageReceiptRepository;
import com.findmycrew.repository.RoomMessageRepository;
import com.findmycrew.repository.RoomRepository;
import com.findmycrew.repository.UserLatestLocationRepository;
import com.findmycrew.repository.UserRepository;
import com.findmycrew.websocket.WebSocketSessionRegistry;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class RoomService {

    private static final Logger log = LoggerFactory.getLogger(RoomService.class);
    private static final Set<String> ALLOWED_ICONS = Set.of(
        "compass", "car-sport", "walk", "cafe",
        "musical-notes", "airplane", "bicycle", "bonfire"
    );
    public static final List<String> MARKER_PALETTE = List.of(
        "#789579", "#4F8460", "#C78A3B", "#C95D5D",
        "#7A6F9B", "#B87356", "#58828B", "#8E7C5D"
    );

    private final RoomRepository roomRepository;
    private final RoomMemberRepository roomMemberRepository;
    private final RoomInvitationRepository roomInvitationRepository;
    private final RoomMessageRepository roomMessageRepository;
    private final RoomMessageReceiptRepository roomMessageReceiptRepository;
    private final RoomMessageHiddenRepository roomMessageHiddenRepository;
    private final RoomChatReadStateRepository roomChatReadStateRepository;
    private final RoomActivityEventRepository roomActivityEventRepository;
    private final UserLatestLocationRepository latestLocationRepository;
    private final WebSocketSessionRegistry sessionRegistry;
    private final UserRepository userRepository;
    private final InviteCodeGenerator inviteCodeGenerator;
    private final NotificationService notificationService;
    private final RoomActivityService roomActivityService;
    private RoomDestinationRepository roomDestinationRepository;

    @Autowired(required = false)
    public void setRoomDestinationRepository(RoomDestinationRepository roomDestinationRepository) {
        this.roomDestinationRepository = roomDestinationRepository;
    }

    public RoomService(
        RoomRepository roomRepository,
        RoomMemberRepository roomMemberRepository,
        RoomInvitationRepository roomInvitationRepository,
        RoomMessageRepository roomMessageRepository,
        RoomMessageReceiptRepository roomMessageReceiptRepository,
        RoomMessageHiddenRepository roomMessageHiddenRepository,
        RoomChatReadStateRepository roomChatReadStateRepository,
        RoomActivityEventRepository roomActivityEventRepository,
        UserLatestLocationRepository latestLocationRepository,
        WebSocketSessionRegistry sessionRegistry,
        UserRepository userRepository,
        InviteCodeGenerator inviteCodeGenerator,
        NotificationService notificationService,
        RoomActivityService roomActivityService
    ) {
        this.roomRepository = roomRepository;
        this.roomMemberRepository = roomMemberRepository;
        this.roomInvitationRepository = roomInvitationRepository;
        this.roomMessageRepository = roomMessageRepository;
        this.roomMessageReceiptRepository = roomMessageReceiptRepository;
        this.roomMessageHiddenRepository = roomMessageHiddenRepository;
        this.roomChatReadStateRepository = roomChatReadStateRepository;
        this.roomActivityEventRepository = roomActivityEventRepository;
        this.latestLocationRepository = latestLocationRepository;
        this.sessionRegistry = sessionRegistry;
        this.userRepository = userRepository;
        this.inviteCodeGenerator = inviteCodeGenerator;
        this.notificationService = notificationService;
        this.roomActivityService = roomActivityService;
    }

    @Transactional
    public RoomDto createRoom(UUID creatorId, CreateRoomRequest request) {
        User creator = userRepository.findById(creatorId)
            .orElseThrow(() -> new ResourceNotFoundException("User account not found."));

        String cleanName = request.roomName().trim();
        if (cleanName.length() < 3) {
            throw new BadRequestException("VALIDATION_ERROR", "Room name must be at least 3 characters.");
        }

        String code = inviteCodeGenerator.generateUniqueCode();

        Room room = new Room();
        room.setRoomName(cleanName);
        room.setDescription(
            request.description() != null && !request.description().isBlank()
                ? request.description().trim()
                : "Private FindMyCrew group room."
        );
        room.setIconName(resolveIconName(request.iconName()));
        room.setAccentColor(resolveAccentColor(request.accentColor()));
        room.setInviteCode(code);
        room.setCreatedBy(creator);
        room.setActive(true);
        room.setRequireApproval(Boolean.TRUE.equals(request.requireApproval()));

        Room savedRoom = roomRepository.save(room);

        RoomMember adminMember = new RoomMember();
        adminMember.setRoom(savedRoom);
        adminMember.setUser(creator);
        adminMember.setRole(RoomRole.ADMIN);
        adminMember.setMembershipStatus(MembershipStatus.ACTIVE);
        adminMember.setMarkerColor(MARKER_PALETTE.get(0));
        roomMemberRepository.save(adminMember);

        RoomInvitation initialInvite = new RoomInvitation();
        initialInvite.setRoom(savedRoom);
        initialInvite.setInvitedBy(creator);
        initialInvite.setInvitationCode(code);
        initialInvite.setStatus(InvitationStatus.ACTIVE);
        initialInvite.setExpiresAt(Instant.now().plus(7, ChronoUnit.DAYS));
        initialInvite.setMaxUses(null);
        initialInvite.setUsageCount(0);
        roomInvitationRepository.save(initialInvite);

        roomActivityService.recordEvent(
            savedRoom,
            creator,
            "ROOM_CREATED",
            creator.getFullName() + " created " + savedRoom.getRoomName(),
            savedRoom.isRequireApproval() ? "Host approval required" : "Private invite code room",
            null,
            null
        );

        log.info("Created room id={} creatorId={}", savedRoom.getId(), creatorId);
        return RoomDto.from(savedRoom, RoomRole.ADMIN, 1);
    }

    @Transactional(readOnly = true)
    public List<RoomDto> getRoomsForUser(UUID userId) {
        List<RoomMember> memberships = roomMemberRepository.findAllByUserIdAndStatusWithRoom(
            userId,
            MembershipStatus.ACTIVE
        );
        if (memberships.isEmpty()) {
            return List.of();
        }

        List<UUID> roomIds = memberships.stream()
            .map(m -> m.getRoom().getId())
            .distinct()
            .toList();
        Map<UUID, Integer> countsByRoom = new HashMap<>();
        for (Object[] row : roomMemberRepository.countActiveMembersByRoomIds(roomIds, MembershipStatus.ACTIVE)) {
            countsByRoom.put((UUID) row[0], ((Number) row[1]).intValue());
        }

        Map<UUID, RoomActivityEvent> latestActivityByRoom = new HashMap<>();
        for (RoomActivityEvent evt : roomActivityEventRepository.findRecentByRoomIds(
            roomIds,
            PageRequest.of(0, Math.max(roomIds.size() * 3, 20))
        )) {
            latestActivityByRoom.putIfAbsent(evt.getRoom().getId(), evt);
        }

        return memberships.stream()
            .map(membership -> {
                Room room = membership.getRoom();
                int count = countsByRoom.getOrDefault(room.getId(), 1);
                RoomActivityEvent latest = latestActivityByRoom.get(room.getId());
                return RoomDto.from(
                    room,
                    membership.getRole(),
                    count,
                    0,
                    membership.isLocationShared(),
                    latest != null ? latest.getTitle() : null,
                    latest != null ? latest.getCreatedAt() : null
                );
            })
            .toList();
    }

    @Transactional(readOnly = true)
    public RoomDetailsDto getRoomDetails(UUID roomId, UUID requesterId) {
        Room room = requireActiveRoom(roomId);
        RoomMember requesterMembership = requireActiveMembership(roomId, requesterId);

        List<RoomMember> activeMembers = roomMemberRepository.findAllByRoomIdAndStatusWithUser(
            roomId,
            MembershipStatus.ACTIVE
        );
        List<RoomMemberDto> memberDtos = enrichMembersWithPresence(activeMembers, requesterId);

        Instant now = Instant.now();
        List<RoomInvitationDto> invitationDtos = roomInvitationRepository
            .findAllByRoomIdWithUsers(roomId)
            .stream()
            .filter(inv -> inv.getStatus() == InvitationStatus.ACTIVE)
            .filter(inv -> inv.getExpiresAt().isAfter(now))
            .filter(inv -> inv.getMaxUses() == null || inv.getUsageCount() < inv.getMaxUses())
            .filter(inv -> inv.getInvitedUser() != null
                || inv.getInvitationCode().equalsIgnoreCase(room.getInviteCode()))
            .map(RoomInvitationDto::from)
            .toList();

        RoomDto roomDto = RoomDto.from(
            room,
            requesterMembership.getRole(),
            memberDtos.size(),
            0,
            requesterMembership.isLocationShared()
        );
        return new RoomDetailsDto(roomDto, memberDtos, invitationDtos);
    }

    @Transactional
    public RoomDto regenerateRoomInviteCode(UUID roomId, UUID requesterId) {
        Room room = requireActiveRoomForUpdate(roomId);
        RoomMember adminMember = requireAdminMembership(roomId, requesterId);

        List<RoomInvitation> activeOpenInvites =
            roomInvitationRepository.findActiveOpenRoomInvitationsForUpdate(roomId);
        for (RoomInvitation inv : activeOpenInvites) {
            inv.setStatus(InvitationStatus.REVOKED);
        }
        if (!activeOpenInvites.isEmpty()) {
            roomInvitationRepository.saveAll(activeOpenInvites);
            roomInvitationRepository.flush();
        }

        String nextCode = inviteCodeGenerator.generateUniqueCode();
        room.setInviteCode(nextCode);
        Room savedRoom = roomRepository.save(room);

        RoomInvitation refreshedPrimary = new RoomInvitation();
        refreshedPrimary.setRoom(savedRoom);
        refreshedPrimary.setInvitedBy(adminMember.getUser());
        refreshedPrimary.setInvitationCode(nextCode);
        refreshedPrimary.setStatus(InvitationStatus.ACTIVE);
        refreshedPrimary.setExpiresAt(Instant.now().plus(7, ChronoUnit.DAYS));
        refreshedPrimary.setMaxUses(null);
        refreshedPrimary.setUsageCount(0);
        roomInvitationRepository.save(refreshedPrimary);

        int count = (int) roomMemberRepository.countByRoomIdAndMembershipStatus(
            roomId,
            MembershipStatus.ACTIVE
        );
        log.info("Regenerated primary invite code roomId={} byAdminId={}", roomId, requesterId);
        return RoomDto.from(savedRoom, adminMember.getRole(), count, 0, adminMember.isLocationShared());
    }

    @Transactional
    public RoomMemberDto updateRoomLocationSharing(UUID roomId, UUID userId, boolean shared) {
        requireActiveRoom(roomId);
        RoomMember membership = requireActiveMembership(roomId, userId);
        membership.setLocationShared(shared);
        RoomMember saved = roomMemberRepository.save(membership);
        log.info("Updated room sharing preference roomId={} userId={} shared={}", roomId, userId, shared);
        return RoomMemberDto.from(saved);
    }

    @Transactional
    public void leaveRoom(UUID roomId, UUID requesterId) {
        Room room = requireActiveRoom(roomId);
        RoomMember membership = requireActiveMembership(roomId, requesterId);

        List<RoomMember> activeMembers = roomMemberRepository.findAllByRoomIdAndStatusWithUser(
            roomId,
            MembershipStatus.ACTIVE
        );

        if (membership.getRole() == RoomRole.ADMIN) {
            List<RoomMember> otherAdmins = activeMembers.stream()
                .filter(m -> m.getRole() == RoomRole.ADMIN && !m.getUser().getId().equals(requesterId))
                .toList();

            if (otherAdmins.isEmpty() && activeMembers.size() > 1) {
                throw new BadRequestException(
                    "ADMIN_TRANSFER_REQUIRED",
                    "Transfer administrator privileges to another member before leaving, or delete the room."
                );
            }

            if (activeMembers.size() <= 1) {
        room.setActive(false);
        roomRepository.save(room);
        if (roomDestinationRepository != null) {
            roomDestinationRepository.deleteByRoomId(roomId);
        }
        roomActivityEventRepository.deleteByRoomId(roomId);
        roomChatReadStateRepository.deleteByRoomId(roomId);
        roomMessageHiddenRepository.deleteByRoomId(roomId);
        roomMessageReceiptRepository.deleteByRoomId(roomId);
        roomMessageRepository.deleteByRoomId(roomId);
        roomInvitationRepository.deleteByRoomId(roomId);
        roomMemberRepository.delete(membership);
        log.info("Last member/admin left room id={}, deactivated room", roomId);
        return;
    }

    if (room.getCreatedBy().getId().equals(requesterId)) {
        room.setCreatedBy(otherAdmins.get(0).getUser());
        roomRepository.save(room);
    }
}

List<RoomMember> remaining = activeMembers.stream()
    .filter(m -> !m.getUser().getId().equals(requesterId))
    .toList();
User leavingUser = membership.getUser();
roomMemberRepository.delete(membership);
roomMemberRepository.flush();
roomChatReadStateRepository.deleteByRoomIdAndUserId(roomId, requesterId);
roomMessageReceiptRepository.deleteByRoomIdAndRecipientId(roomId, requesterId);
notificationService.notifyMemberLeftRoom(room, leavingUser, remaining);
roomActivityService.recordEvent(
    room,
    leavingUser,
    "MEMBER_LEFT",
    leavingUser.getFullName() + " left the crew room",
    null,
    null,
    null
);
log.info("User id={} left room id={}", requesterId, roomId);
}

@Transactional
public RoomDto updateRoomPrivacy(UUID roomId, UUID requesterId, boolean requireApproval) {
    Room room = requireActiveRoom(roomId);
    RoomMember admin = requireAdminMembership(roomId, requesterId);
    room.setRequireApproval(requireApproval);
    Room saved = roomRepository.save(room);
    int count = (int) roomMemberRepository.countByRoomIdAndMembershipStatus(
        roomId,
        MembershipStatus.ACTIVE
    );
    return RoomDto.from(saved, admin.getRole(), count, 0, admin.isLocationShared());
}

@Transactional
public void deleteRoom(UUID roomId, UUID requesterId) {
    Room room = requireActiveRoom(roomId);
    requireAdminMembership(roomId, requesterId);

    roomActivityEventRepository.deleteByRoomId(roomId);
    if (roomDestinationRepository != null) {
        roomDestinationRepository.deleteByRoomId(roomId);
    }
    roomChatReadStateRepository.deleteByRoomId(roomId);
    roomMessageHiddenRepository.deleteByRoomId(roomId);
    roomMessageReceiptRepository.deleteByRoomId(roomId);
    roomMessageRepository.deleteByRoomId(roomId);
    roomInvitationRepository.deleteByRoomId(roomId);
    roomMemberRepository.deleteByRoomId(roomId);
    roomRepository.deleteById(room.getId());
    log.info("Deleted room id={} by admin id={}", roomId, requesterId);
}

    @Transactional(readOnly = true)
    public List<RoomMemberDto> enrichMembersWithPresence(
        List<RoomMember> activeMembers,
        UUID requesterId
    ) {
        if (activeMembers == null || activeMembers.isEmpty()) {
            return List.of();
        }
        Set<UUID> userIds = activeMembers.stream()
            .map(m -> m.getUser().getId())
            .collect(Collectors.toSet());
        Map<UUID, UserLatestLocation> latestByUserId = userIds.isEmpty()
            ? Map.of()
            : latestLocationRepository.findAllByUserIdsWithUser(userIds)
                .stream()
                .collect(Collectors.toMap(l -> l.getUser().getId(), l -> l, (a, b) -> a));

        return activeMembers.stream()
            .map(member -> {
                UUID uid = member.getUser().getId();
                boolean isSelf = uid.equals(requesterId);
                UserLatestLocation loc = latestByUserId.get(uid);
                boolean wsOnline = sessionRegistry.isUserConnected(uid);
                boolean sharingOnline = loc != null && loc.isSharingEnabled() && member.isLocationShared();
                boolean online = wsOnline || sharingOnline;

                Instant lastActiveAt = null;
                if (isSelf || member.isLocationShared()) {
                    Instant userLastActive = member.getUser().getLastActiveAt();
                    Instant locReceived = (loc != null && loc.isSharingEnabled())
                        ? loc.getServerReceivedAt()
                        : null;
                    if (userLastActive != null && locReceived != null) {
                        lastActiveAt = userLastActive.isAfter(locReceived) ? userLastActive : locReceived;
                    } else {
                        lastActiveAt = userLastActive != null ? userLastActive : locReceived;
                    }
                }
                return RoomMemberDto.from(member, online, lastActiveAt);
            })
            .toList();
    }

    @Transactional(readOnly = true)
    public boolean isRoomChatMuted(UUID roomId, UUID userId) {
        requireActiveRoom(roomId);
        RoomMember member = requireActiveMembership(roomId, userId);
        return member.isChatMuted();
    }

    @Transactional
    public boolean updateRoomChatMute(UUID roomId, UUID userId, boolean muted) {
        requireActiveRoom(roomId);
        RoomMember member = requireActiveMembership(roomId, userId);
        member.setChatMuted(muted);
        roomMemberRepository.save(member);
        return muted;
    }

    public Room requireActiveRoom(UUID roomId) {
        Room room = roomRepository.findByIdWithCreator(roomId)
            .orElseThrow(() -> new ResourceNotFoundException("ROOM_NOT_FOUND", "Room not found."));
        if (!room.isActive()) {
            throw new ResourceNotFoundException("ROOM_INACTIVE", "This room is no longer active.");
        }
        return room;
    }

    public Room requireActiveRoomForUpdate(UUID roomId) {
        Room room = roomRepository.findByIdForUpdate(roomId)
            .orElseThrow(() -> new ResourceNotFoundException("ROOM_NOT_FOUND", "Room not found."));
        if (!room.isActive()) {
            throw new ResourceNotFoundException("ROOM_INACTIVE", "This room is no longer active.");
        }
        return room;
    }

    public RoomMember requireActiveMembership(UUID roomId, UUID userId) {
        return roomMemberRepository
            .findByRoomIdAndUserIdAndMembershipStatus(roomId, userId, MembershipStatus.ACTIVE)
            .orElseThrow(() -> new ForbiddenException(
                "ROOM_ACCESS_DENIED",
                "You do not have permission to access this private room."
            ));
    }

    public RoomMember requireAdminMembership(UUID roomId, UUID userId) {
        RoomMember member = requireActiveMembership(roomId, userId);
        if (member.getRole() != RoomRole.ADMIN) {
            throw new ForbiddenException(
                "ADMIN_REQUIRED",
                "Only room administrators can perform this action."
            );
        }
        return member;
    }

    private String resolveIconName(String iconName) {
        if (iconName != null && ALLOWED_ICONS.contains(iconName.trim())) {
            return iconName.trim();
        }
        return "compass";
    }

    private String resolveAccentColor(String accentColor) {
        if (accentColor != null && accentColor.trim().matches("^#[0-9A-Fa-f]{6}$")) {
            return accentColor.trim();
        }
        return "#789579";
    }
}
