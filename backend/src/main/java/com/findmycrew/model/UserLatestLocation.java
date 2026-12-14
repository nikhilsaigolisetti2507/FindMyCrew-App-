package com.findmycrew.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OneToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(
    name = "user_latest_locations",
    uniqueConstraints = {
        @UniqueConstraint(name = "uq_user_latest_locations_user", columnNames = {"user_id"})
    },
    indexes = {
        @Index(name = "idx_ull_user_sharing", columnList = "user_id, sharing_enabled"),
        @Index(name = "idx_ull_server_received_at", columnList = "server_received_at")
    }
)
public class UserLatestLocation {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false, unique = true)
    private User user;

    @Column(name = "latitude")
    private Double latitude;

    @Column(name = "longitude")
    private Double longitude;

    @Column(name = "accuracy")
    private Double accuracy;

    @Column(name = "altitude")
    private Double altitude;

    @Column(name = "speed")
    private Double speed;

    @Column(name = "heading")
    private Double heading;

    @Column(name = "device_timestamp")
    private Instant deviceTimestamp;

    @Column(name = "server_received_at", nullable = false)
    private Instant serverReceivedAt;

    @Column(name = "update_sequence", nullable = false)
    private long updateSequence = 0L;

    @Column(name = "sharing_enabled", nullable = false)
    private boolean sharingEnabled = false;

    @Column(name = "is_buffered", nullable = false)
    private boolean buffered = false;

    @Column(name = "battery_level")
    private Integer batteryLevel;

    @Column(name = "place_label", length = 160)
    private String placeLabel;

    @PrePersist
    protected void onCreate() {
        if (this.serverReceivedAt == null) {
            this.serverReceivedAt = Instant.now();
        }
    }

    public void clearCoordinates(Instant serverNow) {
        this.latitude = null;
        this.longitude = null;
        this.accuracy = null;
        this.altitude = null;
        this.speed = null;
        this.heading = null;
        this.deviceTimestamp = null;
        this.sharingEnabled = false;
        this.buffered = false;
        this.placeLabel = null;
        this.serverReceivedAt = serverNow;
        this.updateSequence += 1;
    }

    public UUID getId() {
        return id;
    }

    public void setId(UUID id) {
        this.id = id;
    }

    public User getUser() {
        return user;
    }

    public void setUser(User user) {
        this.user = user;
    }

    public Double getLatitude() {
        return latitude;
    }

    public void setLatitude(Double latitude) {
        this.latitude = latitude;
    }

    public Double getLongitude() {
        return longitude;
    }

    public void setLongitude(Double longitude) {
        this.longitude = longitude;
    }

    public Double getAccuracy() {
        return accuracy;
    }

    public void setAccuracy(Double accuracy) {
        this.accuracy = accuracy;
    }

    public Double getAltitude() {
        return altitude;
    }

    public void setAltitude(Double altitude) {
        this.altitude = altitude;
    }

    public Double getSpeed() {
        return speed;
    }

    public void setSpeed(Double speed) {
        this.speed = speed;
    }

    public Double getHeading() {
        return heading;
    }

    public void setHeading(Double heading) {
        this.heading = heading;
    }

    public Instant getDeviceTimestamp() {
        return deviceTimestamp;
    }

    public void setDeviceTimestamp(Instant deviceTimestamp) {
        this.deviceTimestamp = deviceTimestamp;
    }

    public Instant getServerReceivedAt() {
        return serverReceivedAt;
    }

    public void setServerReceivedAt(Instant serverReceivedAt) {
        this.serverReceivedAt = serverReceivedAt;
    }

    public long getUpdateSequence() {
        return updateSequence;
    }

    public void setUpdateSequence(long updateSequence) {
        this.updateSequence = updateSequence;
    }

    public boolean isSharingEnabled() {
        return sharingEnabled;
    }

    public void setSharingEnabled(boolean sharingEnabled) {
        this.sharingEnabled = sharingEnabled;
    }

    public boolean isBuffered() {
        return buffered;
    }

    public void setBuffered(boolean buffered) {
        this.buffered = buffered;
    }

    public Integer getBatteryLevel() {
        return batteryLevel;
    }

    public void setBatteryLevel(Integer batteryLevel) {
        this.batteryLevel = batteryLevel;
    }

    public String getPlaceLabel() {
        return placeLabel;
    }

    public void setPlaceLabel(String placeLabel) {
        this.placeLabel = placeLabel;
    }
}
