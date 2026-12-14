package com.findmycrew.service;

import com.findmycrew.dto.UpdateProfileRequest;
import com.findmycrew.dto.UserDto;
import com.findmycrew.exception.ConflictException;
import com.findmycrew.exception.ResourceNotFoundException;
import com.findmycrew.model.MembershipStatus;
import com.findmycrew.model.User;
import com.findmycrew.repository.RoomMemberRepository;
import com.findmycrew.repository.UserRepository;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class UserService {

    private final UserRepository userRepository;
    private final RoomMemberRepository roomMemberRepository;

    public UserService(
        UserRepository userRepository,
        RoomMemberRepository roomMemberRepository
    ) {
        this.userRepository = userRepository;
        this.roomMemberRepository = roomMemberRepository;
    }

    @Transactional(readOnly = true)
    public List<UserDto> searchUsers(UUID requesterId, String query, UUID excludeRoomId) {
        Set<UUID> excludedIds = new HashSet<>();
        excludedIds.add(requesterId);
        if (excludeRoomId != null) {
            roomMemberRepository
                .findAllByRoomIdAndStatusWithUser(excludeRoomId, MembershipStatus.ACTIVE)
                .forEach(member -> excludedIds.add(member.getUser().getId()));
        }

        String trimmed = query != null ? query.trim() : "";
        List<User> candidates = trimmed.isEmpty()
            ? userRepository.findAll(PageRequest.of(0, 25)).getContent()
            : userRepository.searchUsers(trimmed, PageRequest.of(0, 25));

        return candidates.stream()
            .filter(u -> !excludedIds.contains(u.getId()))
            .map(UserDto::from)
            .toList();
    }

    public UserDto getCurrentUser(UUID userId) {
        User user = userRepository.findById(userId)
            .orElseThrow(() -> new ResourceNotFoundException("User account not found."));
        return UserDto.from(user);
    }

    @Transactional
    public UserDto updateProfile(UUID userId, UpdateProfileRequest request) {
        User user = userRepository.findById(userId)
            .orElseThrow(() -> new ResourceNotFoundException("User account not found."));

        String nextUsername = request.username().trim().toLowerCase();
        if (!nextUsername.equalsIgnoreCase(user.getUsername())
            && userRepository.existsByUsernameIgnoreCase(nextUsername)) {
            throw new ConflictException("This username is already taken.");
        }

        user.setFullName(request.fullName().trim());
        user.setUsername(nextUsername);
        user.setBio(request.bio() != null ? request.bio().trim() : null);
        if (request.avatarColor() != null && !request.avatarColor().isBlank()) {
            user.setAvatarColor(request.avatarColor());
        }
        if (request.profileImageUrl() != null) {
            user.setProfileImage(
                request.profileImageUrl().isBlank() ? null : request.profileImageUrl().trim()
            );
        }
        if (request.sharingPrecision() != null && !request.sharingPrecision().isBlank()) {
            String normalizedPrecision = request.sharingPrecision().trim().toUpperCase();
            if ("PRECISE".equals(normalizedPrecision) || "APPROXIMATE".equals(normalizedPrecision)) {
                user.setSharingPrecision(normalizedPrecision);
            }
        }

        User updated = userRepository.save(user);
        return UserDto.from(updated);
    }
}
