package com.findmycrew.service;

import com.findmycrew.dto.RoomChatMessageDto;
import com.findmycrew.dto.RoomDestinationDto;
import com.findmycrew.dto.RoomDestinationShareResponseDto;
import com.findmycrew.dto.SendRoomMessageRequest;
import com.findmycrew.dto.ShareDestinationRequest;
import com.findmycrew.exception.BadRequestException;
import com.findmycrew.exception.ForbiddenException;
import com.findmycrew.model.Room;
import com.findmycrew.model.RoomDestination;
import com.findmycrew.model.RoomMember;
import com.findmycrew.model.RoomRole;
import com.findmycrew.model.User;
import com.findmycrew.repository.RoomDestinationRepository;
import com.findmycrew.repository.RoomMessageRepository;
import com.findmycrew.websocket.RoomChatEventPublisher;
import com.findmycrew.websocket.RoomLocationEventPublisher;
import java.time.Instant;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Service
public class RoomDestinationService {

    private static final Logger log = LoggerFactory.getLogger(RoomDestinationService.class);
    private static final Pattern CONTROL_CHARS = Pattern.compile("[\\x00-\\x1F\\x7F]");
    private static final ThreadLocal<Boolean> INSIDE_DIRECT_SHARE = new ThreadLocal<>();

    private final RoomDestinationRepository destinationRepository;
    private final RoomMessageRepository messageRepository;
    private final RoomService roomService;
    private final RoomChatService roomChatService;
    private final RoomChatEventPublisher chatEventPublisher;
    private final RoomLocationEventPublisher locationEventPublisher;

    public RoomDestinationService(
        RoomDestinationRepository destinationRepository,
        RoomMessageRepository messageRepository,
        RoomService roomService,
        RoomChatService roomChatService,
        RoomChatEventPublisher chatEventPublisher,
        RoomLocationEventPublisher locationEventPublisher
    ) {
        this.destinationRepository = destinationRepository;
        this.messageRepository = messageRepository;
        this.roomService = roomService;
        this.roomChatService = roomChatService;
        this.chatEventPublisher = chatEventPublisher;
        this.locationEventPublisher = locationEventPublisher;
    }

    @Transactional(readOnly = true)
    public RoomDestinationDto getActiveDestination(UUID roomId, UUID requesterId) {
        roomService.requireActiveRoom(roomId);
        roomService.requireActiveMembership(roomId, requesterId);
        return destinationRepository.findByRoomId(roomId)
            .map(RoomDestinationDto::from)
            .orElse(null);
    }

    @Transactional
    public RoomDestinationShareResponseDto shareDestination(
        UUID roomId,
        UUID senderId,
        ShareDestinationRequest request
    ) {
        Room room = roomService.requireActiveRoom(roomId);
        RoomMember member = roomService.requireActiveMembership(roomId, senderId);
        validateCoordinates(request.latitude(), request.longitude());

        String cleanName = sanitizeText(request.name(), 160, "Shared Destination");
        String cleanAddress = sanitizeOptional(request.address(), 320);
        String cleanPlaceId = sanitizeOptional(request.placeId(), 255);
        String messageBody = cleanAddress != null && !cleanAddress.isBlank()
            ? cleanAddress
            : cleanName;

        RoomChatMessageDto chatMsg;
        INSIDE_DIRECT_SHARE.set(Boolean.TRUE);
        try {
            chatMsg = roomChatService.sendMessage(
                roomId,
                senderId,
                new SendRoomMessageRequest(
                    messageBody,
                    request.clientMessageId(),
                    "DESTINATION",
                    null,
                    request.latitude(),
                    request.longitude(),
                    null,
                    cleanName,
                    null
                )
            );
        } finally {
            INSIDE_DIRECT_SHARE.remove();
        }

        UUID msgId = chatMsg.id() != null ? UUID.fromString(chatMsg.id()) : null;
        RoomDestination saved = upsertEntity(
            room,
            member.getUser(),
            cleanPlaceId,
            cleanName,
            cleanAddress,
            request.latitude(),
            request.longitude(),
            msgId
        );

        RoomDestinationDto dto = RoomDestinationDto.from(saved);
        publishAfterCommit(() -> {
            chatEventPublisher.publishDestinationEvent(roomId, "DESTINATION_UPDATED", senderId, dto);
            locationEventPublisher.publishDestinationEvent(roomId, "DESTINATION_UPDATED", senderId, dto);
        });

        log.info("Updated room destination roomId={} name='{}' sharedBy={}", roomId, cleanName, senderId);
        return new RoomDestinationShareResponseDto(dto, chatMsg);
    }

