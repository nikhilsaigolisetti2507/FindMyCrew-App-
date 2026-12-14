package com.findmycrew.service;

import com.findmycrew.dto.ChatMessageDeliveryStatus;
import com.findmycrew.dto.ChatRoomSummaryDto;
import com.findmycrew.dto.RoomChatHistoryResponseDto;
import com.findmycrew.dto.RoomChatMessageDto;
import com.findmycrew.dto.RoomChatReadAckDto;
import com.findmycrew.dto.SendRoomMessageRequest;
import com.findmycrew.exception.BadRequestException;
import com.findmycrew.exception.ResourceNotFoundException;
import com.findmycrew.model.MembershipStatus;
import com.findmycrew.model.Room;
import com.findmycrew.model.RoomChatReadState;
import com.findmycrew.model.RoomMember;
import com.findmycrew.model.RoomMessage;
import com.findmycrew.model.RoomMessageType;
import com.findmycrew.model.User;
import com.findmycrew.model.UserLatestLocation;
import com.findmycrew.repository.RoomChatReadStateRepository;
import com.findmycrew.repository.RoomMemberRepository;
import com.findmycrew.repository.RoomMessageRepository;
import com.findmycrew.repository.UserLatestLocationRepository;
import com.findmycrew.repository.UserRepository;
import com.findmycrew.websocket.RoomChatEventPublisher;
import com.findmycrew.websocket.WebSocketSessionRegistry;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Service
public class RoomChatService {

    private static final Logger log = LoggerFactory.getLogger(RoomChatService.class);
    private static final int DEFAULT_HISTORY_LIMIT = 30;
    private static final int MAX_HISTORY_LIMIT = 100;
    private static final int MAX_MESSAGE_LENGTH = 2000;
    private static final Pattern CONTROL_CHARS_PATTERN =
        Pattern.compile("[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]");

    private final RoomMessageRepository messageRepository;
    private final RoomChatReadStateRepository readStateRepository;
    private final RoomMemberRepository roomMemberRepository;
    private final UserRepository userRepository;
    private final UserLatestLocationRepository latestLocationRepository;
    private final RoomService roomService;
    private final WebSocketSessionRegistry sessionRegistry;
    private final RoomChatEventPublisher eventPublisher;
    private final RoomActivityService roomActivityService;

    public RoomChatService(
        RoomMessageRepository messageRepository,
        RoomChatReadStateRepository readStateRepository,
        RoomMemberRepository roomMemberRepository,
        UserRepository userRepository,
        UserLatestLocationRepository latestLocationRepository,
        RoomService roomService,
        WebSocketSessionRegistry sessionRegistry,
        RoomChatEventPublisher eventPublisher,
        RoomActivityService roomActivityService
    ) {
        this.messageRepository = messageRepository;
        this.readStateRepository = readStateRepository;
        this.roomMemberRepository = roomMemberRepository;
        this.userRepository = userRepository;
        this.latestLocationRepository = latestLocationRepository;
        this.roomService = roomService;
        this.sessionRegistry = sessionRegistry;
        this.eventPublisher = eventPublisher;
        this.roomActivityService = roomActivityService;
    }

