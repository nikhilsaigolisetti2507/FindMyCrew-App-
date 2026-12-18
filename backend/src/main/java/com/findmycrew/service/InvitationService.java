package com.findmycrew.service;

import com.findmycrew.dto.CreateInvitationRequest;
import com.findmycrew.dto.InvitationPreviewDto;
import com.findmycrew.dto.JoinRoomRequest;
import com.findmycrew.dto.RoomDetailsDto;
import com.findmycrew.dto.RoomDto;
import com.findmycrew.dto.RoomInvitationDto;
import com.findmycrew.dto.RoomMemberDto;
import com.findmycrew.exception.BadRequestException;
import com.findmycrew.exception.ConflictException;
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
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class InvitationService {

    private static final Logger log = LoggerFactory.getLogger(InvitationService.class);

    private final RoomInvitationRepository invitationRepository;
    private final RoomMemberRepository roomMemberRepository;
    private final RoomRepository roomRepository;
    private final UserRepository userRepository;
    private final RoomService roomService;
    private final RoomChatService roomChatService;
    private final InviteCodeGenerator inviteCodeGenerator;
    private final NotificationService notificationService;
    private final RoomActivityService roomActivityService;
    private int maxMembersPerRoom = 25;

    @Value("${app.rooms.max-members:25}")
    public void setMaxMembersPerRoom(int maxMembersPerRoom) {
        if (maxMembersPerRoom > 0) {
            this.maxMembersPerRoom = maxMembersPerRoom;
        }
    }

    public InvitationService(
        RoomInvitationRepository invitationRepository,
        RoomMemberRepository roomMemberRepository,
        RoomRepository roomRepository,
        UserRepository userRepository,
        RoomService roomService,
        RoomChatService roomChatService,
        InviteCodeGenerator inviteCodeGenerator,
        NotificationService notificationService,
        RoomActivityService roomActivityService
    ) {
        this.invitationRepository = invitationRepository;
        this.roomMemberRepository = roomMemberRepository;
        this.roomRepository = roomRepository;
        this.userRepository = userRepository;
        this.roomService = roomService;
        this.roomChatService = roomChatService;
        this.inviteCodeGenerator = inviteCodeGenerator;
        this.notificationService = notificationService;
        this.roomActivityService = roomActivityService;
    }

    @Transactional
    public RoomInvitationDto createInvitation(
        UUID roomId,
        UUID requesterId,
        CreateInvitationRequest request
    ) {
        Room room = roomService.requireActiveRoomForUpdate(roomId);
        RoomMember requesterMember = roomService.requireAdminMembership(roomId, requesterId);

        User invitedUser = null;
        if (request != null && request.invitedUserId() != null) {
            invitedUser = userRepository.findById(request.invitedUserId())
                .orElseThrow(() -> new ResourceNotFoundException("User account not found."));
            if (roomMemberRepository.existsByRoomIdAndUserIdAndMembershipStatus(
                roomId,
                invitedUser.getId(),
                MembershipStatus.ACTIVE
            )) {
                throw new ConflictException(
                    "ALREADY_MEMBER",
                    invitedUser.getFullName() + " is already a member of this room."
                );
            }
        }

        if (invitedUser == null) {
            List<RoomInvitation> previousOpenInvites =
                invitationRepository.findActiveOpenRoomInvitationsForUpdate(roomId);
            for (RoomInvitation prev : previousOpenInvites) {
                prev.setStatus(InvitationStatus.REVOKED);
            }
            if (!previousOpenInvites.isEmpty()) {
                invitationRepository.saveAll(previousOpenInvites);
                invitationRepository.flush();
            }
        }

        int hours = request != null && request.expiresInHours() != null
            ? request.expiresInHours()
            : 72;
        Integer maxUses = request != null ? request.maxUses() : null;

        String code = inviteCodeGenerator.generateUniqueCode();

        RoomInvitation invitation = new RoomInvitation();
        invitation.setRoom(room);
        invitation.setInvitedBy(requesterMember.getUser());
        invitation.setInvitedUser(invitedUser);
        invitation.setInvitationCode(code);
        invitation.setExpiresAt(Instant.now().plus(hours, ChronoUnit.HOURS));
        invitation.setStatus(InvitationStatus.ACTIVE);
        invitation.setMaxUses(maxUses);
        invitation.setUsageCount(0);

        RoomInvitation saved = invitationRepository.save(invitation);

        if (invitedUser == null) {
            room.setInviteCode(code);
            roomRepository.save(room);
        }

        if (invitedUser != null) {
            notificationService.notifyRoomInvitation(
                room,
                invitedUser,
                requesterMember.getUser(),
                saved.getId()
            );
        }

        log.info("Created invitation id={} roomId={} byUserId={}", saved.getId(), roomId, requesterId);
        return RoomInvitationDto.from(saved);
    }

    @Transactional(readOnly = true)
    public List<RoomInvitationDto> listRoomInvitations(UUID roomId, UUID requesterId) {
        Room room = roomService.requireActiveRoom(roomId);
        roomService.requireActiveMembership(roomId, requesterId);

        Instant now = Instant.now();
        return invitationRepository.findAllByRoomIdWithUsers(roomId).stream()
            .filter(inv -> inv.getStatus() == InvitationStatus.ACTIVE)
            .filter(inv -> inv.getExpiresAt().isAfter(now))
            .filter(inv -> inv.getMaxUses() == null || inv.getUsageCount() < inv.getMaxUses())
            .filter(inv -> inv.getInvitedUser() != null
                || inv.getInvitationCode().equalsIgnoreCase(room.getInviteCode()))
            .map(RoomInvitationDto::from)
            .toList();
    }

    @Transactional
    public RoomInvitationDto revokeInvitation(UUID roomId, UUID invitationId, UUID requesterId) {
        Room room = roomService.requireActiveRoom(roomId);
        roomService.requireAdminMembership(roomId, requesterId);

        RoomInvitation invitation = invitationRepository.findByIdAndRoomId(invitationId, roomId)
            .orElseThrow(() -> new ResourceNotFoundException("INVITATION_NOT_FOUND", "Invitation not found."));

        invitation.setStatus(InvitationStatus.REVOKED);
        RoomInvitation saved = invitationRepository.save(invitation);

        if (room.getInviteCode().equalsIgnoreCase(invitation.getInvitationCode())) {
            Optional<RoomInvitation> replacement = invitationRepository.findAllByRoomIdWithUsers(roomId)
                .stream()
                .filter(inv -> !inv.getId().equals(invitationId))
                .filter(inv -> inv.getStatus() == InvitationStatus.ACTIVE)
                .filter(inv -> inv.getExpiresAt().isAfter(Instant.now()))
                .filter(inv -> inv.getMaxUses() == null || inv.getUsageCount() < inv.getMaxUses())
                .findFirst();
            if (replacement.isPresent()) {
                room.setInviteCode(replacement.get().getInvitationCode());
                roomRepository.save(room);
            }
        }

        log.info("Revoked invitation id={} roomId={} byAdminId={}", invitationId, roomId, requesterId);
        return RoomInvitationDto.from(saved);
    }

    @Transactional(readOnly = true)
    public InvitationPreviewDto previewInvitationByCode(String rawCode) {
        String normalizedCode = InviteCodeGenerator.normalizeCode(rawCode);
        if (normalizedCode.isBlank()) {
            return new InvitationPreviewDto(
                false,
                "INVALID",
                "",
                null,
                null,
                null,
                false,
                0,
                null,
                "Invitation code is required."
            );
        }

        Optional<RoomInvitation> invitationOpt = invitationRepository.findByInvitationCodeWithRoom(normalizedCode);
        if (invitationOpt.isEmpty()) {
            return new InvitationPreviewDto(
                false,
                "INVALID",
                normalizedCode,
                null,
                null,
                null,
                false,
                0,
                null,
                "Invalid invitation code. Verify the code or ask your friend for a fresh link."
            );
        }

        RoomInvitation invitation = invitationOpt.get();
        Room room = invitation.getRoom();
        if (room == null || !room.isActive()) {
            return new InvitationPreviewDto(
                false,
                "ROOM_INACTIVE",
                normalizedCode,
                null,
                null,
                null,
                false,
                0,
                invitation.getExpiresAt(),
                "This room is no longer active."
            );
        }

        boolean supersededOpenCode = invitation.getInvitedUser() == null
            && !normalizedCode.equalsIgnoreCase(room.getInviteCode());
        if (invitation.getStatus() == InvitationStatus.REVOKED || supersededOpenCode) {
            return new InvitationPreviewDto(
                false,
                "REVOKED",
                normalizedCode,
                room.getRoomName(),
                room.getIconName(),
                room.getAccentColor(),
                room.isRequireApproval(),
                0,
                invitation.getExpiresAt(),
                "This invitation link has been revoked or replaced by a newer code."
            );
        }

        if (invitation.getStatus() == InvitationStatus.EXPIRED
            || invitation.getExpiresAt().isBefore(Instant.now())) {
            return new InvitationPreviewDto(
                false,
                "EXPIRED",
                normalizedCode,
                room.getRoomName(),
                room.getIconName(),
                room.getAccentColor(),
                room.isRequireApproval(),
                0,
                invitation.getExpiresAt(),
                "This invitation link has expired. Ask a room admin for a new code."
            );
        }

        if (invitation.getStatus() == InvitationStatus.FULL
            || (invitation.getMaxUses() != null
                && invitation.getUsageCount() >= invitation.getMaxUses())) {
            return new InvitationPreviewDto(
                false,
                "FULL",
                normalizedCode,
                room.getRoomName(),
                room.getIconName(),
                room.getAccentColor(),
                room.isRequireApproval(),
                0,
                invitation.getExpiresAt(),
                "This invitation link has reached its maximum number of uses."
            );
        }

        int memberCount = (int) roomMemberRepository.countByRoomIdAndMembershipStatus(
            room.getId(),
            MembershipStatus.ACTIVE
        );
        return new InvitationPreviewDto(
            true,
            "ACTIVE",
            normalizedCode,
            room.getRoomName(),
            room.getIconName(),
            room.getAccentColor(),
            room.isRequireApproval(),
            memberCount,
            invitation.getExpiresAt(),
            room.isRequireApproval()
                ? "Sign in with FindMyCrew to request access to this private room."
                : "Sign in with FindMyCrew to join this private room."
        );
    }

    @Transactional(noRollbackFor = BadRequestException.class)
    public RoomDetailsDto joinRoomByCode(UUID requesterId, JoinRoomRequest request) {
        String normalizedCode = InviteCodeGenerator.normalizeCode(request.invitationCode());
        if (normalizedCode.isBlank()) {
            throw new BadRequestException("INVALID_INVITATION_CODE", "Invitation code is required.");
        }

        UUID lockedRoomId = invitationRepository
            .findRoomIdByInvitationCode(normalizedCode)
            .orElseThrow(() -> new BadRequestException(
                "INVALID_INVITATION_CODE",
                "Invalid invitation code. Verify the code and try again."
            ));

        Room room = roomRepository.findByIdForUpdate(lockedRoomId)
            .orElseThrow(() -> new BadRequestException(
                "INVALID_INVITATION_CODE",
                "Invalid invitation code. Verify the code and try again."
            ));
        if (!room.isActive()) {
            throw new BadRequestException("ROOM_INACTIVE", "This room is no longer active.");
        }

        RoomInvitation invitation = invitationRepository
            .findByInvitationCodeForUpdate(normalizedCode)
            .orElseThrow(() -> new BadRequestException(
                "INVALID_INVITATION_CODE",
                "Invalid invitation code. Verify the code and try again."
            ));

        boolean supersededOpenCode = invitation.getInvitedUser() == null
            && !normalizedCode.equalsIgnoreCase(room.getInviteCode());
        if (invitation.getStatus() == InvitationStatus.REVOKED || supersededOpenCode) {
            if (invitation.getStatus() == InvitationStatus.ACTIVE) {
                invitation.setStatus(InvitationStatus.REVOKED);
                invitationRepository.save(invitation);
            }
            throw new BadRequestException(
                "INVITATION_REVOKED",
                "This invitation code has been revoked or replaced by a newer code."
            );
        }

        if (invitation.getStatus() == InvitationStatus.EXPIRED
            || invitation.getExpiresAt().isBefore(Instant.now())) {
            if (invitation.getStatus() != InvitationStatus.EXPIRED) {
                invitation.setStatus(InvitationStatus.EXPIRED);
                invitationRepository.save(invitation);
            }
            throw new BadRequestException(
                "INVITATION_EXPIRED",
                "This invitation code has expired. Ask a room administrator for a new code."
            );
        }

        if (invitation.getStatus() == InvitationStatus.FULL
            || (invitation.getMaxUses() != null
                && invitation.getUsageCount() >= invitation.getMaxUses())) {
            if (invitation.getStatus() != InvitationStatus.FULL) {
                invitation.setStatus(InvitationStatus.FULL);
                invitationRepository.save(invitation);
            }
            throw new BadRequestException(
                "INVITATION_FULL",
                "This invitation code has reached its maximum usage limit."
            );
        }

        if (invitation.getInvitedUser() != null
            && !invitation.getInvitedUser().getId().equals(requesterId)) {
            throw new ForbiddenException(
                "INVITATION_FOR_OTHER_USER",
                "This invitation was issued to another user."
            );
        }

        Optional<RoomMember> existingMemberOpt = roomMemberRepository.findByRoomIdAndUserId(
            room.getId(),
            requesterId
        );
        if (existingMemberOpt.isPresent()) {
            RoomMember existing = existingMemberOpt.get();
            if (existing.getMembershipStatus() == MembershipStatus.ACTIVE) {
                throw new ConflictException(
                    "ALREADY_MEMBER",
                    "You are already a member of \"" + room.getRoomName() + "\"."
                );
            }
            if (existing.getMembershipStatus() == MembershipStatus.PENDING) {
                throw new ConflictException(
                    "JOIN_REQUEST_PENDING",
                    "Your request to join \"" + room.getRoomName() + "\" is waiting for host approval."
                );
            }
        }

        User user = userRepository.findById(requesterId)
            .orElseThrow(() -> new ResourceNotFoundException("User account not found."));

        int currentCount = (int) roomMemberRepository.countByRoomIdAndMembershipStatus(
            room.getId(),
            MembershipStatus.ACTIVE
        );
        if (currentCount >= maxMembersPerRoom) {
            throw new ConflictException(
                "ROOM_MEMBER_LIMIT_REACHED",
                "This room has reached its maximum limit of " + maxMembersPerRoom + " active members."
            );
        }
        String assignedColor = RoomService.MARKER_PALETTE.get(
            currentCount % RoomService.MARKER_PALETTE.size()
        );

        boolean directlyInvitedUser = invitation.getInvitedUser() != null
            && invitation.getInvitedUser().getId().equals(requesterId);

        if (room.isRequireApproval() && !directlyInvitedUser) {
            RoomMember pendingMember = existingMemberOpt.orElseGet(RoomMember::new);
            pendingMember.setRoom(room);
            pendingMember.setUser(user);
            pendingMember.setRole(RoomRole.MEMBER);
            pendingMember.setMembershipStatus(MembershipStatus.PENDING);
            pendingMember.setMarkerColor(assignedColor);
            pendingMember.setJoinedAt(Instant.now());
            roomMemberRepository.save(pendingMember);

            List<RoomMember> admins = roomMemberRepository
                .findAllByRoomIdAndStatusWithUser(room.getId(), MembershipStatus.ACTIVE)
                .stream()
                .filter(m -> m.getRole() == RoomRole.ADMIN)
                .toList();
            notificationService.notifyJoinRequest(room, user, admins);

            log.info("Join request queued for approval userId={} roomId={}", requesterId, room.getId());
            return new RoomDetailsDto(
                RoomDto.from(room, RoomRole.MEMBER, currentCount, 0, false),
                List.of(),
                List.of(),
                "PENDING_APPROVAL"
            );
        }

        RoomMember member = existingMemberOpt.orElseGet(RoomMember::new);
        member.setRoom(room);
        member.setUser(user);
        member.setRole(RoomRole.MEMBER);
        member.setMembershipStatus(MembershipStatus.ACTIVE);
        member.setMarkerColor(assignedColor);
        member.setJoinedAt(Instant.now());
        roomMemberRepository.save(member);
        roomChatService.initializeMemberReadBaseline(room, user);

        int nextUsage = invitation.getUsageCount() + 1;
        invitation.setUsageCount(nextUsage);
        if (invitation.getMaxUses() != null && nextUsage >= invitation.getMaxUses()) {
            invitation.setStatus(InvitationStatus.FULL);
        }
        invitationRepository.save(invitation);
        notificationService.markInvitationAction(requesterId, invitation.getId(), "ACCEPTED");
        roomActivityService.recordEvent(
            room,
            user,
            "MEMBER_JOINED",
            user.getFullName() + " joined " + room.getRoomName(),
            "Joined via invite code",
            null,
            null
        );

        log.info("User id={} joined room id={} via code={}", requesterId, room.getId(), normalizedCode);
        return roomService.getRoomDetails(room.getId(), requesterId);
    }

    @Transactional
    public RoomDetailsDto acceptIncomingInvitation(UUID invitationId, UUID requesterId) {
        RoomInvitation invitation = invitationRepository.findById(invitationId)
            .orElseThrow(() -> new ResourceNotFoundException("INVITATION_NOT_FOUND", "Invitation not found."));
        if (invitation.getInvitedUser() == null
            || !invitation.getInvitedUser().getId().equals(requesterId)) {
            throw new ForbiddenException("FORBIDDEN", "You can only accept invitations sent to you.");
        }
        RoomDetailsDto details = joinRoomByCode(requesterId, new JoinRoomRequest(invitation.getInvitationCode()));
        notificationService.markInvitationAction(requesterId, invitationId, "ACCEPTED");
        return details;
    }

    @Transactional(readOnly = true)
    public List<RoomMemberDto> listPendingJoinRequests(UUID roomId, UUID adminId) {
        roomService.requireActiveRoom(roomId);
        roomService.requireAdminMembership(roomId, adminId);
        return roomMemberRepository
            .findAllByRoomIdAndStatusWithUser(roomId, MembershipStatus.PENDING)
            .stream()
            .map(RoomMemberDto::from)
            .toList();
    }

    @Transactional
    public RoomMemberDto approveJoinRequest(UUID roomId, UUID targetUserId, UUID adminId) {
        Room room = roomService.requireActiveRoom(roomId);
        RoomMember adminMember = roomService.requireAdminMembership(roomId, adminId);
        RoomMember pending = roomMemberRepository
            .findByRoomIdAndUserId(roomId, targetUserId)
            .filter(rm -> rm.getMembershipStatus() == MembershipStatus.PENDING)
            .orElseThrow(() -> new ResourceNotFoundException("JOIN_REQUEST_NOT_FOUND", "Pending join request not found."));

        User targetUser = pending.getUser();
        User adminUser = adminMember.getUser();

        int currentCount = (int) roomMemberRepository.countByRoomIdAndMembershipStatus(
            roomId,
            MembershipStatus.ACTIVE
        );
        if (currentCount >= maxMembersPerRoom) {
            throw new ConflictException(
                "ROOM_MEMBER_LIMIT_REACHED",
                "This room has reached its maximum limit of " + maxMembersPerRoom + " active members."
            );
        }
        String assignedColor = RoomService.MARKER_PALETTE.get(
            currentCount % RoomService.MARKER_PALETTE.size()
        );

        pending.setMembershipStatus(MembershipStatus.ACTIVE);
        pending.setRole(RoomRole.MEMBER);
        pending.setMarkerColor(assignedColor);
        pending.setJoinedAt(Instant.now());
        RoomMember saved = roomMemberRepository.save(pending);
        roomChatService.initializeMemberReadBaseline(room, targetUser);
        notificationService.markJoinRequestAction(roomId, targetUserId, "APPROVED");
        notificationService.notifyJoinApproved(room, targetUser, adminUser);
        roomActivityService.recordEvent(
            room,
            targetUser,
            "MEMBER_JOINED",
            targetUser.getFullName() + " joined " + room.getRoomName(),
            "Approved by " + adminUser.getFullName(),
            null,
            null
        );
        return RoomMemberDto.from(saved);
    }

    @Transactional
    public void declineJoinRequest(UUID roomId, UUID targetUserId, UUID adminId) {
        Room room = roomService.requireActiveRoom(roomId);
        RoomMember adminMember = roomService.requireAdminMembership(roomId, adminId);
        RoomMember pending = roomMemberRepository
            .findByRoomIdAndUserId(roomId, targetUserId)
            .filter(rm -> rm.getMembershipStatus() == MembershipStatus.PENDING)
            .orElseThrow(() -> new ResourceNotFoundException("JOIN_REQUEST_NOT_FOUND", "Pending join request not found."));

        User targetUser = pending.getUser();
        User adminUser = adminMember.getUser();
        pending.setMembershipStatus(MembershipStatus.REMOVED);
        roomMemberRepository.save(pending);
        notificationService.markJoinRequestAction(roomId, targetUserId, "DECLINED");
        notificationService.notifyJoinDeclined(room, targetUser, adminUser);
    }

    @Transactional(readOnly = true)
    public List<RoomInvitationDto> listIncomingInvitations(UUID requesterId) {
        Instant now = Instant.now();
        return invitationRepository
            .findIncomingByUserIdAndStatus(requesterId, InvitationStatus.ACTIVE)
            .stream()
            .filter(inv -> inv.getExpiresAt().isAfter(now))
            .filter(inv -> inv.getMaxUses() == null || inv.getUsageCount() < inv.getMaxUses())
            .filter(inv -> !roomMemberRepository.existsByRoomIdAndUserIdAndMembershipStatus(
                inv.getRoom().getId(),
                requesterId,
                MembershipStatus.ACTIVE
            ))
            .map(RoomInvitationDto::from)
            .toList();
    }

    @Transactional
    public void declineIncomingInvitation(UUID invitationId, UUID requesterId) {
        RoomInvitation invitation = invitationRepository.findById(invitationId)
            .orElseThrow(() -> new ResourceNotFoundException("INVITATION_NOT_FOUND", "Invitation not found."));
        if (invitation.getInvitedUser() == null
            || !invitation.getInvitedUser().getId().equals(requesterId)) {
            throw new ForbiddenException("FORBIDDEN", "You can only decline invitations sent to you.");
        }
        invitation.setStatus(InvitationStatus.REVOKED);
        invitationRepository.save(invitation);
        notificationService.markInvitationAction(requesterId, invitationId, "DECLINED");
    }
}
