package com.findmycrew.service;

import com.findmycrew.dto.NotificationItemDto;
import com.findmycrew.dto.NotificationPageDto;
import com.findmycrew.dto.NotificationPreferenceDto;
import com.findmycrew.dto.RegisterPushTokenRequest;
import com.findmycrew.dto.UpdateNotificationPreferenceRequest;
import com.findmycrew.exception.ResourceNotFoundException;
import com.findmycrew.model.NotificationEventType;
import com.findmycrew.model.NotificationPreference;
import com.findmycrew.model.PushDeviceToken;
import com.findmycrew.model.Room;
import com.findmycrew.model.RoomMember;
import com.findmycrew.model.RoomMessage;
import com.findmycrew.model.RoomMessageType;
import com.findmycrew.model.User;
import com.findmycrew.model.UserNotification;
import com.findmycrew.repository.NotificationPreferenceRepository;
import com.findmycrew.repository.PushDeviceTokenRepository;
import com.findmycrew.repository.UserNotificationRepository;
import com.findmycrew.repository.UserRepository;
import com.findmycrew.websocket.UserSessionEventPublisher;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Privacy-first smart notification engine.
 * Enforces category preferences, cooldown deduplication, room scoping,
 * and NEVER includes coordinates or sensitive telemetry in notification content.
 */
@Service
public class NotificationService {

    private static final Logger log = LoggerFactory.getLogger(NotificationService.class);
    private static final long LOCATION_EVENT_COOLDOWN_MINUTES = 5L;
    private static final long EXTENDED_OFFLINE_COOLDOWN_MINUTES = 30L;

    private final UserNotificationRepository notificationRepository;
    private final NotificationPreferenceRepository preferenceRepository;
    private final PushDeviceTokenRepository pushTokenRepository;
    private final UserRepository userRepository;
    private final PushNotificationDispatcher pushDispatcher;
    private UserSessionEventPublisher userEventPublisher;

    @Autowired(required = false)
    public void setUserEventPublisher(@Lazy UserSessionEventPublisher userEventPublisher) {
        this.userEventPublisher = userEventPublisher;
    }

    public NotificationService(
        UserNotificationRepository notificationRepository,
        NotificationPreferenceRepository preferenceRepository,
        PushDeviceTokenRepository pushTokenRepository,
        UserRepository userRepository,
        PushNotificationDispatcher pushDispatcher
    ) {
        this.notificationRepository = notificationRepository;
        this.preferenceRepository = preferenceRepository;
        this.pushTokenRepository = pushTokenRepository;
        this.userRepository = userRepository;
        this.pushDispatcher = pushDispatcher;
    }

    @Transactional(readOnly = true)
    public NotificationPageDto getNotificationsForUser(UUID userId, int page, int size) {
        int safePage = Math.max(0, page);
        int safeSize = Math.min(Math.max(1, size), 100);
        Page<UserNotification> result = notificationRepository.findAllByRecipientIdOrderByCreatedAtDesc(
            userId,
            PageRequest.of(safePage, safeSize)
        );
        long unreadCount = notificationRepository.countByRecipientIdAndReadFalse(userId);
        List<NotificationItemDto> items = result.getContent().stream()
            .map(NotificationItemDto::from)
            .toList();

        return new NotificationPageDto(
            items,
            unreadCount,
            safePage,
            safeSize,
            result.getTotalElements(),
            result.getTotalPages(),
            result.hasNext()
        );
    }

    @Transactional
    public void markRead(UUID userId, UUID notificationId) {
        int updated = notificationRepository.markRead(userId, notificationId);
        if (updated == 0) {
            throw new ResourceNotFoundException("NOTIFICATION_NOT_FOUND", "Notification not found.");
        }
    }

    @Transactional
    public void markAllRead(UUID userId) {
        notificationRepository.markAllRead(userId);
    }

