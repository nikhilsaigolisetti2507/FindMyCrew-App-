package com.findmycrew.dto;

import jakarta.validation.constraints.NotNull;

public record RoomChatMuteDto(
    @NotNull(message = "muted flag is required.")
    Boolean muted
) {
}
