package com.findmycrew.websocket;

import com.findmycrew.dto.RoomChatEventDto;
import com.findmycrew.dto.RoomChatMessageDto;
import com.findmycrew.dto.RoomChatReadAckDto;
import java.time.Instant;
import java.util.UUID;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

@Component
public class RoomChatEventPublisher {

    public static final String ROOM_CHAT_TOPIC_PREFIX = "/topic/rooms/";
    public static final String ROOM_CHAT_TOPIC_SUFFIX = "/chat";

    private final SimpMessagingTemplate messagingTemplate;

    public RoomChatEventPublisher(SimpMessagingTemplate messagingTemplate) {
        this.messagingTemplate = messagingTemplate;
    }

    public static String roomChatTopic(UUID roomId) {
        return ROOM_CHAT_TOPIC_PREFIX + roomId + ROOM_CHAT_TOPIC_SUFFIX;
    }

    public void publishChatMessage(UUID roomId, RoomChatMessageDto message) {
        if (roomId == null || message == null) {
            return;
        }
        RoomChatEventDto event = new RoomChatEventDto(
            "MESSAGE_CREATED",
            roomId.toString(),
            message.senderId(),
            message,
            null,
            Instant.now()
        );
        messagingTemplate.convertAndSend(roomChatTopic(roomId), event);
    }

    public void publishReadAck(UUID roomId, RoomChatReadAckDto ack) {
        if (roomId == null || ack == null) {
            return;
        }
        RoomChatEventDto event = new RoomChatEventDto(
            "READ_RECEIPT",
            roomId.toString(),
            ack.userId(),
            null,
            ack,
            Instant.now()
        );
        messagingTemplate.convertAndSend(roomChatTopic(roomId), event);
    }

    public void publishRoomSystemEvent(UUID roomId, String eventType, UUID userId) {
        if (roomId == null || eventType == null) {
            return;
        }
        RoomChatEventDto event = new RoomChatEventDto(
            eventType,
            roomId.toString(),
            userId != null ? userId.toString() : null,
            null,
            null,
            Instant.now()
        );
        messagingTemplate.convertAndSend(roomChatTopic(roomId), event);
    }
}