    @Transactional(readOnly = true)
    public NotificationPreferenceDto getPreferences(UUID userId) {
        return preferenceRepository.findById(userId)
            .map(NotificationPreferenceDto::from)
            .orElseGet(NotificationPreferenceDto::defaults);
    }

    @Transactional
    public NotificationPreferenceDto updatePreferences(
        UUID userId,
        UpdateNotificationPreferenceRequest request
    ) {
        User user = userRepository.findById(userId)
            .orElseThrow(() -> new ResourceNotFoundException("USER_NOT_FOUND", "User account not found."));

        NotificationPreference pref = preferenceRepository.findById(userId)
            .orElseGet(() -> {
                NotificationPreference created = new NotificationPreference();
                created.setUser(user);
                return created;
            });

        if (request != null) {
            if (request.notificationsEnabled() != null) {
                pref.setNotificationsEnabled(request.notificationsEnabled());
            }
            if (request.roomMembershipAlerts() != null) {
                pref.setRoomMembershipAlerts(request.roomMembershipAlerts());
            }
            if (request.locationSharingAlerts() != null) {
                pref.setLocationSharingAlerts(request.locationSharingAlerts());
            }
            if (request.offlineSyncAlerts() != null) {
                pref.setOfflineSyncAlerts(request.offlineSyncAlerts());
            }
            if (request.extendedOfflineAlerts() != null) {
                pref.setExtendedOfflineAlerts(request.extendedOfflineAlerts());
            }
        }

        NotificationPreference saved = preferenceRepository.save(pref);
        return NotificationPreferenceDto.from(saved);
    }

    @Transactional
    public void registerPushToken(UUID userId, RegisterPushTokenRequest request) {
        User user = userRepository.findById(userId)
            .orElseThrow(() -> new ResourceNotFoundException("USER_NOT_FOUND", "User account not found."));
        String cleanToken = request.pushToken().trim();
        String cleanPlatform = request.platform().trim().toLowerCase();
        String cleanProvider = request.provider() != null && !request.provider().isBlank()
            ? request.provider().trim().toUpperCase()
            : "EXPO_PUSH";
        String cleanDeviceId = request.deviceId() != null && !request.deviceId().isBlank()
            ? request.deviceId().trim()
            : null;
        String cleanDeviceName = request.deviceName() != null && !request.deviceName().isBlank()
            ? request.deviceName().trim()
            : null;

        // Reclaim the device token if a different account previously logged in on this physical phone
        pushTokenRepository.deleteByPushTokenForOtherUsers(cleanToken, userId);

        PushDeviceToken entity = null;
        if (cleanDeviceId != null) {
            entity = pushTokenRepository.findFirstByUserIdAndDeviceId(userId, cleanDeviceId).orElse(null);
        }
        if (entity == null) {
            entity = pushTokenRepository.findByUserIdAndPushToken(userId, cleanToken).orElse(null);
        }
        if (entity == null) {
            entity = new PushDeviceToken();
            entity.setUser(user);
        }
        entity.setPushToken(cleanToken);
        entity.setPlatform(cleanPlatform);
        entity.setProvider(cleanProvider);
        if (cleanDeviceId != null) {
            entity.setDeviceId(cleanDeviceId);
        }
        if (cleanDeviceName != null) {
            entity.setDeviceName(cleanDeviceName);
        }
        pushTokenRepository.save(entity);
    }

    @Transactional
    public void deletePushToken(UUID userId, String pushToken) {
        String clean = pushToken != null && !pushToken.isBlank() ? pushToken.trim() : null;
        pushTokenRepository.deleteForUserOrToken(userId, clean);
    }

