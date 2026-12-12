package com.findmycrew.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(
    name = "synced_location_fixes",
    uniqueConstraints = {
        @UniqueConstraint(name = "uq_slf_user_fix_id", columnNames = {"user_id", "client_fix_id"})
    },
    indexes = {
        @Index(name = "idx_slf_user_synced_at", columnList = "user_id, synced_at")
    }
)
public class SyncedLocationFix {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    @Column(name = "client_fix_id", nullable = false, length = 128)
    private String clientFixId;

    @Column(name = "device_timestamp", nullable = false)
    private Instant deviceTimestamp;

    @Column(name = "synced_at", nullable = false)
    private Instant syncedAt;

    public UUID getId() {
        return id;
    }

    public User getUser() {
        return user;
    }

    public void setUser(User user) {
        this.user = user;
    }

    public String getClientFixId() {
        return clientFixId;
    }

    public void setClientFixId(String clientFixId) {
        this.clientFixId = clientFixId;
    }

    public Instant getDeviceTimestamp() {
        return deviceTimestamp;
    }

    public void setDeviceTimestamp(Instant deviceTimestamp) {
        this.deviceTimestamp = deviceTimestamp;
    }

    public Instant getSyncedAt() {
        return syncedAt;
    }

    public void setSyncedAt(Instant syncedAt) {
        this.syncedAt = syncedAt;
    }
}
