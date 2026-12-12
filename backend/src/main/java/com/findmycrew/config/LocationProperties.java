package com.findmycrew.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;

@Configuration
@ConfigurationProperties(prefix = "app.location")
public class LocationProperties {

    private long staleThresholdSeconds = 45L;
    private long offlineThresholdSeconds = 120L;
    private long maxPastDeviceTimestampMinutes = 10L;
    private long maxOfflineBatchAgeHours = 24L;
    private long maxFutureSkewSeconds = 60L;
    private double minMovementMeters = 5.0;
    private long maxUpdateIntervalMs = 5000L;
    private long disconnectGraceSeconds = 15L;

    public long getStaleThresholdSeconds() {
        return staleThresholdSeconds;
    }

    public void setStaleThresholdSeconds(long staleThresholdSeconds) {
        this.staleThresholdSeconds = staleThresholdSeconds;
    }

    public long getOfflineThresholdSeconds() {
        return offlineThresholdSeconds;
    }

    public void setOfflineThresholdSeconds(long offlineThresholdSeconds) {
        this.offlineThresholdSeconds = offlineThresholdSeconds;
    }

    public long getMaxPastDeviceTimestampMinutes() {
        return maxPastDeviceTimestampMinutes;
    }

    public void setMaxPastDeviceTimestampMinutes(long maxPastDeviceTimestampMinutes) {
        this.maxPastDeviceTimestampMinutes = maxPastDeviceTimestampMinutes;
    }

    public long getMaxOfflineBatchAgeHours() {
        return maxOfflineBatchAgeHours;
    }

    public void setMaxOfflineBatchAgeHours(long maxOfflineBatchAgeHours) {
        this.maxOfflineBatchAgeHours = maxOfflineBatchAgeHours;
    }

    public long getMaxFutureSkewSeconds() {
        return maxFutureSkewSeconds;
    }

    public void setMaxFutureSkewSeconds(long maxFutureSkewSeconds) {
        this.maxFutureSkewSeconds = maxFutureSkewSeconds;
    }

    public double getMinMovementMeters() {
        return minMovementMeters;
    }

    public void setMinMovementMeters(double minMovementMeters) {
        this.minMovementMeters = minMovementMeters;
    }

    public long getMaxUpdateIntervalMs() {
        return maxUpdateIntervalMs;
    }

    public void setMaxUpdateIntervalMs(long maxUpdateIntervalMs) {
        this.maxUpdateIntervalMs = maxUpdateIntervalMs;
    }

    public long getDisconnectGraceSeconds() {
        return disconnectGraceSeconds;
    }

    public void setDisconnectGraceSeconds(long disconnectGraceSeconds) {
        this.disconnectGraceSeconds = disconnectGraceSeconds;
    }
}
