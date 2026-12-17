package com.findmycrew.dto;

import java.util.List;

public record DirectionsRouteDto(
    String routeId,
    int routeIndex,
    String summary,
    String source,
    String mode,
    double distanceMeters,
    double durationSeconds,
    String color,
    boolean selected,
    List<RouteCoordinateDto> coordinates,
    List<NavigationStepDto> steps
) {
    public DirectionsRouteDto(
        String routeId,
        int routeIndex,
        String summary,
        String source,
        String mode,
        double distanceMeters,
        double durationSeconds,
        String color,
        boolean selected,
        List<RouteCoordinateDto> coordinates
    ) {
        this(
            routeId,
            routeIndex,
            summary,
            source,
            mode,
            distanceMeters,
            durationSeconds,
            color,
            selected,
            coordinates,
            List.of()
        );
    }
}
