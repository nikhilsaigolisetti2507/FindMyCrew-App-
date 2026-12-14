package com.findmycrew.service;

import com.findmycrew.dto.RoomActivityEventDto;
import com.findmycrew.model.MembershipStatus;
import com.findmycrew.model.Room;
import com.findmycrew.model.RoomActivityEvent;
import com.findmycrew.model.RoomMember;
import com.findmycrew.model.User;
import com.findmycrew.repository.RoomActivityEventRepository;
import com.findmycrew.repository.RoomMemberRepository;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class RoomActivityService {

    private static final Pattern CONTROL_CHARS = Pattern.compile("[\\x00-\\x1F\\x7F]");

    private final RoomActivityEventRepository activityRepository;
    private final RoomMemberRepository roomMemberRepository;

    public RoomActivityService(
        RoomActivityEventRepository activityRepository,
        RoomMemberRepository roomMemberRepository
    ) {
        this.activityRepository = activityRepository;
        this.roomMemberRepository = roomMemberRepository;
    }

    @Transactional
    public void recordEvent(
        Room room,
        User actor,
        String eventType,
        String title,
        String subtitle,
        String placeLabel,
        Double accuracyMeters
    ) {
        if (room == null || eventType == null || title == null || title.isBlank()) {
            return;
        }
        RoomActivityEvent event = new RoomActivityEvent();
        event.setRoom(room);
        event.setActor(actor);
        event.setEventType(sanitize(eventType, 48));
        event.setTitle(sanitize(title, 160));
        event.setSubtitle(sanitize(subtitle, 240));
        event.setPlaceLabel(sanitize(placeLabel, 160));
        event.setAccuracyMeters(
            accuracyMeters != null && Double.isFinite(accuracyMeters) && accuracyMeters >= 0.0
                ? accuracyMeters
                : null
        );
        event.setCreatedAt(Instant.now());
        activityRepository.save(event);
    }

    @Transactional(readOnly = true)
    public List<RoomActivityEventDto> getRecentActivityForUser(UUID userId, int limit) {
        List<UUID> roomIds = roomMemberRepository
            .findAllByUserIdAndStatusWithRoom(userId, MembershipStatus.ACTIVE)
            .stream()
            .map(RoomMember::getRoom)
            .filter(r -> r != null && r.isActive())
            .map(Room::getId)
            .distinct()
            .toList();

        if (roomIds.isEmpty()) {
            return List.of();
        }
        int safeLimit = Math.min(Math.max(1, limit), 50);
        return activityRepository.findRecentByRoomIds(roomIds, PageRequest.of(0, safeLimit))
            .stream()
            .map(RoomActivityEventDto::from)
            .toList();
    }

    private String sanitize(String raw, int maxLen) {
        if (raw == null) {
            return null;
        }
        String cleaned = CONTROL_CHARS.matcher(raw).replaceAll(" ").trim();
        if (cleaned.isEmpty()) {
            return null;
        }
        return cleaned.length() > maxLen ? cleaned.substring(0, maxLen) : cleaned;
    }
}