    @Transactional
    public void notifyRoomChatMessage(
        Room room,
        User sender,
        RoomMessage message,
        List<RoomMember> activeMembers
    ) {
        if (room == null || sender == null || message == null || activeMembers == null) {
            return;
        }
        if (message.isDeletedForEveryone() || message.getMessageType() == RoomMessageType.SYSTEM) {
            return;
        }
        List<User> recipients = activeMembers.stream()
            .filter(rm -> !rm.isChatMuted())
            .map(RoomMember::getUser)
            .filter(u -> u != null && !u.getId().equals(sender.getId()))
            .toList();
        if (recipients.isEmpty()) {
            return;
        }
        String conversationType = activeMembers.size() <= 2 ? "DIRECT" : "GROUP";

        NotificationEventType eventType;
        String title;
        String body;
        String senderName = sender.getFullName() != null && !sender.getFullName().isBlank()
            ? sender.getFullName().trim()
            : "Crew member";

        if (message.getMessageType() == RoomMessageType.IMAGE) {
            eventType = NotificationEventType.CHAT_IMAGE;
            title = truncateText(room.getRoomName() + " • Photo", 140);
            String caption = message.getContent() != null ? message.getContent().trim() : "";
            boolean hasCustomCaption = !caption.isEmpty() && !"Shared a photo".equalsIgnoreCase(caption);
            body = hasCustomCaption
                ? truncateText(senderName + " sent a photo: " + caption, 320)
                : truncateText(senderName + " sent a photo in " + room.getRoomName() + ".", 320);
        } else if (message.getMessageType() == RoomMessageType.LOCATION_PIN
            || message.getMessageType() == RoomMessageType.DESTINATION) {
            eventType = NotificationEventType.CHAT_MESSAGE;
            title = truncateText(room.getRoomName() + " • Location", 140);
            String place = message.getPlaceLabel() != null && !message.getPlaceLabel().isBlank()
                ? message.getPlaceLabel().trim()
                : null;
            body = place != null
                ? truncateText(senderName + " shared location: " + place, 320)
                : truncateText(senderName + " shared a location in " + room.getRoomName() + ".", 320);
        } else {
            eventType = NotificationEventType.CHAT_MESSAGE;
            title = truncateText(room.getRoomName(), 140);
            body = truncateText(senderName + ": " + (message.getContent() != null ? message.getContent().trim() : ""), 320);
        }

        createNotificationForUsers(
            recipients,
            sender,
            room,
            eventType,
            title,
            body,
            "chat:" + message.getId(),
            0L,
            null,
            sender.getId(),
            null,
            message.getId(),
            conversationType
        );
    }

    @Transactional
    public void notifyRoomInvitation(Room room, User invitedUser, User inviter) {
        notifyRoomInvitation(room, invitedUser, inviter, null);
    }

    @Transactional
    public void notifyRoomInvitation(
        Room room,
        User invitedUser,
        User inviter,
        UUID invitationId
    ) {
        if (room == null || invitedUser == null || inviter == null) {
            return;
        }
        if (invitedUser.getId().equals(inviter.getId())) {
            return;
        }
        createNotificationForUsers(
            List.of(invitedUser),
            inviter,
            room,
            NotificationEventType.ROOM_INVITATION,
            "Room Invitation",
            inviter.getFullName() + " invited you to join " + room.getRoomName() + ".",
            "invite:" + room.getId() + ":" + invitedUser.getId(),
            1L,
            invitationId,
            null,
            "PENDING"
        );
    }

    @Transactional
    public void notifyJoinRequest(Room room, User requester, List<RoomMember> admins) {
        if (room == null || requester == null || admins == null || admins.isEmpty()) {
            return;
        }
        List<User> recipients = admins.stream()
            .map(RoomMember::getUser)
            .filter(u -> !u.getId().equals(requester.getId()))
            .toList();
        createNotificationForUsers(
            recipients,
            requester,
            room,
            NotificationEventType.JOIN_REQUEST,
            "Join Request",
            requester.getFullName() + " requested to join " + room.getRoomName() + ".",
            "join-req:" + room.getId() + ":" + requester.getId(),
            1L,
            null,
            requester.getId(),
            "PENDING"
        );
    }

    @Transactional
    public void notifyJoinApproved(Room room, User requester, User approver) {
        if (room == null || requester == null) {
            return;
        }
        createNotificationForUsers(
            List.of(requester),
            approver,
            room,
            NotificationEventType.JOIN_APPROVED,
            "Request Approved",
            "You were approved to join " + room.getRoomName() + ".",
            null,
            0L
        );
    }

