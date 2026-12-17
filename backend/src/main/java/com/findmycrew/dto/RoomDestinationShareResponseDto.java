package com.findmycrew.dto;

public record RoomDestinationShareResponseDto(
    RoomDestinationDto destination,
    RoomChatMessageDto message
) {
}
