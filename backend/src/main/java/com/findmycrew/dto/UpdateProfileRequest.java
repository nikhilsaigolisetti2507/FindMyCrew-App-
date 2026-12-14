package com.findmycrew.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record UpdateProfileRequest(
    @NotBlank(message = "Full name is required.")
    @Size(min = 2, max = 100, message = "Full name must be between 2 and 100 characters.")
    String fullName,

    @NotBlank(message = "Username is required.")
    @Pattern(
        regexp = "^[a-zA-Z0-9._-]{3,32}$",
        message = "Username must be 3-32 characters using letters, numbers, dots, hyphens, or underscores."
    )
    String username,

    @Size(max = 240, message = "Bio must be 240 characters or less.")
    String bio,

    @Pattern(regexp = "^#[0-9a-fA-F]{6}$", message = "Avatar color must be a 6-digit hex color.")
    String avatarColor,

    String profileImageUrl,

    @Pattern(regexp = "^(PRECISE|APPROXIMATE)$", message = "Sharing precision must be PRECISE or APPROXIMATE.")
    String sharingPrecision
) {

    public UpdateProfileRequest(
        String fullName,
        String username,
        String bio,
        String avatarColor,
        String profileImageUrl
    ) {
        this(fullName, username, bio, avatarColor, profileImageUrl, null);
    }
}
