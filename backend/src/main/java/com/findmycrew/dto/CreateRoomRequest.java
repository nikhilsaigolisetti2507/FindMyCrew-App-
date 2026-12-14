package com.findmycrew.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CreateRoomRequest(
    @NotBlank(message = "Room name is required.")
    @Size(min = 3, max = 80, message = "Room name must be between 3 and 80 characters.")
    String roomName,

    @Size(max = 255, message = "Description must be 255 characters or less.")
    String description,

    @Size(max = 40, message = "Icon name must be 40 characters or less.")
    String iconName,

    @Size(max = 16, message = "Accent color must be 16 characters or less.")
    String accentColor,

    Boolean requireApproval
) {

    public CreateRoomRequest(
        String roomName,
        String description,
        String iconName,
        String accentColor
    ) {
        this(roomName, description, iconName, accentColor, null);
    }
}
