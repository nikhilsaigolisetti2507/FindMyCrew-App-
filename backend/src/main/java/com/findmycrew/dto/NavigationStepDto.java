package com.findmycrew.dto;

public record NavigationStepDto(
    String instruction,
    String maneuverType,
    String maneuverModifier,
    String streetName,
    double distanceMeters,
    double durationSeconds,
    double startLat,
    double startLng,
    double endLat,
    double endLng
) {
}
