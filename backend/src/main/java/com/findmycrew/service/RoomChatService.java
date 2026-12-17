package com.findmycrew.service;

import com.findmycrew.dto.ChatMessageDeliveryStatus;
import com.findmycrew.dto.ChatRoomSummaryDto;
import com.findmycrew.dto.MessageReceiptRecipientDto;
import com.findmycrew.dto.RoomChatClearDto;
import com.findmycrew.dto.RoomChatDeleteDto;
import com.findmycrew.dto.RoomChatDeliveryAckDto;
import com.findmycrew.dto.RoomChatHistoryResponseDto;
import com.findmycrew.dto.RoomChatMessageDto;
import com.findmycrew.dto.RoomChatReadAckDto;
import com.findmycrew.dto.RoomMessageDeleteScope;
import com.findmycrew.dto.RoomMessageInfoDto;
import com.findmycrew.dto.SendRoomMessageRequest;
import com.findmycrew.dto.UserDto;
import com.findmycrew.exception.BadRequestException;
import com.findmycrew.exception.ForbiddenException;
import com.findmycrew.exception.ResourceNotFoundException;
import com.findmycrew.model.MembershipStatus;
import com.findmycrew.model.Room;
import com.findmycrew.model.RoomChatReadState;
import com.findmycrew.model.RoomMember;
import com.findmycrew.model.RoomMessage;
import com.findmycrew.model.RoomMessageHidden;
import com.findmycrew.model.RoomMessageReceipt;
import com.findmycrew.model.RoomMessageType;
import com.findmycrew.model.User;
import com.findmycrew.model.UserLatestLocation;
import com.findmycrew.repository.RoomChatReadStateRepository;
import com.findmycrew.repository.RoomMemberRepository;
import com.findmycrew.repository.RoomMessageHiddenRepository;
import com.findmycrew.repository.RoomMessageReceiptRepository;
import com.findmycrew.repository.RoomMessageRepository;
import com.findmycrew.repository.UserLatestLocationRepository;
import com.findmycrew.repository.UserRepository;
import com.findmycrew.websocket.RoomChatEventPublisher;
import com.findmycrew.websocket.WebSocketSessionRegistry;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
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
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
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
    private static final String DELETED_MESSAGE_PLACEHOLDER = "This message was deleted";
    private static final Pattern CONTROL_CHARS_PATTERN =
        Pattern.compile("[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]");

    private final RoomMessageRepository messageRepository;
    private final RoomMessageReceiptRepository receiptRepository;
    private final RoomMessageHiddenRepository hiddenRepository;
    private final RoomChatReadStateRepository readStateRepository;
    private final RoomMemberRepository roomMemberRepository;
    private final UserRepository userRepository;
    private final UserLatestLocationRepository latestLocationRepository;
    private final RoomService roomService;
    private final WebSocketSessionRegistry sessionRegistry;
    private final RoomChatEventPublisher eventPublisher;
    private final RoomActivityService roomActivityService;
    private RoomDestinationService roomDestinationService;
    private NotificationService notificationService;

    @Autowired(required = false)
    public void setRoomDestinationService(@Lazy RoomDestinationService roomDestinationService) {
        this.roomDestinationService = roomDestinationService;
    }

    @Autowired(required = false)
    public void setNotificationService(@Lazy NotificationService notificationService) {
        this.notificationService = notificationService;
    }

    public RoomChatService(
        RoomMessageRepository messageRepository,
        RoomMessageReceiptRepository receiptRepository,
        RoomMessageHiddenRepository hiddenRepository,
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
        this.receiptRepository = receiptRepository;
        this.hiddenRepository = hiddenRepository;
        this.readStateRepository = readStateRepository;
        this.roomMemberRepository = roomMemberRepository;
        this.userRepository = userRepository;
        this.latestLocationRepository = latestLocationRepository;
        this.roomService = roomService;
        this.sessionRegistry = sessionRegistry;
        this.eventPublisher = eventPublisher;
        this.roomActivityService = roomActivityService;
    }

    @Transactional
    public List<ChatRoomSummaryDto> getChatRoomsForUser(UUID userId) {
        List<RoomMember> memberships = roomMemberRepository.findAllByUserIdAndStatusWithRoom(
            userId,
            MembershipStatus.ACTIVE
        );
        if (memberships.isEmpty()) {
            return List.of();
        }

        // Fetching chat rooms means messages in these rooms reached the recipient device -> mark DELIVERED (not READ)
        markDeliveredForMembershipsInternal(userId, memberships, null);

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
        for (RoomMessage msg : messageRepository.findVisibleLatestMessagesByRoomIds(roomIds, userId)) {
            lastMessageByRoom.merge(
                msg.getRoom().getId(),
                msg,
                (existing, incoming) ->
                    incoming.getMessageSeq() >= existing.getMessageSeq() ? incoming : existing
            );
        }

        List<UUID> senderLastMsgIds = lastMessageByRoom.values().stream()
            .filter(m -> m.getSender().getId().equals(userId))
            .map(RoomMessage::getId)
            .toList();
        Map<UUID, List<RoomMessageReceipt>> receiptsByMessageId = loadReceiptsMap(senderLastMsgIds);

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
                ChatMessageDeliveryStatus status;
                if (lastMessage.getSender().getId().equals(userId)) {
                    long otherReadSeq = otherMaxReadSeqByRoom.getOrDefault(roomId, 0L);
                    status = resolveSenderDeliveryStatus(
                        lastMessage.getMessageSeq(),
                        otherReadSeq,
                        receiptsByMessageId.getOrDefault(lastMessage.getId(), List.of())
                    );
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

    @Transactional
    public RoomChatHistoryResponseDto getRoomMessages(
        UUID roomId,
        UUID userId,
        Long beforeSeq,
        int limit
    ) {
        roomService.requireActiveRoom(roomId);
        RoomMember membership = roomService.requireActiveMembership(roomId, userId);

        // Reaching conversation history marks pending messages DELIVERED (does NOT mark READ)
        markDeliveredForMembershipsInternal(userId, List.of(membership), null);

        int safeLimit = limit <= 0
            ? DEFAULT_HISTORY_LIMIT
            : Math.min(limit, MAX_HISTORY_LIMIT);

        PageRequest pageable = PageRequest.of(0, safeLimit + 1);
        List<RoomMessage> fetched = (beforeSeq != null && beforeSeq > 0L)
            ? messageRepository.findVisibleHistoryBeforeSeq(roomId, userId, beforeSeq, pageable)
            : messageRepository.findVisibleHistoryLatest(roomId, userId, pageable);

        boolean hasMore = fetched.size() > safeLimit;
        List<RoomMessage> pageSlice = hasMore
            ? new ArrayList<>(fetched.subList(0, safeLimit))
            : new ArrayList<>(fetched);
        Collections.reverse(pageSlice);

        long otherMaxReadSeq = readStateRepository.findMaxReadSeqByOtherMembers(roomId, userId);
        List<UUID> senderMessageIds = pageSlice.stream()
            .filter(m -> m.getSender().getId().equals(userId))
            .map(RoomMessage::getId)
            .toList();
        Map<UUID, List<RoomMessageReceipt>> receiptsByMessageId = loadReceiptsMap(senderMessageIds);

        List<RoomChatMessageDto> dtos = pageSlice.stream()
            .map(msg -> {
                ChatMessageDeliveryStatus status = msg.getSender().getId().equals(userId)
                    ? resolveSenderDeliveryStatus(
                        msg.getMessageSeq(),
                        otherMaxReadSeq,
                        receiptsByMessageId.getOrDefault(msg.getId(), List.of())
                    )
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
        String cleanThumbnailUrl = null;
        Integer cleanMediaWidth = null;
        Integer cleanMediaHeight = null;
        Long cleanMediaSizeBytes = null;
        Double pinLat = null;
        Double pinLng = null;
        Double pinAccuracy = null;
        String cleanPlaceLabel = null;

        if (resolvedType == RoomMessageType.IMAGE) {
            cleanMediaUrl = sanitizeMediaUrl(request != null ? request.mediaUrl() : null);
            String rawThumb = request != null ? request.thumbnailUrl() : null;
            if (rawThumb != null && !rawThumb.isBlank()) {
                cleanThumbnailUrl = sanitizeMediaUrl(rawThumb);
            }
            if (request != null && request.mediaWidth() != null && request.mediaWidth() > 0) {
                cleanMediaWidth = request.mediaWidth();
            }
            if (request != null && request.mediaHeight() != null && request.mediaHeight() > 0) {
                cleanMediaHeight = request.mediaHeight();
            }
            if (request != null && request.mediaSizeBytes() != null && request.mediaSizeBytes() > 0) {
                cleanMediaSizeBytes = request.mediaSizeBytes();
            }
            cleanContent = sanitizeOptionalContent(
                request != null ? request.content() : null,
                "Shared a photo"
            );
        } else if (resolvedType == RoomMessageType.LOCATION_PIN || resolvedType == RoomMessageType.DESTINATION) {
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
            String fallbackLabel = resolvedType == RoomMessageType.DESTINATION
                ? "Shared destination"
                : "Shared live pin";
            cleanPlaceLabel = sanitizeOptionalLabel(
                request != null ? request.placeLabel() : null,
                fallbackLabel
            );
            cleanContent = sanitizeOptionalContent(
                request != null ? request.content() : null,
                cleanPlaceLabel
            );
        } else {
            cleanContent = sanitizeContent(request != null ? request.content() : null);
        }

        RoomMessage replyTarget = resolveReplyTarget(
            roomId,
            senderId,
            request != null ? request.replyToMessageId() : null
        );

        String clientMsgId = normalizeClientMessageId(
            request != null ? request.clientMessageId() : null
        );

        if (clientMsgId != null) {
            Optional<RoomMessage> existingOpt = messageRepository
                .findByRoomIdAndSenderIdAndClientMessageId(roomId, senderId, clientMsgId);
            if (existingOpt.isPresent()) {
                RoomMessage existing = existingOpt.get();
                long otherMaxReadSeq = readStateRepository.findMaxReadSeqByOtherMembers(roomId, senderId);
                List<RoomMessageReceipt> existingReceipts = receiptRepository.findAllByMessageIdWithRecipient(existing.getId());
                ChatMessageDeliveryStatus status = resolveSenderDeliveryStatus(
                    existing.getMessageSeq(),
                    otherMaxReadSeq,
                    existingReceipts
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
        entity.setThumbnailUrl(cleanThumbnailUrl);
        entity.setMediaWidth(cleanMediaWidth);
        entity.setMediaHeight(cleanMediaHeight);
        entity.setMediaSizeBytes(cleanMediaSizeBytes);
        entity.setLatitude(pinLat);
        entity.setLongitude(pinLng);
        entity.setLocationAccuracy(pinAccuracy);
        entity.setPlaceLabel(cleanPlaceLabel);
        entity.setClientMessageId(clientMsgId);
        if (replyTarget != null) {
            entity.setReplyToMessageId(replyTarget.getId());
            entity.setReplyToSenderId(replyTarget.getSender().getId());
            entity.setReplyToSenderName(replyTarget.getSender().getFullName());
            entity.setReplyToMessageType(
                replyTarget.isDeletedForEveryone()
                    ? RoomMessageType.TEXT.name()
                    : replyTarget.getMessageType().name()
            );
            entity.setReplyToPreview(buildReplyPreview(replyTarget));
        }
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

        List<RoomMember> activeMembers = roomMemberRepository.findAllByRoomIdAndStatusWithUser(
            roomId,
            MembershipStatus.ACTIVE
        );
        List<RoomMessageReceipt> createdReceipts = new ArrayList<>();
        boolean anyDeliveredOnSend = false;
        for (RoomMember member : activeMembers) {
            User recipient = member.getUser();
            if (recipient.getId().equals(senderId)) {
                continue;
            }
            boolean connected = sessionRegistry.isUserConnected(recipient.getId());
            RoomMessageReceipt receipt = new RoomMessageReceipt();
            receipt.setMessage(saved);
            receipt.setRoomId(roomId);
            receipt.setRecipient(recipient);
            if (connected) {
                receipt.setDeliveredAt(now);
                anyDeliveredOnSend = true;
            }
            createdReceipts.add(receipt);
        }
        if (!createdReceipts.isEmpty()) {
            receiptRepository.saveAll(createdReceipts);
        }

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
        } else if (resolvedType == RoomMessageType.DESTINATION) {
            if (roomDestinationService != null && pinLat != null && pinLng != null) {
                roomDestinationService.upsertFromChatMessage(
                    room,
                    sender,
                    saved.getId(),
                    cleanPlaceLabel,
                    cleanContent,
                    null,
                    pinLat,
                    pinLng
                );
            }
            roomActivityService.recordEvent(
                room,
                sender,
                "DESTINATION_SHARED",
                sender.getFullName() + " shared destination: " + cleanPlaceLabel,
                cleanContent,
                cleanPlaceLabel,
                pinAccuracy
            );
        }

        ChatMessageDeliveryStatus initialStatus = anyDeliveredOnSend
            ? ChatMessageDeliveryStatus.DELIVERED
            : ChatMessageDeliveryStatus.SENT;

        if (notificationService != null && saved.getMessageType() != RoomMessageType.SYSTEM) {
            notificationService.notifyRoomChatMessage(room, sender, saved, activeMembers);
        }

        RoomChatMessageDto dto = RoomChatMessageDto.from(saved, initialStatus);
        publishAfterCommit(() -> eventPublisher.publishChatMessage(roomId, dto));
        log.debug("Persisted room chat message id={} roomId={} senderId={} seq={}", saved.getId(), roomId, senderId, seq);
        return dto;
    }

    @Transactional
    public void markAllRoomsDeliveredForUser(UUID userId) {
        List<RoomMember> memberships = roomMemberRepository.findAllByUserIdAndStatusWithRoom(
            userId,
            MembershipStatus.ACTIVE
        );
        if (memberships.isEmpty()) {
            return;
        }
        markDeliveredForMembershipsInternal(userId, memberships, null);
    }

    @Transactional
    public RoomChatDeliveryAckDto markRoomAsDelivered(UUID roomId, UUID userId, Long upToSeq) {
        roomService.requireActiveRoom(roomId);
        RoomMember membership = roomService.requireActiveMembership(roomId, userId);
        List<RoomChatDeliveryAckDto> acks = markDeliveredForMembershipsInternal(
            userId,
            List.of(membership),
            upToSeq
        );
        if (!acks.isEmpty()) {
            return acks.get(0);
        }
        return new RoomChatDeliveryAckDto(
            roomId.toString(),
            userId.toString(),
            upToSeq != null ? upToSeq : 0L,
            List.of(),
            Instant.now()
        );
    }

    private List<RoomChatDeliveryAckDto> markDeliveredForMembershipsInternal(
        UUID userId,
        List<RoomMember> memberships,
        Long upToSeqFilter
    ) {
        if (memberships == null || memberships.isEmpty()) {
            return List.of();
        }
        User recipientUser = userRepository.findById(userId).orElse(null);
        if (recipientUser == null) {
            return List.of();
        }

        List<UUID> roomIds = memberships.stream()
            .map(m -> m.getRoom().getId())
            .distinct()
            .toList();
        Instant now = Instant.now();

        Map<UUID, List<RoomMessageReceipt>> undeliveredByRoom = receiptRepository
            .findUndeliveredForUserInRooms(roomIds, userId)
            .stream()
            .collect(Collectors.groupingBy(RoomMessageReceipt::getRoomId));

        List<RoomChatDeliveryAckDto> publishedAcks = new ArrayList<>();
        for (RoomMember membership : memberships) {
            UUID roomId = membership.getRoom().getId();
            long topSeq = upToSeqFilter != null && upToSeqFilter > 0L
                ? Math.min(upToSeqFilter, messageRepository.findTopMessageSeqByRoomId(roomId))
                : messageRepository.findTopMessageSeqByRoomId(roomId);

            // Backfill legacy pre-V8 messages lacking receipt rows (only for messages after membership joinedAt)
            if (topSeq > 0L) {
                Instant joinedAt = membership.getJoinedAt() != null ? membership.getJoinedAt() : Instant.EPOCH;
                List<RoomMessage> missing = messageRepository.findMessagesMissingReceiptForRecipient(
                    roomId,
                    userId,
                    joinedAt,
                    topSeq
                );
                for (RoomMessage msg : missing) {
                    RoomMessageReceipt created = new RoomMessageReceipt();
                    created.setMessage(msg);
                    created.setRoomId(roomId);
                    created.setRecipient(recipientUser);
                    created.setDeliveredAt(now);
                    try {
                        RoomMessageReceipt savedReceipt = receiptRepository.saveAndFlush(created);
                        undeliveredByRoom.computeIfAbsent(roomId, ignored -> new ArrayList<>()).add(savedReceipt);
                    } catch (DataIntegrityViolationException ignoredDuplicate) {
                        // Prevent duplicate receipt errors under concurrent reconnect / fetch
                    }
                }
            }

            List<RoomMessageReceipt> candidates = undeliveredByRoom.getOrDefault(roomId, List.of());
            long maxDeliveredSeq = 0L;
            List<String> deliveredIds = new ArrayList<>();
            List<RoomMessageReceipt> toSave = new ArrayList<>();
            for (RoomMessageReceipt receipt : candidates) {
                long seq = receipt.getMessage().getMessageSeq();
                if (upToSeqFilter != null && upToSeqFilter > 0L && seq > upToSeqFilter) {
                    continue;
                }
                if (receipt.getDeliveredAt() == null) {
                    receipt.setDeliveredAt(now);
                    toSave.add(receipt);
                    deliveredIds.add(receipt.getMessage().getId().toString());
                    if (seq > maxDeliveredSeq) {
                        maxDeliveredSeq = seq;
                    }
                } else if (seq <= topSeq) {
                    deliveredIds.add(receipt.getMessage().getId().toString());
                    if (seq > maxDeliveredSeq) {
                        maxDeliveredSeq = seq;
                    }
                }
            }
            if (!toSave.isEmpty()) {
                receiptRepository.saveAll(toSave);
            }
            if (!deliveredIds.isEmpty()) {
                RoomChatDeliveryAckDto ack = new RoomChatDeliveryAckDto(
                    roomId.toString(),
                    userId.toString(),
                    maxDeliveredSeq,
                    deliveredIds,
                    now
                );
                publishedAcks.add(ack);
                publishAfterCommit(() -> eventPublisher.publishDeliveryAck(roomId, ack));
            }
        }
        return publishedAcks;
    }

    @Transactional
    public RoomChatReadAckDto markRoomAsRead(UUID roomId, UUID userId, Long upToSeq) {
        Room room = roomService.requireActiveRoom(roomId);
        RoomMember membership = roomService.requireActiveMembership(roomId, userId);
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

        List<String> newlyReadMessageIds = new ArrayList<>();
        if (targetSeq > 0L) {
            Instant joinedAt = membership.getJoinedAt() != null ? membership.getJoinedAt() : Instant.EPOCH;
            List<RoomMessage> missing = messageRepository.findMessagesMissingReceiptForRecipient(
                roomId,
                userId,
                joinedAt,
                targetSeq
            );
            for (RoomMessage msg : missing) {
                RoomMessageReceipt created = new RoomMessageReceipt();
                created.setMessage(msg);
                created.setRoomId(roomId);
                created.setRecipient(user);
                created.setDeliveredAt(now);
                created.setReadAt(now);
                try {
                    receiptRepository.saveAndFlush(created);
                    newlyReadMessageIds.add(msg.getId().toString());
                } catch (DataIntegrityViolationException ignoredDuplicate) {
                    // Concurrent thread inserted row; below query will update it cleanly
                }
            }

            List<RoomMessageReceipt> unreadReceipts = receiptRepository.findUnreadForUserInRoomUpToSeq(
                roomId,
                userId,
                targetSeq
            );
            for (RoomMessageReceipt receipt : unreadReceipts) {
                if (receipt.getDeliveredAt() == null) {
                    receipt.setDeliveredAt(now);
                }
                if (receipt.getReadAt() == null) {
                    receipt.setReadAt(now);
                    newlyReadMessageIds.add(receipt.getMessage().getId().toString());
                }
            }
            if (!unreadReceipts.isEmpty()) {
                receiptRepository.saveAll(unreadReceipts);
            }
        }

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
            now,
            newlyReadMessageIds
        );
        publishAfterCommit(() -> eventPublisher.publishReadAck(roomId, ack));
        return ack;
    }

    @Transactional(readOnly = true)
    public RoomMessageInfoDto getMessageInfo(UUID roomId, UUID messageId, UUID requesterId) {
        roomService.requireActiveRoom(roomId);
        roomService.requireActiveMembership(roomId, requesterId);

        RoomMessage message = messageRepository.findByIdAndRoomIdWithSenderAndRoom(messageId, roomId)
            .orElseThrow(() -> new ResourceNotFoundException("MESSAGE_NOT_FOUND", "Message not found."));

        if (hiddenRepository.existsByMessageIdAndUserId(messageId, requesterId)) {
            throw new ResourceNotFoundException("MESSAGE_NOT_FOUND", "Message not found.");
        }

        if (!message.getSender().getId().equals(requesterId)) {
            throw new ForbiddenException(
                "FORBIDDEN",
                "Only the original sender can inspect message delivery and read info."
            );
        }

        UUID senderId = message.getSender().getId();
        List<RoomMessageReceipt> receipts = receiptRepository.findAllByMessageIdWithRecipient(messageId);
        long otherMaxReadSeq = readStateRepository.findMaxReadSeqByOtherMembers(roomId, senderId);
        ChatMessageDeliveryStatus overallStatus = resolveSenderDeliveryStatus(
            message.getMessageSeq(),
            otherMaxReadSeq,
            receipts
        );

        List<MessageReceiptRecipientDto> readBy = new ArrayList<>();
        List<MessageReceiptRecipientDto> deliveredTo = new ArrayList<>();
        for (RoomMessageReceipt receipt : receipts) {
            User recipient = receipt.getRecipient();
            if (recipient.getId().equals(senderId)) {
                continue;
            }
            if (receipt.getReadAt() != null) {
                readBy.add(toRecipientDto(recipient, receipt));
            } else if (receipt.getDeliveredAt() != null) {
                deliveredTo.add(toRecipientDto(recipient, receipt));
            }
        }

        readBy.sort(Comparator.comparing(MessageReceiptRecipientDto::readAt).reversed());
        deliveredTo.sort(Comparator.comparing(MessageReceiptRecipientDto::deliveredAt).reversed());

        int totalRecipients = (int) receipts.stream()
            .filter(r -> !r.getRecipient().getId().equals(senderId))
            .count();

        boolean deleted = message.isDeletedForEveryone();
        return new RoomMessageInfoDto(
            message.getId().toString(),
            roomId.toString(),
            senderId.toString(),
            deleted ? "TEXT" : message.getMessageType().name(),
            deleted ? DELETED_MESSAGE_PLACEHOLDER : message.getContent(),
            deleted ? null : message.getMediaUrl(),
            deleted ? null : message.getPlaceLabel(),
            message.getCreatedAt(),
            deleted,
            message.getDeletedAt(),
            overallStatus.name(),
            readBy,
            deliveredTo,
            totalRecipients
        );
    }

    @Transactional
    public RoomChatDeleteDto deleteMessage(
        UUID roomId,
        UUID messageId,
        UUID actorUserId,
        RoomMessageDeleteScope scope
    ) {
        roomService.requireActiveRoom(roomId);
        roomService.requireActiveMembership(roomId, actorUserId);

        RoomMessage message = messageRepository.findByIdAndRoomIdWithSenderAndRoom(messageId, roomId)
            .orElseThrow(() -> new ResourceNotFoundException("MESSAGE_NOT_FOUND", "Message not found."));

        Instant now = Instant.now();
        if (scope == RoomMessageDeleteScope.EVERYONE) {
            if (!message.getSender().getId().equals(actorUserId)) {
                throw new ForbiddenException(
                    "FORBIDDEN",
                    "Only the original sender can delete a message for everyone."
                );
            }
            if (message.getMessageType() == RoomMessageType.SYSTEM) {
                throw new BadRequestException("INVALID_OPERATION", "System messages cannot be deleted for everyone.");
            }

            if (!message.isDeletedForEveryone()) {
                message.setDeletedForEveryone(true);
                message.setDeletedAt(now);
                message.setDeletedBy(actorUserId);
                message.setMessageType(RoomMessageType.TEXT);
                message.setContent(DELETED_MESSAGE_PLACEHOLDER);
                message.setMediaUrl(null);
                message.setLatitude(null);
                message.setLongitude(null);
                message.setLocationAccuracy(null);
                message.setPlaceLabel(null);
                message.setReplyToMessageId(null);
                message.setReplyToSenderId(null);
                message.setReplyToSenderName(null);
                message.setReplyToMessageType(null);
                message.setReplyToPreview(null);
                message = messageRepository.saveAndFlush(message);
            }

            long otherMaxReadSeq = readStateRepository.findMaxReadSeqByOtherMembers(roomId, actorUserId);
            List<RoomMessageReceipt> receipts = receiptRepository.findAllByMessageIdWithRecipient(messageId);
            ChatMessageDeliveryStatus status = resolveSenderDeliveryStatus(
                message.getMessageSeq(),
                otherMaxReadSeq,
                receipts
            );
            RoomChatMessageDto updatedDto = RoomChatMessageDto.from(message, status);
            RoomChatDeleteDto deletedDto = new RoomChatDeleteDto(
                roomId.toString(),
                messageId.toString(),
                actorUserId.toString(),
                RoomMessageDeleteScope.EVERYONE.name(),
                message.getDeletedAt() != null ? message.getDeletedAt() : now,
                updatedDto
            );
            publishAfterCommit(() -> eventPublisher.publishMessageDeleted(roomId, deletedDto));
            log.info("Message deleted for everyone id={} roomId={} by userId={}", messageId, roomId, actorUserId);
            return deletedDto;
        }

        // Delete for me: hide strictly for actorUserId
        if (!hiddenRepository.existsByMessageIdAndUserId(messageId, actorUserId)) {
            RoomMessageHidden hidden = new RoomMessageHidden();
            hidden.setMessageId(messageId);
            hidden.setUserId(actorUserId);
            hidden.setHiddenAt(now);
            try {
                hiddenRepository.saveAndFlush(hidden);
            } catch (DataIntegrityViolationException ignoredDuplicate) {
                // Idempotent delete-for-me under double tap
            }
        }
        return new RoomChatDeleteDto(
            roomId.toString(),
            messageId.toString(),
            actorUserId.toString(),
            RoomMessageDeleteScope.ME.name(),
            now,
            null
        );
    }

    /**
     * Clears/hides the conversation history strictly for the requesting user without affecting any other room member.
     */
    @Transactional
    public RoomChatClearDto clearRoomChat(UUID roomId, UUID userId) {
        Room room = roomService.requireActiveRoom(roomId);
        roomService.requireActiveMembership(roomId, userId);
        User user = userRepository.findById(userId)
            .orElseThrow(() -> new ResourceNotFoundException("USER_NOT_FOUND", "User account not found."));

        long topSeq = messageRepository.findTopMessageSeqByRoomId(roomId);
        Instant now = Instant.now();

        RoomChatReadState state = readStateRepository
            .findByRoomIdAndUserId(roomId, userId)
            .orElseGet(() -> {
                RoomChatReadState created = new RoomChatReadState();
                created.setRoom(room);
                created.setUser(user);
                created.setLastReadSeq(0L);
                created.setClearedBeforeSeq(0L);
                created.setLastReadAt(now);
                return created;
            });

        if (topSeq > state.getClearedBeforeSeq()) {
            state.setClearedBeforeSeq(topSeq);
        }
        if (topSeq > state.getLastReadSeq()) {
            state.setLastReadSeq(topSeq);
        }
        state.setLastReadAt(now);
        readStateRepository.saveAndFlush(state);

        log.info("Cleared room chat history for userId={} roomId={} upToSeq={}", userId, roomId, state.getClearedBeforeSeq());
        return new RoomChatClearDto(
            roomId.toString(),
            userId.toString(),
            state.getClearedBeforeSeq(),
            now
        );
    }

    private MessageReceiptRecipientDto toRecipientDto(User recipient, RoomMessageReceipt receipt) {
        UserDto userDto = UserDto.from(recipient);
        return new MessageReceiptRecipientDto(
            userDto.id(),
            userDto.fullName(),
            userDto.username(),
            userDto.avatarColor(),
            userDto.avatarInitials(),
            userDto.profileImageUrl(),
            receipt.getDeliveredAt(),
            receipt.getReadAt()
        );
    }

    private Map<UUID, List<RoomMessageReceipt>> loadReceiptsMap(Collection<UUID> messageIds) {
        if (messageIds == null || messageIds.isEmpty()) {
            return Map.of();
        }
        return receiptRepository.findAllByMessageIdIn(messageIds)
            .stream()
            .collect(Collectors.groupingBy(r -> r.getMessage().getId()));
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
            receiptRepository.deleteByRoomIdAndRecipientId(roomId, userId);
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

    private ChatMessageDeliveryStatus resolveSenderDeliveryStatus(
        long messageSeq,
        long otherMaxReadSeq,
        List<RoomMessageReceipt> receiptsForMessage
    ) {
        boolean anyRead = false;
        boolean anyDelivered = false;
        if (receiptsForMessage != null) {
            for (RoomMessageReceipt receipt : receiptsForMessage) {
                if (receipt.getReadAt() != null) {
                    anyRead = true;
                    break;
                }
                if (receipt.getDeliveredAt() != null) {
                    anyDelivered = true;
                }
            }
        }
        if (anyRead || (messageSeq > 0L && otherMaxReadSeq >= messageSeq)) {
            return ChatMessageDeliveryStatus.READ;
        }
        if (anyDelivered) {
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
            case "DESTINATION" -> RoomMessageType.DESTINATION;
            default -> throw new BadRequestException(
                "VALIDATION_ERROR",
                "Unsupported message type: " + normalized
            );
        };
    }

    private RoomMessage resolveReplyTarget(UUID roomId, UUID senderId, String rawReplyId) {
        if (rawReplyId == null || rawReplyId.isBlank()) {
            return null;
        }
        UUID replyUuid;
        try {
            replyUuid = UUID.fromString(rawReplyId.trim());
        } catch (IllegalArgumentException ex) {
            throw new BadRequestException("INVALID_REPLY_TARGET", "Reply target message ID is invalid.");
        }
        RoomMessage target = messageRepository.findByIdAndRoomIdWithSenderAndRoom(replyUuid, roomId)
            .orElseThrow(() -> new BadRequestException("INVALID_REPLY_TARGET", "Replied message was not found in this room."));
        if (hiddenRepository.existsByMessageIdAndUserId(replyUuid, senderId)) {
            throw new BadRequestException("INVALID_REPLY_TARGET", "Cannot reply to a hidden message.");
        }
        return target;
    }

    private String buildReplyPreview(RoomMessage target) {
        if (target.isDeletedForEveryone()) {
            return DELETED_MESSAGE_PLACEHOLDER;
        }
        String preview;
        if (target.getMessageType() == RoomMessageType.IMAGE) {
            String content = target.getContent();
            preview = (content != null && !content.isBlank() && !"Shared a photo".equals(content))
                ? "Photo: " + content.trim()
                : "Photo";
        } else if (target.getMessageType() == RoomMessageType.DESTINATION
            || target.getMessageType() == RoomMessageType.LOCATION_PIN) {
            String label = target.getPlaceLabel() != null && !target.getPlaceLabel().isBlank()
                ? target.getPlaceLabel()
                : target.getContent();
            preview = "Location: " + (label != null ? label : "Shared pin");
        } else {
            preview = target.getContent() != null ? target.getContent() : "";
        }
        String clean = preview.replace('\n', ' ').trim();
        return clean.length() > 160 ? clean.substring(0, 157) + "..." : clean;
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
        boolean isInternalMedia = lower.startsWith("/api/media/") && !lower.contains("..");
        boolean isSafeDataImage = lower.startsWith("data:image/png;base64,")
            || lower.startsWith("data:image/jpeg;base64,")
            || lower.startsWith("data:image/jpg;base64,")
            || lower.startsWith("data:image/webp;base64,")
            || lower.startsWith("data:image/gif;base64,");
        if (!isHttpsOrHttp && !isInternalMedia && !isSafeDataImage) {
            throw new BadRequestException(
                "VALIDATION_ERROR",
                "Photo attachment must use an uploaded media URL, HTTPS/HTTP image URL, or PNG/JPEG/WEBP/GIF data URI."
            );
        }
        return trimmed;
    }

    @Transactional(readOnly = true)
    public void broadcastMemberPresence(UUID userId, boolean online, Instant timestamp) {
        if (userId == null) {
            return;
        }
        List<RoomMember> memberships = roomMemberRepository.findAllByUserIdAndStatusWithRoom(
            userId,
            MembershipStatus.ACTIVE
        );
        Instant eventTime = timestamp != null ? timestamp : Instant.now();
        for (RoomMember membership : memberships) {
            Room room = membership.getRoom();
            if (room != null && room.isActive()) {
                eventPublisher.publishMemberPresence(room.getId(), userId, online, eventTime);
            }
        }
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
