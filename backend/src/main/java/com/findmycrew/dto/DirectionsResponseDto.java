package com.findmycrew.dto;

import java.util.List;

public record DirectionsResponseDto(
    String mode,
    String source,
    List<DirectionsRouteDto> routes
) {
}
