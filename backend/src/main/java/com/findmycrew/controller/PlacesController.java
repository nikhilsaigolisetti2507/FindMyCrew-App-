package com.findmycrew.controller;

import com.findmycrew.dto.PlaceSearchResponseDto;
import com.findmycrew.service.PlacesService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/places")
public class PlacesController {

    private final PlacesService placesService;

    public PlacesController(PlacesService placesService) {
        this.placesService = placesService;
    }

    @GetMapping("/search")
    public ResponseEntity<PlaceSearchResponseDto> searchPlaces(
        @RequestParam("q") String query,
        @RequestParam(name = "lat", required = false) Double lat,
        @RequestParam(name = "lng", required = false) Double lng
    ) {
        return ResponseEntity.ok(placesService.searchPlaces(query, lat, lng));
    }
}
