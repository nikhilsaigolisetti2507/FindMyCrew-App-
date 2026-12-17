package com.findmycrew.dto;

public record RoomChatMessageReplyDto(
    String messageId,
    String senderId,
    String senderName,
    String messageType,
    String preview
) {
}
