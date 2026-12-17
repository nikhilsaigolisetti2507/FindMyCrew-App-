package com.findmycrew.dto;

import com.findmycrew.model.RoomDestination;
import java.time.Instant;

public record RoomDestinationDto(
    String roomId,
    String sharedByUserId,
    String sharedByName,
    String placeId,
    String name,
    String address,
    double latitude,
    double longitude,
    String messageId,
    Instant updatedAt
) {

    public static RoomDestinationDto from(RoomDestination entity) {
        if (entity == null) {
            return null;
        }
        return new RoomDestinationDto(
            entity.getRoomId().toString(),
            entity.getSharedBy() != null ? entity.getSharedBy().getId().toString() : null,
            entity.getSharedByName(),
            entity.getPlaceId(),
            entity.getName(),
            entity.getAddress(),
            entity.getLatitude(),
            entity.getLongitude(),
            entity.getMessageId() != null ? entity.getMessageId().toString() : null,
            entity.getUpdatedAt()
        );
    }
}
