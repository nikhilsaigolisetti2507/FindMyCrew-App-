package com.findmycrew.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record MessageResponseDto(
    String message,
    String devResetToken
) {
    public MessageResponseDto(String message) {
        this(message, null);
    }
}
