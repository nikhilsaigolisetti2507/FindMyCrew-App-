package com.findmycrew.dto;

public record UpdateNotificationPreferenceRequest(
    Boolean notificationsEnabled,
    Boolean roomMembershipAlerts,
    Boolean locationSharingAlerts,
    Boolean offlineSyncAlerts,
    Boolean extendedOfflineAlerts
) {
}