    @Transactional(readOnly = true)
    public List<ChatRoomSummaryDto> getChatRoomsForUser(UUID userId) {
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

        List<RoomMember> allMembers = roomMemberRepository.findAllByRoomIdsAndStatusWithUser(
            roomIds,
            MembershipStatus.ACTIVE
        );
        Map<UUID, List<RoomMember>> membersByRoom = allMembers.stream()
            .collect(Collectors.groupingBy(rm -> rm.getRoom().getId()));

        Set<UUID> allMemberUserIds = allMembers.stream()
            .map(rm -> rm.getUser().getId())
            .collect(Collectors.toSet());
        Map<UUID, UserLatestLocation> latestLocByUserId = allMemberUserIds.isEmpty()
            ? Map.of()
            : latestLocationRepository.findAllByUserIdsWithUser(allMemberUserIds)
                .stream()
                .collect(Collectors.toMap(l -> l.getUser().getId(), l -> l, (a, b) -> a));

        Map<UUID, RoomMessage> lastMessageByRoom = new HashMap<>();
        for (RoomMessage msg : messageRepository.findLatestMessagesByRoomIds(roomIds)) {
            lastMessageByRoom.merge(
                msg.getRoom().getId(),
                msg,
                (existing, incoming) ->
                    incoming.getMessageSeq() >= existing.getMessageSeq() ? incoming : existing
            );
        }

        Map<UUID, RoomChatReadState> readStateByRoom = readStateRepository
            .findAllByUserIdAndRoomIdIn(userId, roomIds)
            .stream()
            .collect(Collectors.toMap(rs -> rs.getRoom().getId(), rs -> rs, (a, b) -> a));

        Map<UUID, Long> otherMaxReadSeqByRoom = new HashMap<>();
        for (Object[] row : readStateRepository.findMaxReadSeqByOtherMembersForRooms(roomIds, userId)) {
            if (row[0] != null && row[1] != null) {
                otherMaxReadSeqByRoom.put((UUID) row[0], ((Number) row[1]).longValue());
            }
        }

        Map<UUID, Long> unreadByRoom = new HashMap<>();
        for (Object[] row : messageRepository.countUnreadByRoomIds(userId, roomIds)) {
            if (row[0] != null && row[1] != null) {
                unreadByRoom.put((UUID) row[0], ((Number) row[1]).longValue());
            }
        }

        List<ChatRoomSummaryDto> summaries = new ArrayList<>(memberships.size());
        for (RoomMember membership : memberships) {
            Room room = membership.getRoom();
            UUID roomId = room.getId();
            List<RoomMember> roomMembers = membersByRoom.getOrDefault(roomId, List.of());

            int memberCount = Math.max(1, roomMembers.size());
            int sharingCount = 0;
            int onlineCount = 0;
            for (RoomMember rm : roomMembers) {
                UUID memberUid = rm.getUser().getId();
                UserLatestLocation loc = latestLocByUserId.get(memberUid);
                boolean sharingLive = loc != null && loc.isSharingEnabled() && rm.isLocationShared();
                if (sharingLive) {
                    sharingCount += 1;
                }
                if (sessionRegistry.isUserConnected(memberUid) || sharingLive) {
                    onlineCount += 1;
                }
            }

            RoomMessage lastMessage = lastMessageByRoom.get(roomId);
            RoomChatMessageDto lastMessageDto = null;
            if (lastMessage != null) {
                ChatMessageDeliveryStatus status = ChatMessageDeliveryStatus.SENT;
                if (lastMessage.getSender().getId().equals(userId)) {
                    boolean anyOtherOnline = isAnyOtherMemberOnline(roomMembers, userId);
                    long otherReadSeq = otherMaxReadSeqByRoom.getOrDefault(roomId, 0L);
                    status = resolveSenderDeliveryStatus(lastMessage.getMessageSeq(), otherReadSeq, anyOtherOnline);
                } else {
                    status = ChatMessageDeliveryStatus.READ;
                }
                lastMessageDto = RoomChatMessageDto.from(lastMessage, status);
            }

            long unreadCount = unreadByRoom.getOrDefault(roomId, 0L);
            RoomChatReadState readState = readStateByRoom.get(roomId);
            long lastReadSeq = readState != null ? readState.getLastReadSeq() : 0L;

            Instant latestActivityAt = lastMessage != null
                ? lastMessage.getCreatedAt()
                : (room.getUpdatedAt() != null ? room.getUpdatedAt() : room.getCreatedAt());

            summaries.add(
                new ChatRoomSummaryDto(
                    roomId.toString(),
                    room.getRoomName(),
                    room.getDescription() != null ? room.getDescription() : "",
                    room.getIconName(),
                    room.getAccentColor(),
                    membership.getRole().name(),
                    memberCount,
                    sharingCount,
                    onlineCount,
                    lastMessageDto,
                    unreadCount,
                    lastReadSeq,
                    latestActivityAt
                )
            );
        }

        summaries.sort(
            Comparator.comparing(
                ChatRoomSummaryDto::latestActivityAt,
                Comparator.nullsLast(Comparator.reverseOrder())
            )
        );
        return summaries;
    }

