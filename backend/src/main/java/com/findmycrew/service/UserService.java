package com.findmycrew.service;

import com.findmycrew.config.DemoProperties;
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
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class UserService {

    private final UserRepository userRepository;
    private final RoomMemberRepository roomMemberRepository;
    private LocationService locationService;
    private DemoProperties demoProperties;
    private Environment environment;

    @Autowired(required = false)
    public void setLocationService(@Lazy LocationService locationService) {
        this.locationService = locationService;
    }

    @Autowired(required = false)
    public void setDemoProperties(DemoProperties demoProperties) {
        this.demoProperties = demoProperties;
    }

    @Autowired(required = false)
    public void setEnvironment(Environment environment) {
        this.environment = environment;
    }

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
            .filter(this::isDiscoverableRealAccount)
            .map(UserDto::from)
            .toList();
    }

    private boolean isDiscoverableRealAccount(User candidate) {
        String email = candidate.getEmail() != null
            ? candidate.getEmail().trim().toLowerCase(Locale.ROOT)
            : "";
        if (demoProperties != null && !demoProperties.isEnabled()) {
            String demoEmail = demoProperties.getEmail() != null
                ? demoProperties.getEmail().trim().toLowerCase(Locale.ROOT)
                : "";
            if (!demoEmail.isBlank() && email.equals(demoEmail)) {
                return false;
            }
        }
        boolean isTestProfile = environment != null
            && environment.acceptsProfiles(Profiles.of("test"));
        if (!isTestProfile) {
            if (email.endsWith("@findmycrew.test")
                || email.endsWith("@example.com")
                || (email.startsWith("e2e_") && email.endsWith("@findmycrew.app"))) {
                return false;
            }
        }
        return true;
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
        if (locationService != null) {
            try {
                locationService.broadcastProfileUpdated(updated.getId());
            } catch (Exception ignored) {
                // Non-fatal: profile update already persisted
            }
        }
        return UserDto.from(updated);
    }
}