    @Transactional
    public void notifyJoinDeclined(Room room, User requester, User admin) {
        if (room == null || requester == null) {
            return;
        }
        createNotificationForUsers(
            List.of(requester),
            admin,
            room,
            NotificationEventType.JOIN_DECLINED,
            "Request Declined",
            "Your request to join " + room.getRoomName() + " was declined.",
            null,
            0L
        );
    }

    @Transactional
    public void notifyLowSignalAlert(User actor, Room room, List<RoomMember> peers, String detailMessage) {
        if (actor == null || room == null || peers == null || detailMessage == null) {
            return;
        }
        List<User> recipients = peers.stream()
            .map(RoomMember::getUser)
            .filter(u -> !u.getId().equals(actor.getId()))
            .toList();
        createNotificationForUsers(
            recipients,
            actor,
            room,
            NotificationEventType.LOW_SIGNAL_ALERT,
            "Low-signal alert",
            detailMessage,
            "low-signal:" + room.getId() + ":" + actor.getId(),
            15L
        );
    }

    @Transactional
    public void markInvitationAction(UUID recipientId, UUID invitationId, String status) {
        if (recipientId != null && invitationId != null && status != null) {
            notificationRepository.updateActionStatusByInvitationId(recipientId, invitationId, status);
        }
    }

    @Transactional
    public void markJoinRequestAction(UUID roomId, UUID requesterUserId, String status) {
        if (roomId != null && requesterUserId != null && status != null) {
            notificationRepository.updateJoinRequestActionStatus(roomId, requesterUserId, status);
        }
    }

    @Transactional
    public void notifyMemberJoinedRoom(Room room, User joinedUser, List<RoomMember> roomMembers) {
        if (room == null || joinedUser == null || roomMembers == null) {
            return;
        }
        List<User> recipients = roomMembers.stream()
            .map(RoomMember::getUser)
            .filter(u -> !u.getId().equals(joinedUser.getId()))
            .toList();
        createNotificationForUsers(
            recipients,
            joinedUser,
            room,
            NotificationEventType.MEMBER_JOINED,
            "Member Joined " + room.getRoomName(),
            joinedUser.getFullName() + " joined the crew room.",
            null,
            0L
        );
    }

    @Transactional
    public void notifyMemberLeftRoom(Room room, User leftUser, List<RoomMember> remainingMembers) {
        if (room == null || leftUser == null || remainingMembers == null) {
            return;
        }
        List<User> recipients = remainingMembers.stream()
            .map(RoomMember::getUser)
            .filter(u -> !u.getId().equals(leftUser.getId()))
            .toList();
        createNotificationForUsers(
            recipients,
            leftUser,
            room,
            NotificationEventType.MEMBER_LEFT,
            "Member Left " + room.getRoomName(),
            leftUser.getFullName() + " left the room and is no longer sharing location there.",
            null,
            0L
        );
    }

    @Transactional
    public void notifyMemberRemoved(Room room, User removedUser, User adminUser) {
        if (room == null || removedUser == null) {
            return;
        }
        createNotificationForUsers(
            List.of(removedUser),
            adminUser,
            room,
            NotificationEventType.MEMBER_REMOVED,
            "Removed from Room",
            "You were removed from " + room.getRoomName() + " by a room administrator.",
            null,
            0L
        );
    }

    @Transactional
    public void notifySharingStarted(User actor, Room room, List<RoomMember> peers) {
        if (actor == null || room == null || peers == null) {
            return;
        }
        List<User> recipients = peers.stream()
            .map(RoomMember::getUser)
            .filter(u -> !u.getId().equals(actor.getId()))
            .toList();
        createNotificationForUsers(
            recipients,
            actor,
            room,
            NotificationEventType.SHARING_STARTED,
            "Live Sharing Started",
            actor.getFullName() + " started sharing location in " + room.getRoomName() + ".",
            "share-start:" + room.getId() + ":" + actor.getId(),
            LOCATION_EVENT_COOLDOWN_MINUTES
        );
    }

