package com.findmycrew.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.MapsId;
import jakarta.persistence.OneToOne;
import jakarta.persistence.PostLoad;
import jakarta.persistence.PostPersist;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import java.time.Instant;
import java.util.UUID;
import org.springframework.data.domain.Persistable;

@Entity
@Table(name = "notification_preferences")
public class NotificationPreference implements Persistable<UUID> {

    @Id
    @Column(name = "user_id", nullable = false)
    private UUID userId;

    @Transient
    private boolean isNewEntity = true;

    @OneToOne(fetch = FetchType.LAZY, optional = false)
    @MapsId
    @JoinColumn(name = "user_id")
    private User user;

    @Column(name = "notifications_enabled", nullable = false)
    private boolean notificationsEnabled = true;

    @Column(name = "room_membership_alerts", nullable = false)
    private boolean roomMembershipAlerts = true;

    @Column(name = "location_sharing_alerts", nullable = false)
    private boolean locationSharingAlerts = true;

    @Column(name = "offline_sync_alerts", nullable = false)
    private boolean offlineSyncAlerts = true;

    @Column(name = "extended_offline_alerts", nullable = false)
    private boolean extendedOfflineAlerts = true;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @PrePersist
    @PreUpdate
    protected void onTouch() {
        this.updatedAt = Instant.now();
    }

    @PostLoad
    @PostPersist
    protected void markNotNew() {
        this.isNewEntity = false;
    }

    @Override
    public UUID getId() {
        return userId;
    }

    @Override
    public boolean isNew() {
        return isNewEntity;
    }

    public UUID getUserId() {
        return userId;
    }

    public User getUser() {
        return user;
    }

    public void setUser(User user) {
        this.user = user;
        this.userId = user != null ? user.getId() : null;
    }

    public boolean isNotificationsEnabled() {
        return notificationsEnabled;
    }

    public void setNotificationsEnabled(boolean notificationsEnabled) {
        this.notificationsEnabled = notificationsEnabled;
    }

    public boolean isRoomMembershipAlerts() {
        return roomMembershipAlerts;
    }

    public void setRoomMembershipAlerts(boolean roomMembershipAlerts) {
        this.roomMembershipAlerts = roomMembershipAlerts;
    }

    public boolean isLocationSharingAlerts() {
        return locationSharingAlerts;
    }

    public void setLocationSharingAlerts(boolean locationSharingAlerts) {
        this.locationSharingAlerts = locationSharingAlerts;
    }

    public boolean isOfflineSyncAlerts() {
        return offlineSyncAlerts;
    }

    public void setOfflineSyncAlerts(boolean offlineSyncAlerts) {
        this.offlineSyncAlerts = offlineSyncAlerts;
    }

    public boolean isExtendedOfflineAlerts() {
        return extendedOfflineAlerts;
    }

    public void setExtendedOfflineAlerts(boolean extendedOfflineAlerts) {
        this.extendedOfflineAlerts = extendedOfflineAlerts;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
