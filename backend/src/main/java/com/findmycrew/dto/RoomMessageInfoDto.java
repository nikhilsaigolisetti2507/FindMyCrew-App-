package com.findmycrew.dto;

import java.time.Instant;
import java.util.List;

public record RoomMessageInfoDto(
    String messageId,
    String roomId,
    String senderId,
    String messageType,
    String content,
    String mediaUrl,
    String placeLabel,
    Instant sentAt,
    boolean deletedForEveryone,
    Instant deletedAt,
    String deliveryStatus,
    List<MessageReceiptRecipientDto> readBy,
    List<MessageReceiptRecipientDto> deliveredTo,
    int totalRecipients
) {
}
