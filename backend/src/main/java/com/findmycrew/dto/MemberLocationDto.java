package com.findmycrew.dto;

import com.findmycrew.model.LocationQuality;
import com.findmycrew.model.MemberLocationStatus;
import java.time.Instant;

public record MemberLocationDto(
    String userId,
    String fullName,
    String username,
    String avatarColor,
    String avatarInitials,
    String profileImageUrl,
    String markerColor,
    boolean sharingEnabled,
    MemberLocationStatus status,
    boolean online,
    Double latitude,
    Double longitude,
    Double accuracy,
    LocationQuality quality,
    Double altitude,
    Double speed,
    Double heading,
    Instant deviceTimestamp,
    Instant serverReceivedAt,
    long updateSequence,
    boolean buffered,
    Integer batteryLevel,
    String placeLabel
) {

    public MemberLocationDto(
        String userId,
        String fullName,
        String username,
        String avatarColor,
        String avatarInitials,
        String profileImageUrl,
        String markerColor,
        boolean sharingEnabled,
        MemberLocationStatus status,
        boolean online,
        Double latitude,
        Double longitude,
        Double accuracy,
        LocationQuality quality,
        Double altitude,
        Double speed,
        Double heading,
        Instant deviceTimestamp,
        Instant serverReceivedAt,
        long updateSequence,
        boolean buffered
    ) {
        this(
            userId,
            fullName,
            username,
            avatarColor,
            avatarInitials,
            profileImageUrl,
            markerColor,
            sharingEnabled,
            status,
            online,
            latitude,
            longitude,
            accuracy,
            quality,
            altitude,
            speed,
            heading,
            deviceTimestamp,
            serverReceivedAt,
            updateSequence,
            buffered,
            null,
            null
        );
    }
}
