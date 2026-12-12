package com.findmycrew.model;

public enum LocationQuality {
    HIGH,
    MODERATE,
    LOW,
    UNAVAILABLE;

    public static LocationQuality classify(Double accuracyMeters) {
        if (accuracyMeters == null || !Double.isFinite(accuracyMeters) || accuracyMeters < 0) {
            return UNAVAILABLE;
        }
        if (accuracyMeters <= 20.0) {
            return HIGH;
        }
        if (accuracyMeters <= 65.0) {
            return MODERATE;
        }
        return LOW;
    }
}