    @Transactional(readOnly = true)
    public RoomChatHistoryResponseDto getRoomMessages(
        UUID roomId,
        UUID userId,
        Long beforeSeq,
        int limit
    ) {
        roomService.requireActiveRoom(roomId);
        roomService.requireActiveMembership(roomId, userId);

        int safeLimit = limit <= 0
            ? DEFAULT_HISTORY_LIMIT
            : Math.min(limit, MAX_HISTORY_LIMIT);

        PageRequest pageable = PageRequest.of(0, safeLimit + 1);
        List<RoomMessage> fetched = (beforeSeq != null && beforeSeq > 0L)
            ? messageRepository.findHistoryBeforeSeq(roomId, beforeSeq, pageable)
            : messageRepository.findHistoryLatest(roomId, pageable);

        boolean hasMore = fetched.size() > safeLimit;
        List<RoomMessage> pageSlice = hasMore
            ? new ArrayList<>(fetched.subList(0, safeLimit))
            : new ArrayList<>(fetched);
        Collections.reverse(pageSlice);

        long otherMaxReadSeq = readStateRepository.findMaxReadSeqByOtherMembers(roomId, userId);
        List<RoomMember> activeMembers = roomMemberRepository.findAllByRoomIdAndStatusWithUser(
            roomId,
            MembershipStatus.ACTIVE
        );
        boolean anyOtherOnline = isAnyOtherMemberOnline(activeMembers, userId);

        List<RoomChatMessageDto> dtos = pageSlice.stream()
            .map(msg -> {
                ChatMessageDeliveryStatus status = msg.getSender().getId().equals(userId)
                    ? resolveSenderDeliveryStatus(msg.getMessageSeq(), otherMaxReadSeq, anyOtherOnline)
                    : ChatMessageDeliveryStatus.READ;
                return RoomChatMessageDto.from(msg, status);
            })
            .toList();

        Long nextCursorSeq = (hasMore && !pageSlice.isEmpty())
            ? pageSlice.get(0).getMessageSeq()
            : null;

        long lastReadSeq = readStateRepository.findByRoomIdAndUserId(roomId, userId)
            .map(RoomChatReadState::getLastReadSeq)
            .orElse(0L);
        long unreadCount = messageRepository.countUnreadForRoom(roomId, userId, lastReadSeq);

        return new RoomChatHistoryResponseDto(
            roomId.toString(),
            dtos,
            hasMore,
            nextCursorSeq,
            unreadCount,
            lastReadSeq
        );
    }