    @Transactional
    public RoomDestinationDto upsertFromChatMessage(
        Room room,
        User sender,
        UUID messageId,
        String name,
        String address,
        String placeId,
        double latitude,
        double longitude
    ) {
        if (Boolean.TRUE.equals(INSIDE_DIRECT_SHARE.get())) {
            return null;
        }
        validateCoordinates(latitude, longitude);
        RoomDestination saved = upsertEntity(
            room,
            sender,
            sanitizeOptional(placeId, 255),
            sanitizeText(name, 160, "Shared Destination"),
            sanitizeOptional(address, 320),
            latitude,
            longitude,
            messageId
        );
        RoomDestinationDto dto = RoomDestinationDto.from(saved);
        UUID roomId = room.getId();
        UUID senderId = sender.getId();
        publishAfterCommit(() -> {
            chatEventPublisher.publishDestinationEvent(roomId, "DESTINATION_UPDATED", senderId, dto);
            locationEventPublisher.publishDestinationEvent(roomId, "DESTINATION_UPDATED", senderId, dto);
        });
        return dto;
    }

    @Transactional
    public void clearDestination(UUID roomId, UUID requesterId) {
        roomService.requireActiveRoom(roomId);
        RoomMember member = roomService.requireActiveMembership(roomId, requesterId);
        RoomDestination existing = destinationRepository.findByRoomId(roomId).orElse(null);
        if (existing == null) {
            return;
        }
        boolean isAdmin = member.getRole() == RoomRole.ADMIN;
        boolean isSharer = existing.getSharedBy() != null
            && existing.getSharedBy().getId().equals(requesterId);
        if (!isAdmin && !isSharer) {
            throw new ForbiddenException(
                "FORBIDDEN",
                "Only room administrators or the person who shared this destination can clear it."
            );
        }

        destinationRepository.deleteByRoomId(roomId);
        destinationRepository.flush();

        publishAfterCommit(() -> {
            chatEventPublisher.publishDestinationEvent(roomId, "DESTINATION_CLEARED", requesterId, null);
            locationEventPublisher.publishDestinationEvent(roomId, "DESTINATION_CLEARED", requesterId, null);
        });
        log.info("Cleared room destination roomId={} byUserId={}", roomId, requesterId);
    }

    private RoomDestination upsertEntity(
        Room room,
        User sender,
        String placeId,
        String name,
        String address,
        double latitude,
        double longitude,
        UUID messageId
    ) {
        RoomDestination entity = destinationRepository.findByRoomId(room.getId())
            .orElseGet(() -> {
                RoomDestination created = new RoomDestination();
                created.setRoom(room);
                return created;
            });
        entity.setSharedBy(sender);
        entity.setSharedByName(sender.getFullName());
        entity.setPlaceId(placeId);
        entity.setName(name);
        entity.setAddress(address);
        entity.setLatitude(latitude);
        entity.setLongitude(longitude);
        if (messageId != null && messageRepository.existsById(messageId)) {
            entity.setMessageId(messageId);
        }
        entity.setUpdatedAt(Instant.now());
        return destinationRepository.saveAndFlush(entity);
    }

    private void validateCoordinates(Double lat, Double lng) {
        if (lat == null || !Double.isFinite(lat) || lat < -90.0 || lat > 90.0) {
            throw new BadRequestException("INVALID_LOCATION", "Valid destination latitude is required.");
        }
        if (lng == null || !Double.isFinite(lng) || lng < -180.0 || lng > 180.0) {
            throw new BadRequestException("INVALID_LOCATION", "Valid destination longitude is required.");
        }
    }

    private String sanitizeText(String raw, int maxLen, String fallback) {
        String clean = sanitizeOptional(raw, maxLen);
        return clean != null ? clean : fallback;
    }

    private String sanitizeOptional(String raw, int maxLen) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String clean = CONTROL_CHARS.matcher(raw).replaceAll(" ").trim();
        if (clean.isEmpty()) {
            return null;
        }
        return clean.length() > maxLen ? clean.substring(0, maxLen) : clean;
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
}
