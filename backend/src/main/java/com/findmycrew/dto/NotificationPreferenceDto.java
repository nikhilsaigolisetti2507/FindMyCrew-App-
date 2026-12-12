package com.findmycrew.dto;

import com.findmycrew.model.NotificationPreference;
import java.time.Instant;

public record NotificationPreferenceDto(
    boolean notificationsEnabled,
    boolean roomMembershipAlerts,
    boolean locationSharingAlerts,
    boolean offlineSyncAlerts,
    boolean extendedOfflineAlerts,
    Instant updatedAt
) {
    public static NotificationPreferenceDto defaults() {
        return new NotificationPreferenceDto(true, true, true, true, true, Instant.now());
    }

    public static NotificationPreferenceDto from(NotificationPreference pref) {
        return new NotificationPreferenceDto(
            pref.isNotificationsEnabled(),
            pref.isRoomMembershipAlerts(),
            pref.isLocationSharingAlerts(),
            pref.isOfflineSyncAlerts(),
            pref.isExtendedOfflineAlerts(),
            pref.getUpdatedAt()
        );
    }
}
