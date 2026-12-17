package com.findmycrew.dto;

import jakarta.validation.constraints.NotBlank;

public record ConfirmEmailChangeRequest(
    @NotBlank(message = "Verification code is required.")
    String code
) {
    public ConfirmEmailChangeRequest {
        code = code != null ? code.trim() : null;
    }
}