    @Transactional
    public void notifySharingStopped(User actor, Room room, List<RoomMember> peers) {
        if (actor == null || room == null || peers == null) {
            return;
        }
        List<User> recipients = peers.stream()
            .map(RoomMember::getUser)
            .filter(u -> !u.getId().equals(actor.getId()))
            .toList();
        createNotificationForUsers(
            recipients,
            actor,
            room,
            NotificationEventType.SHARING_STOPPED,
            "Sharing Stopped",
            actor.getFullName() + " paused or stopped location sharing in " + room.getRoomName() + ".",
            "share-stop:" + room.getId() + ":" + actor.getId(),
            LOCATION_EVENT_COOLDOWN_MINUTES
        );
    }

    @Transactional
    public void notifyExtendedOffline(User actor, Room room, List<RoomMember> peers) {
        if (actor == null || room == null || peers == null) {
            return;
        }
        List<User> recipients = peers.stream()
            .map(RoomMember::getUser)
            .filter(u -> !u.getId().equals(actor.getId()))
            .toList();
        createNotificationForUsers(
            recipients,
            actor,
            room,
            NotificationEventType.MEMBER_EXTENDED_OFFLINE,
            "Member Offline",
            actor.getFullName() + " has been offline in " + room.getRoomName() + ".",
            "offline:" + room.getId() + ":" + actor.getId(),
            EXTENDED_OFFLINE_COOLDOWN_MINUTES
        );
    }

    @Transactional
    public void notifyLocationRecoveredAfterSync(User actor, Room room, List<RoomMember> peers) {
        if (actor == null || room == null || peers == null) {
            return;
        }
        List<User> recipients = peers.stream()
            .map(RoomMember::getUser)
            .filter(u -> !u.getId().equals(actor.getId()))
            .toList();
        createNotificationForUsers(
            recipients,
            actor,
            room,
            NotificationEventType.LOCATION_RECOVERED_AFTER_SYNC,
            "Location Synced",
            actor.getFullName() + "'s buffered location synced again in " + room.getRoomName() + ".",
            "sync-recover:" + room.getId() + ":" + actor.getId(),
            LOCATION_EVENT_COOLDOWN_MINUTES
        );
    }

    private void createNotificationForUsers(
        Collection<User> recipients,
        User actor,
        Room room,
        NotificationEventType eventType,
        String title,
        String body,
        String dedupKey,
        long cooldownMinutes
    ) {
        createNotificationForUsers(
            recipients,
            actor,
            room,
            eventType,
            title,
            body,
            dedupKey,
            cooldownMinutes,
            null,
            null,
            null
        );
    }

    private void createNotificationForUsers(
        Collection<User> recipients,
        User actor,
        Room room,
        NotificationEventType eventType,
        String title,
        String body,
        String dedupKey,
        long cooldownMinutes,
        UUID relatedInvitationId,
        UUID relatedUserId,
        String actionStatus
    ) {
        createNotificationForUsers(
            recipients,
            actor,
            room,
            eventType,
            title,
            body,
            dedupKey,
            cooldownMinutes,
            relatedInvitationId,
            relatedUserId,
            actionStatus,
            null,
            null
        );
    }

