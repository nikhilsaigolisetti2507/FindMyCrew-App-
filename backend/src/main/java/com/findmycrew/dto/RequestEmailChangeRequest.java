package com.findmycrew.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;

public record RequestEmailChangeRequest(
    @NotBlank(message = "Current password is required.")
    String currentPassword,

    @NotBlank(message = "New email address is required.")
    @Email(message = "Enter a valid email address.")
    String newEmail
) {
    public RequestEmailChangeRequest {
        newEmail = newEmail != null ? newEmail.trim() : null;
    }
}
