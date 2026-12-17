package com.findmycrew.controller;

import com.findmycrew.dto.DirectionsResponseDto;
import com.findmycrew.service.DirectionsService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/directions")
public class DirectionsController {

    private final DirectionsService directionsService;

    public DirectionsController(DirectionsService directionsService) {
        this.directionsService = directionsService;
    }

    @GetMapping
    public ResponseEntity<DirectionsResponseDto> getDirections(
        @RequestParam("originLat") double originLat,
        @RequestParam("originLng") double originLng,
        @RequestParam("destLat") double destLat,
        @RequestParam("destLng") double destLng,
        @RequestParam(name = "mode", defaultValue = "driving") String mode
    ) {
        return ResponseEntity.ok(
            directionsService.getDirections(originLat, originLng, destLat, destLng, mode)
        );
    }
}
