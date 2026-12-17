package com.findmycrew.service;

import com.findmycrew.dto.RoomMemberDto;
import com.findmycrew.dto.UpdateMemberRoleRequest;
import com.findmycrew.exception.BadRequestException;
import com.findmycrew.exception.ResourceNotFoundException;
import com.findmycrew.model.MembershipStatus;
import com.findmycrew.model.Room;
import com.findmycrew.model.RoomMember;
import com.findmycrew.model.RoomRole;
import com.findmycrew.repository.RoomChatReadStateRepository;
import com.findmycrew.repository.RoomMemberRepository;
import com.findmycrew.repository.RoomMessageReceiptRepository;
import com.findmycrew.repository.RoomRepository;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class MemberService {

    private static final Logger log = LoggerFactory.getLogger(MemberService.class);

    private final RoomMemberRepository roomMemberRepository;
    private final RoomRepository roomRepository;
    private final RoomChatReadStateRepository roomChatReadStateRepository;
    private final RoomMessageReceiptRepository roomMessageReceiptRepository;
    private final RoomService roomService;
    private final NotificationService notificationService;

    public MemberService(
        RoomMemberRepository roomMemberRepository,
        RoomRepository roomRepository,
        RoomChatReadStateRepository roomChatReadStateRepository,
        RoomMessageReceiptRepository roomMessageReceiptRepository,
        RoomService roomService,
        NotificationService notificationService
    ) {
        this.roomMemberRepository = roomMemberRepository;
        this.roomRepository = roomRepository;
        this.roomChatReadStateRepository = roomChatReadStateRepository;
        this.roomMessageReceiptRepository = roomMessageReceiptRepository;
        this.roomService = roomService;
        this.notificationService = notificationService;
    }

    @Transactional(readOnly = true)
    public List<RoomMemberDto> getRoomMembers(UUID roomId, UUID requesterId) {
        roomService.requireActiveRoom(roomId);
        roomService.requireActiveMembership(roomId, requesterId);

        List<RoomMember> activeMembers = roomMemberRepository
            .findAllByRoomIdAndStatusWithUser(roomId, MembershipStatus.ACTIVE);
        return roomService.enrichMembersWithPresence(activeMembers, requesterId);
    }

    @Transactional
    public void removeMember(UUID roomId, UUID targetUserId, UUID requesterId) {
        Room room = roomService.requireActiveRoom(roomId);
        RoomMember adminRequester = roomService.requireAdminMembership(roomId, requesterId);

        RoomMember target = roomMemberRepository
            .findByRoomIdAndUserIdAndMembershipStatus(roomId, targetUserId, MembershipStatus.ACTIVE)
            .orElseThrow(() -> new ResourceNotFoundException("MEMBER_NOT_FOUND", "Room member not found."));

        if (target.getRole() == RoomRole.ADMIN) {
            long adminCount = roomMemberRepository.countByRoomIdAndRoleAndMembershipStatus(
                roomId,
                RoomRole.ADMIN,
                MembershipStatus.ACTIVE
            );
            if (adminCount <= 1) {
                throw new BadRequestException(
                    "CANNOT_REMOVE_LAST_ADMIN",
                    "Cannot remove the final room administrator."
                );
            }
            if (room.getCreatedBy().getId().equals(targetUserId)) {
                RoomMember remainingAdmin = roomMemberRepository
                    .findAllByRoomIdAndStatusWithUser(roomId, MembershipStatus.ACTIVE)
                    .stream()
                    .filter(m -> m.getRole() == RoomRole.ADMIN && !m.getUser().getId().equals(targetUserId))
                    .findFirst()
                    .orElseThrow(() -> new BadRequestException(
                        "CANNOT_REMOVE_LAST_ADMIN",
                        "Cannot remove the final room administrator."
                    ));
                room.setCreatedBy(remainingAdmin.getUser());
                roomRepository.save(room);
            }
        }

        var removedUser = target.getUser();
        var adminUser = adminRequester.getUser();
        roomMemberRepository.delete(target);
        roomMemberRepository.flush();
        roomChatReadStateRepository.deleteByRoomIdAndUserId(roomId, targetUserId);
        roomMessageReceiptRepository.deleteByRoomIdAndRecipientId(roomId, targetUserId);
        notificationService.notifyMemberRemoved(room, removedUser, adminUser);
        log.info("Removed member userId={} from roomId={} by adminId={}", targetUserId, roomId, requesterId);
    }

    @Transactional
    public RoomMemberDto updateMemberRole(
        UUID roomId,
        UUID targetUserId,
        UpdateMemberRoleRequest request,
        UUID requesterId
    ) {
        Room room = roomService.requireActiveRoom(roomId);
        RoomMember adminRequester = roomService.requireAdminMembership(roomId, requesterId);

        RoomMember target = roomMemberRepository
            .findByRoomIdAndUserIdAndMembershipStatus(roomId, targetUserId, MembershipStatus.ACTIVE)
            .orElseThrow(() -> new ResourceNotFoundException("MEMBER_NOT_FOUND", "Room member not found."));

        RoomRole nextRole = request.role();
        if (target.getRole() == RoomRole.ADMIN && nextRole == RoomRole.MEMBER) {
            long adminCount = roomMemberRepository.countByRoomIdAndRoleAndMembershipStatus(
                roomId,
                RoomRole.ADMIN,
                MembershipStatus.ACTIVE
            );
            if (adminCount <= 1) {
                throw new BadRequestException(
                    "CANNOT_DEMOTE_LAST_ADMIN",
                    "Assign another administrator before removing the last admin role."
                );
            }
            if (room.getCreatedBy().getId().equals(targetUserId)) {
                RoomMember fallbackAdmin = roomMemberRepository
                    .findAllByRoomIdAndStatusWithUser(roomId, MembershipStatus.ACTIVE)
                    .stream()
                    .filter(m -> m.getRole() == RoomRole.ADMIN && !m.getUser().getId().equals(targetUserId))
                    .findFirst()
                    .orElse(adminRequester);
                room.setCreatedBy(fallbackAdmin.getUser());
                roomRepository.save(room);
            }
        }

        target.setRole(nextRole);
        RoomMember updated = roomMemberRepository.save(target);
        log.info(
            "Updated role for userId={} in roomId={} to {} by adminId={}",
            targetUserId,
            roomId,
            nextRole,
            requesterId
        );
        return RoomMemberDto.from(updated);
    }
}
