package com.findmycrew.dto;

import java.time.Instant;

public record RoomChatEventDto(
    String eventType,
    String roomId,
    String userId,
    RoomChatMessageDto message,
    RoomChatReadAckDto readAck,
    RoomChatDeliveryAckDto deliveryAck,
    RoomChatDeleteDto messageDeleted,
    Boolean actorOnline,
    RoomDestinationDto destination,
    Instant eventTimestamp
) {
    public RoomChatEventDto(
        String eventType,
        String roomId,
        String userId,
        RoomChatMessageDto message,
        RoomChatReadAckDto readAck,
        Instant eventTimestamp
    ) {
        this(eventType, roomId, userId, message, readAck, null, null, null, null, eventTimestamp);
    }

    public RoomChatEventDto(
        String eventType,
        String roomId,
        String userId,
        RoomChatMessageDto message,
        RoomChatReadAckDto readAck,
        RoomChatDeliveryAckDto deliveryAck,
        RoomChatDeleteDto messageDeleted,
        Instant eventTimestamp
    ) {
        this(eventType, roomId, userId, message, readAck, deliveryAck, messageDeleted, null, null, eventTimestamp);
    }

    public RoomChatEventDto(
        String eventType,
        String roomId,
        String userId,
        RoomChatMessageDto message,
        RoomChatReadAckDto readAck,
        RoomChatDeliveryAckDto deliveryAck,
        RoomChatDeleteDto messageDeleted,
        Boolean actorOnline,
        Instant eventTimestamp
    ) {
        this(eventType, roomId, userId, message, readAck, deliveryAck, messageDeleted, actorOnline, null, eventTimestamp);
    }
}
