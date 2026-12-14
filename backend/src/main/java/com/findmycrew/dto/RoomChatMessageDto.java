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
    Double latitude,
    Double longitude,
    Double locationAccuracy,
    String placeLabel,
    Instant createdAt
) {

    public static RoomChatMessageDto from(
        RoomMessage message,
        ChatMessageDeliveryStatus deliveryStatus
    ) {
        User sender = message.getSender();
        UserDto senderDto = UserDto.from(sender);
        return new RoomChatMessageDto(
            message.getId().toString(),
            message.getRoom().getId().toString(),
            senderDto.id(),
            senderDto.fullName(),
            senderDto.username(),
            senderDto.avatarColor(),
            senderDto.avatarInitials(),
            senderDto.profileImageUrl(),
            message.getMessageType().name(),
            message.getContent(),
            message.getMessageSeq(),
            message.getClientMessageId(),
            deliveryStatus != null ? deliveryStatus.name() : ChatMessageDeliveryStatus.SENT.name(),
            message.getMediaUrl(),
            message.getLatitude(),
            message.getLongitude(),
            message.getLocationAccuracy(),
            message.getPlaceLabel(),
            message.getCreatedAt()
        );
    }
}
