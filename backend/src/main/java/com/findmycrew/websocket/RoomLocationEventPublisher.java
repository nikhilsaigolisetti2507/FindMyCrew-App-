package com.findmycrew.websocket;

import com.findmycrew.dto.LocationBroadcastEventDto;
import com.findmycrew.dto.MemberLocationDto;
import com.findmycrew.dto.RoomDestinationDto;
import java.time.Instant;
import java.util.UUID;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

@Component
public class RoomLocationEventPublisher {

    public static final String ROOM_LOCATIONS_TOPIC_PREFIX = "/topic/rooms/";
    public static final String ROOM_LOCATIONS_TOPIC_SUFFIX = "/locations";

    private final SimpMessagingTemplate messagingTemplate;

    public RoomLocationEventPublisher(SimpMessagingTemplate messagingTemplate) {
        this.messagingTemplate = messagingTemplate;
    }

    public static String roomLocationTopic(UUID roomId) {
        return ROOM_LOCATIONS_TOPIC_PREFIX + roomId + ROOM_LOCATIONS_TOPIC_SUFFIX;
    }

    public void publishRoomEvent(
        UUID roomId,
        String eventType,
        UUID userId,
        MemberLocationDto memberLocation
    ) {
        if (roomId == null) {
            return;
        }
        LocationBroadcastEventDto payload = new LocationBroadcastEventDto(
            eventType,
            roomId.toString(),
            userId != null ? userId.toString() : null,
            memberLocation,
            Instant.now()
        );
        messagingTemplate.convertAndSend(roomLocationTopic(roomId), payload);
    }

    public void publishDestinationEvent(
        UUID roomId,
        String eventType,
        UUID userId,
        RoomDestinationDto destination
    ) {
        if (roomId == null || eventType == null) {
            return;
        }
        LocationBroadcastEventDto payload = new LocationBroadcastEventDto(
            eventType,
            roomId.toString(),
            userId != null ? userId.toString() : null,
            null,
            destination,
            Instant.now()
        );
        messagingTemplate.convertAndSend(roomLocationTopic(roomId), payload);
    }
}