    @Transactional
    public RoomChatMessageDto sendMessage(
        UUID roomId,
        UUID senderId,
        SendRoomMessageRequest request
    ) {
        Room room = roomService.requireActiveRoom(roomId);
        roomService.requireActiveMembership(roomId, senderId);
        User sender = userRepository.findById(senderId)
            .orElseThrow(() -> new ResourceNotFoundException("USER_NOT_FOUND", "User account not found."));

        RoomMessageType resolvedType = resolveIncomingMessageType(
            request != null ? request.messageType() : null
        );
        String cleanContent;
        String cleanMediaUrl = null;
        Double pinLat = null;
        Double pinLng = null;
        Double pinAccuracy = null;
        String cleanPlaceLabel = null;

        if (resolvedType == RoomMessageType.IMAGE) {
            cleanMediaUrl = sanitizeMediaUrl(request != null ? request.mediaUrl() : null);
            cleanContent = sanitizeOptionalContent(
                request != null ? request.content() : null,
                "Shared a photo"
            );
        } else if (resolvedType == RoomMessageType.LOCATION_PIN) {
            Double rawLat = request != null ? request.latitude() : null;
            Double rawLng = request != null ? request.longitude() : null;
            if (rawLat == null || !Double.isFinite(rawLat) || rawLat < -90.0 || rawLat > 90.0) {
                throw new BadRequestException("INVALID_LOCATION", "Valid latitude is required for location pins.");
            }
            if (rawLng == null || !Double.isFinite(rawLng) || rawLng < -180.0 || rawLng > 180.0) {
                throw new BadRequestException("INVALID_LOCATION", "Valid longitude is required for location pins.");
            }
            pinLat = rawLat;
            pinLng = rawLng;
            Double rawAcc = request != null ? request.locationAccuracy() : null;
            if (rawAcc != null) {
                if (!Double.isFinite(rawAcc) || rawAcc < 0.0) {
                    throw new BadRequestException("INVALID_LOCATION", "Pin accuracy must be non-negative.");
                }
                pinAccuracy = rawAcc;
            }
            cleanPlaceLabel = sanitizeOptionalLabel(
                request != null ? request.placeLabel() : null,
                "Shared live pin"
            );
            cleanContent = sanitizeOptionalContent(
                request != null ? request.content() : null,
                cleanPlaceLabel
            );
        } else {
            cleanContent = sanitizeContent(request != null ? request.content() : null);
        }

        String clientMsgId = normalizeClientMessageId(
            request != null ? request.clientMessageId() : null
        );

        if (clientMsgId != null) {
            Optional<RoomMessage> existingOpt = messageRepository
                .findByRoomIdAndSenderIdAndClientMessageId(roomId, senderId, clientMsgId);
            if (existingOpt.isPresent()) {
                RoomMessage existing = existingOpt.get();
                long otherMaxReadSeq = readStateRepository.findMaxReadSeqByOtherMembers(roomId, senderId);
                List<RoomMember> activeMembers = roomMemberRepository.findAllByRoomIdAndStatusWithUser(
                    roomId,
                    MembershipStatus.ACTIVE
                );
                ChatMessageDeliveryStatus status = resolveSenderDeliveryStatus(
                    existing.getMessageSeq(),
                    otherMaxReadSeq,
                    isAnyOtherMemberOnline(activeMembers, senderId)
                );
                return RoomChatMessageDto.from(existing, status);
            }
        }

        Instant now = Instant.now();
        long seq = messageRepository.nextMessageSeq();

        RoomMessage entity = new RoomMessage();
        entity.setRoom(room);
        entity.setSender(sender);
        entity.setMessageSeq(seq);
        entity.setMessageType(resolvedType);
        entity.setContent(cleanContent);
        entity.setMediaUrl(cleanMediaUrl);
        entity.setLatitude(pinLat);
        entity.setLongitude(pinLng);
        entity.setLocationAccuracy(pinAccuracy);
        entity.setPlaceLabel(cleanPlaceLabel);
        entity.setClientMessageId(clientMsgId);
        entity.setCreatedAt(now);

        RoomMessage saved;
        try {
            saved = messageRepository.saveAndFlush(entity);
        } catch (DataIntegrityViolationException ex) {
            if (clientMsgId != null) {
                Optional<RoomMessage> raced = messageRepository
                    .findByRoomIdAndSenderIdAndClientMessageId(roomId, senderId, clientMsgId);
                if (raced.isPresent()) {
                    return RoomChatMessageDto.from(raced.get(), ChatMessageDeliveryStatus.SENT);
                }
            }
            throw ex;
        }

        userRepository.touchLastActiveAt(senderId, now);
        upsertReadState(room, sender, saved.getMessageSeq(), saved.getId(), now);

        if (resolvedType == RoomMessageType.LOCATION_PIN) {
            roomActivityService.recordEvent(
                room,
                sender,
                "MEETUP_PIN_DROPPED",
                sender.getFullName() + " dropped a pin at " + cleanPlaceLabel,
                cleanContent,
                cleanPlaceLabel,
                pinAccuracy
            );
        }

        List<RoomMember> activeMembers = roomMemberRepository.findAllByRoomIdAndStatusWithUser(
            roomId,
            MembershipStatus.ACTIVE
        );
        boolean anyOtherOnline = isAnyOtherMemberOnline(activeMembers, senderId);
        ChatMessageDeliveryStatus initialStatus = anyOtherOnline
            ? ChatMessageDeliveryStatus.DELIVERED
            : ChatMessageDeliveryStatus.SENT;

        RoomChatMessageDto dto = RoomChatMessageDto.from(saved, initialStatus);
        publishAfterCommit(() -> eventPublisher.publishChatMessage(roomId, dto));
        log.debug("Persisted room chat message id={} roomId={} senderId={} seq={}", saved.getId(), roomId, senderId, seq);
        return dto;
    }