    private void createNotificationForUsers(
        Collection<User> recipients,
        User actor,
        Room room,
        NotificationEventType eventType,
        String title,
        String body,
        String dedupKey,
        long cooldownMinutes,
        UUID relatedInvitationId,
        UUID relatedUserId,
        String actionStatus,
        UUID relatedMessageId,
        String conversationType
    ) {
        if (recipients == null || recipients.isEmpty()) {
            return;
        }
        Set<UUID> recipientIds = recipients.stream().map(User::getId).collect(Collectors.toSet());
        Map<UUID, NotificationPreference> prefsByUserId = preferenceRepository
            .findAllByUserIdIn(recipientIds)
            .stream()
            .collect(Collectors.toMap(NotificationPreference::getUserId, p -> p));

        Instant now = Instant.now();
        Instant dedupCutoff = cooldownMinutes > 0L ? now.minus(cooldownMinutes, ChronoUnit.MINUTES) : null;
        String roomIdStr = room != null ? room.getId().toString() : "";
        String roomName = room != null ? room.getRoomName() : "";
        String actorIdStr = actor != null ? actor.getId().toString() : "";
        String actorName = actor != null ? actor.getFullName() : "";
        String msgIdStr = relatedMessageId != null ? relatedMessageId.toString() : "";

        for (User recipient : recipients) {
            NotificationPreference pref = prefsByUserId.get(recipient.getId());
            if (!isCategoryEnabled(pref, eventType)) {
                continue;
            }
            if (dedupKey != null && dedupCutoff != null
                && notificationRepository.existsByRecipientIdAndDedupKeyAndCreatedAtAfter(
                    recipient.getId(), dedupKey, dedupCutoff)) {
                continue;
            }

            UserNotification notification = new UserNotification();
            notification.setRecipient(recipient);
            notification.setActor(actor);
            notification.setRoom(room);
            notification.setEventType(eventType);
            notification.setTitle(title);
            notification.setBody(body);
            notification.setDedupKey(dedupKey);
            notification.setRelatedInvitationId(relatedInvitationId);
            notification.setRelatedUserId(relatedUserId);
            notification.setActionStatus(actionStatus);
            notification.setRead(false);
            UserNotification saved = notificationRepository.save(notification);
            NotificationItemDto dto = NotificationItemDto.from(saved);
            UUID recipientId = recipient.getId();
            PushNotificationPayload pushPayload = new PushNotificationPayload(
                saved.getId().toString(),
                eventType.name(),
                roomIdStr,
                roomName,
                actorIdStr,
                actorName,
                msgIdStr,
                conversationType,
                saved.getTitle(),
                saved.getBody()
            );

            publishAfterCommit(() -> {
                if (userEventPublisher != null) {
                    userEventPublisher.publishUserNotification(recipientId, dto);
                }
                if (pushDispatcher.isPushEnabled()) {
                    List<PushDeviceToken> tokens = pushTokenRepository.findAllByUserId(recipientId);
                    pushDispatcher.dispatch(pushPayload, tokens);
                }
            });
        }
        log.debug("Processed smart notification event={} roomId={} recipients={}",
            eventType, room != null ? room.getId() : null, recipientIds.size());
    }

    private void publishAfterCommit(Runnable action) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(
                new TransactionSynchronization() {
                    @Override
                    public void afterCommit() {
                        action.run();
                    }
                }
            );
        } else {
            action.run();
        }
    }

    private String truncateText(String value, int maxLen) {
        if (value == null) {
            return "";
        }
        String trimmed = value.trim();
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen - 1) + "…" : trimmed;
    }

    private boolean isCategoryEnabled(NotificationPreference pref, NotificationEventType type) {
        if (pref == null) {
            return true;
        }
        if (!pref.isNotificationsEnabled()) {
            return false;
        }
        return switch (type) {
            case CHAT_MESSAGE, CHAT_IMAGE -> pref.isNotificationsEnabled();
            case ROOM_INVITATION, MEMBER_JOINED, MEMBER_LEFT, MEMBER_REMOVED,
                 JOIN_REQUEST, JOIN_APPROVED, JOIN_DECLINED -> pref.isRoomMembershipAlerts();
            case SHARING_STARTED, SHARING_STOPPED, LOW_SIGNAL_ALERT -> pref.isLocationSharingAlerts();
            case LOCATION_RECOVERED_AFTER_SYNC -> pref.isOfflineSyncAlerts();
            case MEMBER_EXTENDED_OFFLINE -> pref.isExtendedOfflineAlerts();
        };
    }
}
