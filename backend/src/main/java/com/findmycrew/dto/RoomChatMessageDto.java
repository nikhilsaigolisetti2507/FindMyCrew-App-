package com.findmycrew.dto;

import com.findmycrew.model.RoomMessage;
import com.findmycrew.model.User;
import java.time.Instant;

public record RoomChatMessageDto(
    String id,
    String roomId,
    String senderId,
    String senderName,
    String senderUsername,
    String senderAvatarColor,
    String senderAvatarInitials,
    String senderProfileImageUrl,
    String messageType,
    String content,
    long messageSeq,
    String clientMessageId,
    String deliveryStatus,
    String mediaUrl,
    String thumbnailUrl,
    Integer mediaWidth,
    Integer mediaHeight,
    Long mediaSizeBytes,
    Double latitude,
    Double longitude,
    Double locationAccuracy,
    String placeLabel,
    boolean deletedForEveryone,
    Instant deletedAt,
    Instant createdAt,
    RoomChatMessageReplyDto replyTo
) {

    public RoomChatMessageDto(
        String id,
        String roomId,
        String senderId,
        String senderName,
        String senderUsername,
        String senderAvatarColor,
        String senderAvatarInitials,
        String senderProfileImageUrl,
        String messageType,
        String content,
        long messageSeq,
        String clientMessageId,
        String deliveryStatus,
        String mediaUrl,
        Double latitude,
        Double longitude,
        Double locationAccuracy,
        String placeLabel,
        boolean deletedForEveryone,
        Instant deletedAt,
        Instant createdAt,
        RoomChatMessageReplyDto replyTo
    ) {
        this(
            id,
            roomId,
            senderId,
            senderName,
            senderUsername,
            senderAvatarColor,
            senderAvatarInitials,
            senderProfileImageUrl,
            messageType,
            content,
            messageSeq,
            clientMessageId,
            deliveryStatus,
            mediaUrl,
            null,
            null,
            null,
            null,
            latitude,
            longitude,
            locationAccuracy,
            placeLabel,
            deletedForEveryone,
            deletedAt,
            createdAt,
            replyTo
        );
    }

    public static RoomChatMessageDto from(
        RoomMessage message,
        ChatMessageDeliveryStatus deliveryStatus
    ) {
        User sender = message.getSender();
        UserDto senderDto = UserDto.from(sender);
        boolean deleted = message.isDeletedForEveryone();
        RoomChatMessageReplyDto replyDto = (!deleted && message.getReplyToMessageId() != null)
            ? new RoomChatMessageReplyDto(
                message.getReplyToMessageId().toString(),
                message.getReplyToSenderId() != null ? message.getReplyToSenderId().toString() : null,
                message.getReplyToSenderName(),
                message.getReplyToMessageType(),
                message.getReplyToPreview()
            )
            : null;
        return new RoomChatMessageDto(
            message.getId().toString(),
            message.getRoom().getId().toString(),
            senderDto.id(),
            senderDto.fullName(),
            senderDto.username(),
            senderDto.avatarColor(),
            senderDto.avatarInitials(),
            senderDto.profileImageUrl(),
            deleted ? "TEXT" : message.getMessageType().name(),
            deleted ? "This message was deleted" : message.getContent(),
            message.getMessageSeq(),
            message.getClientMessageId(),
            deliveryStatus != null ? deliveryStatus.name() : ChatMessageDeliveryStatus.SENT.name(),
            deleted ? null : message.getMediaUrl(),
            deleted ? null : message.getThumbnailUrl(),
            deleted ? null : message.getMediaWidth(),
            deleted ? null : message.getMediaHeight(),
            deleted ? null : message.getMediaSizeBytes(),
            deleted ? null : message.getLatitude(),
            deleted ? null : message.getLongitude(),
            deleted ? null : message.getLocationAccuracy(),
            deleted ? null : message.getPlaceLabel(),
            deleted,
            message.getDeletedAt(),
            message.getCreatedAt(),
            replyDto
        );
    }
}