    @Transactional
    public RoomChatReadAckDto markRoomAsRead(UUID roomId, UUID userId, Long upToSeq) {
        Room room = roomService.requireActiveRoom(roomId);
        roomService.requireActiveMembership(roomId, userId);
        User user = userRepository.findById(userId)
            .orElseThrow(() -> new ResourceNotFoundException("USER_NOT_FOUND", "User account not found."));

        long topSeq = messageRepository.findTopMessageSeqByRoomId(roomId);
        long targetSeq = (upToSeq != null && upToSeq > 0L)
            ? Math.min(upToSeq, topSeq)
            : topSeq;

        Instant now = Instant.now();
        UUID latestMessageId = messageRepository.findLatestMessageForRoom(roomId, PageRequest.of(0, 1))
            .stream()
            .findFirst()
            .map(RoomMessage::getId)
            .orElse(null);

        RoomChatReadState state = upsertReadState(room, user, targetSeq, latestMessageId, now);
        userRepository.touchLastActiveAt(userId, now);

        long remainingUnread = messageRepository.countUnreadForRoom(
            roomId,
            userId,
            state.getLastReadSeq()
        );
        RoomChatReadAckDto ack = new RoomChatReadAckDto(
            roomId.toString(),
            userId.toString(),
            state.getLastReadSeq(),
            remainingUnread,
            now
        );
        publishAfterCommit(() -> eventPublisher.publishReadAck(roomId, ack));
        return ack;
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

    @Transactional
    public void initializeMemberReadBaseline(Room room, User user) {
        if (room == null || user == null) {
            return;
        }
        long currentTopSeq = messageRepository.findTopMessageSeqByRoomId(room.getId());
        Instant now = Instant.now();
        upsertReadState(room, user, currentTopSeq, null, now);
    }

    @Transactional
    public void clearUserReadStateForRoom(UUID roomId, UUID userId) {
        if (roomId != null && userId != null) {
            readStateRepository.deleteByRoomIdAndUserId(roomId, userId);
        }
    }

    private RoomChatReadState upsertReadState(
        Room room,
        User user,
        long targetSeq,
        UUID lastReadMessageId,
        Instant now
    ) {
        RoomChatReadState state = readStateRepository
            .findByRoomIdAndUserId(room.getId(), user.getId())
            .orElseGet(() -> {
                RoomChatReadState created = new RoomChatReadState();
                created.setRoom(room);
                created.setUser(user);
                created.setLastReadSeq(0L);
                created.setLastReadAt(now);
                return created;
            });

        if (targetSeq > state.getLastReadSeq()) {
            state.setLastReadSeq(targetSeq);
            if (lastReadMessageId != null) {
                state.setLastReadMessageId(lastReadMessageId);
            }
            state.setLastReadAt(now);
        }
        return readStateRepository.save(state);
    }

    private boolean isAnyOtherMemberOnline(List<RoomMember> activeMembers, UUID excludeUserId) {
        for (RoomMember member : activeMembers) {
            UUID uid = member.getUser().getId();
            if (!uid.equals(excludeUserId) && sessionRegistry.isUserConnected(uid)) {
                return true;
            }
        }
        return false;
    }

    private ChatMessageDeliveryStatus resolveSenderDeliveryStatus(
        long messageSeq,
        long otherMaxReadSeq,
        boolean anyOtherOnline
    ) {
        if (messageSeq > 0L && otherMaxReadSeq >= messageSeq) {
            return ChatMessageDeliveryStatus.READ;
        }
        if (anyOtherOnline) {
            return ChatMessageDeliveryStatus.DELIVERED;
        }
        return ChatMessageDeliveryStatus.SENT;
    }

    static String sanitizeContent(String raw) {
        if (raw == null) {
            throw new BadRequestException("VALIDATION_ERROR", "Message content cannot be blank.");
        }
        String normalized = raw
            .replace("\r\n", "\n")
            .replace('\r', '\n');
        String stripped = CONTROL_CHARS_PATTERN.matcher(normalized).replaceAll("");
        String clean = stripped.trim();
        if (clean.isEmpty()) {
            throw new BadRequestException("VALIDATION_ERROR", "Message content cannot be blank.");
        }
        if (clean.length() > MAX_MESSAGE_LENGTH) {
            throw new BadRequestException(
                "VALIDATION_ERROR",
                "Message cannot exceed " + MAX_MESSAGE_LENGTH + " characters."
            );
        }
        return clean;
    }

    private RoomMessageType resolveIncomingMessageType(String rawType) {
        if (rawType == null || rawType.isBlank()) {
            return RoomMessageType.TEXT;
        }
        String normalized = rawType.trim().toUpperCase();
        return switch (normalized) {
            case "TEXT" -> RoomMessageType.TEXT;
            case "IMAGE" -> RoomMessageType.IMAGE;
            case "LOCATION_PIN" -> RoomMessageType.LOCATION_PIN;
            default -> throw new BadRequestException(
                "VALIDATION_ERROR",
                "Unsupported message type: " + normalized
            );
        };
    }

    private String sanitizeOptionalContent(String raw, String fallback) {
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        String normalized = raw.replace("\r\n", "\n").replace('\r', '\n');
        String clean = CONTROL_CHARS_PATTERN.matcher(normalized).replaceAll("").trim();
        if (clean.isEmpty()) {
            return fallback;
        }
        if (clean.length() > MAX_MESSAGE_LENGTH) {
            throw new BadRequestException(
                "VALIDATION_ERROR",
                "Message cannot exceed " + MAX_MESSAGE_LENGTH + " characters."
            );
        }
        return clean;
    }

    private String sanitizeOptionalLabel(String raw, String fallback) {
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        String clean = CONTROL_CHARS_PATTERN.matcher(raw).replaceAll(" ").trim();
        if (clean.isEmpty()) {
            return fallback;
        }
        return clean.length() > 160 ? clean.substring(0, 160) : clean;
    }

    private String sanitizeMediaUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank()) {
            throw new BadRequestException("VALIDATION_ERROR", "Image attachment URL is required.");
        }
        String trimmed = rawUrl.trim();
        String lower = trimmed.toLowerCase();
        boolean isHttpsOrHttp = lower.startsWith("https://") || lower.startsWith("http://");
        boolean isSafeDataImage = lower.startsWith("data:image/png;base64,")
            || lower.startsWith("data:image/jpeg;base64,")
            || lower.startsWith("data:image/jpg;base64,")
            || lower.startsWith("data:image/webp;base64,")
            || lower.startsWith("data:image/gif;base64,");
        if (!isHttpsOrHttp && !isSafeDataImage) {
            throw new BadRequestException(
                "VALIDATION_ERROR",
                "Photo attachment must use an HTTPS/HTTP image URL or PNG/JPEG/WEBP/GIF data URI."
            );
        }
        return trimmed;
    }

    private String normalizeClientMessageId(String raw) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        return trimmed.length() > 64 ? trimmed.substring(0, 64) : trimmed;
    }
}
