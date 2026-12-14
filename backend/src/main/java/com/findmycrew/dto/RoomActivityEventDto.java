package com.findmycrew.dto;

import com.findmycrew.model.RoomActivityEvent;
import java.time.Instant;

public record RoomActivityEventDto(
    String id,
    String roomId,
    String roomName,
    String actorUserId,
    String actorName,
    String actorAvatarColor,
    String actorAvatarInitials,
    String actorProfileImageUrl,
    String eventType,
    String title,
    String subtitle,
    String placeLabel,
    Double accuracyMeters,
    Instant createdAt
) {

    public static RoomActivityEventDto from(RoomActivityEvent event) {
        UserDto actorDto = event.getActor() != null ? UserDto.from(event.getActor()) : null;
        return new RoomActivityEventDto(
            event.getId().toString(),
            event.getRoom().getId().toString(),
            event.getRoom().getRoomName(),
            actorDto != null ? actorDto.id() : null,
            actorDto != null ? actorDto.fullName() : null,
            actorDto != null ? actorDto.avatarColor() : null,
            actorDto != null ? actorDto.avatarInitials() : "FM",
            actorDto != null ? actorDto.profileImageUrl() : null,
            event.getEventType(),
            event.getTitle(),
            event.getSubtitle(),
            event.getPlaceLabel(),
            event.getAccuracyMeters(),
            event.getCreatedAt()
        );
    }
}
