package com.findmycrew.dto;

import com.findmycrew.model.User;
import java.time.Instant;
import java.util.Arrays;

public record UserDto(
    String id,
    String fullName,
    String username,
    String email,
    String avatarColor,
    String avatarInitials,
    String profileImageUrl,
    String bio,
    Instant createdAt
) {

    public static UserDto from(User user) {
        return new UserDto(
            user.getId().toString(),
            user.getFullName(),
            user.getUsername(),
            user.getEmail(),
            user.getAvatarColor(),
            computeInitials(user.getFullName()),
            user.getProfileImage(),
            user.getBio(),
            user.getCreatedAt()
        );
    }

    private static String computeInitials(String fullName) {
        if (fullName == null || fullName.isBlank()) {
            return "FM";
        }
        String[] parts = Arrays.stream(fullName.trim().split("\\s+"))
            .filter(s -> !s.isBlank())
            .toArray(String[]::new);
        if (parts.length == 0) {
            return "FM";
        }
        if (parts.length == 1) {
            return parts[0].substring(0, Math.min(2, parts[0].length())).toUpperCase();
        }
        return ("" + parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
    }
}
