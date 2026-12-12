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
import com.findmycrew.model.RoomInvitation;
import com.findmycrew.model.RoomMember;
import com.findmycrew.model.RoomRole;
import com.findmycrew.model.User;
import com.findmycrew.repository.RoomInvitationRepository;
import com.findmycrew.repository.RoomMemberRepository;
import com.findmycrew.repository.RoomRepository;
import com.findmycrew.repository.UserRepository;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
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
    private final UserRepository userRepository;
    private final InviteCodeGenerator inviteCodeGenerator;
    private final NotificationService notificationService;

    public RoomService(
        RoomRepository roomRepository,
        RoomMemberRepository roomMemberRepository,
        RoomInvitationRepository roomInvitationRepository,
        UserRepository userRepository,
        InviteCodeGenerator inviteCodeGenerator,
        NotificationService notificationService
    ) {
        this.roomRepository = roomRepository;
        this.roomMemberRepository = roomMemberRepository;
        this.roomInvitationRepository = roomInvitationRepository;
        this.userRepository = userRepository;
        this.inviteCodeGenerator = inviteCodeGenerator;
        this.notificationService = notificationService;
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

        return memberships.stream()
            .map(membership -> {
                Room room = membership.getRoom();
                int count = countsByRoom.getOrDefault(room.getId(), 1);
                return RoomDto.from(
                    room,
                    membership.getRole(),
                    count,
                    0,
                    membership.isLocationShared()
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
        List<RoomMemberDto> memberDtos = activeMembers.stream()
            .map(RoomMemberDto::from)
            .toList();

        List<RoomInvitationDto> invitationDtos = roomInvitationRepository
            .findAllByRoomIdWithUsers(roomId)
            .stream()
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
        Room room = requireActiveRoom(roomId);
        RoomMember adminMember = requireAdminMembership(roomId, requesterId);

        String previousCode = room.getInviteCode();
        List<RoomInvitation> existingInvites = roomInvitationRepository.findAllByRoomIdWithUsers(roomId);
        for (RoomInvitation inv : existingInvites) {
            if (inv.getStatus() == InvitationStatus.ACTIVE
                && inv.getInvitationCode().equalsIgnoreCase(previousCode)) {
                inv.setStatus(InvitationStatus.REVOKED);
                roomInvitationRepository.save(inv);
            }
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
        roomMemberRepository.delete(membership);
        notificationService.notifyMemberLeftRoom(room, membership.getUser(), remaining);
        log.info("User id={} left room id={}", requesterId, roomId);
    }

    @Transactional
    public void deleteRoom(UUID roomId, UUID requesterId) {
        Room room = requireActiveRoom(roomId);
        requireAdminMembership(roomId, requesterId);

        roomInvitationRepository.deleteByRoomId(roomId);
        roomMemberRepository.deleteByRoomId(roomId);
        roomRepository.deleteById(room.getId());
        log.info("Deleted room id={} by admin id={}", roomId, requesterId);
    }

    public Room requireActiveRoom(UUID roomId) {
        Room room = roomRepository.findByIdWithCreator(roomId)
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
