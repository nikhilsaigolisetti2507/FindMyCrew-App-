package com.findmycrew.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record RegisterRequest(
    @NotBlank(message = "Full name is required.")
    @Size(min = 2, max = 100, message = "Full name must be between 2 and 100 characters.")
    String fullName,

    @NotBlank(message = "Username is required.")
    @Pattern(
        regexp = "^[a-zA-Z0-9._-]{3,32}$",
        message = "Username must be 3-32 characters using letters, numbers, dots, hyphens, or underscores."
    )
    String username,

    @NotBlank(message = "Email address is required.")
    @Email(message = "Enter a valid email address.")
    @Size(max = 255)
    String email,

    @NotBlank(message = "Password is required.")
    @Size(min = 6, max = 128, message = "Password must be between 6 and 128 characters.")
    String password,

    @Pattern(regexp = "^#[0-9a-fA-F]{6}$", message = "Avatar color must be a 6-digit hex color.")
    String avatarColor,

    String profileImageUrl,

    Boolean termsAccepted
) {

    public RegisterRequest(
        String fullName,
        String username,
        String email,
        String password,
        String avatarColor,
        String profileImageUrl
    ) {
        this(fullName, username, email, password, avatarColor, profileImageUrl, null);
    }
}
