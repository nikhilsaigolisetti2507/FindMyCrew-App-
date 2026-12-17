package com.findmycrew.dto;

import java.util.List;

public record PlaceSearchResponseDto(
    String query,
    String source,
    List<PlaceSearchSuggestionDto> results
) {
}
