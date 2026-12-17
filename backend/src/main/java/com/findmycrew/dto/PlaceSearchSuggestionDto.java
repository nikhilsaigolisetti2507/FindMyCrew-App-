package com.findmycrew.dto;

public record PlaceSearchSuggestionDto(
    String id,
    String placeId,
    String name,
    String address,
    double latitude,
    double longitude,
    String source
) {
}
