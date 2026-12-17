package com.findmycrew.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.dto.PlaceSearchResponseDto;
import com.findmycrew.exception.BadRequestException;
import java.net.http.HttpTimeoutException;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

class PlacesServiceTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void returnsGooglePlacesResultsWhenApiKeyConfigured() {
        PlacesService service = new PlacesService(
            objectMapper,
            "test-places-key",
            uri -> {
                assertTrue(uri.toString().contains("maps.googleapis.com/maps/api/place/textsearch/json"));
                return new PlacesService.HttpPayload(
                    200,
                    """
                    {
                      "status": "OK",
                      "results": [
                        {
                          "place_id": "ChIJ-charminar",
                          "name": "Charminar",
                          "formatted_address": "Charminar Rd, Hyderabad, Telangana 500002",
                          "geometry": { "location": { "lat": 17.3616, "lng": 78.4747 } }
                        }
                      ]
                    }
                    """
                );
            }
        );

        PlaceSearchResponseDto res = service.searchPlaces("Charminar", 17.3850, 78.4867);
        assertEquals("google", res.source());
        assertEquals(1, res.results().size());
        assertEquals("Charminar", res.results().get(0).name());
        assertEquals(17.3616, res.results().get(0).latitude(), 0.0001);
        assertEquals(78.4747, res.results().get(0).longitude(), 0.0001);
    }

    @Test
    void fallsBackToPhotonWhenNominatimIsRateLimited() {
        AtomicInteger calls = new AtomicInteger(0);
        PlacesService service = new PlacesService(
            objectMapper,
            "",
            uri -> {
                int step = calls.incrementAndGet();
                if (step == 1) {
                    assertTrue(uri.toString().contains("nominatim.openstreetmap.org/search"));
                    return new PlacesService.HttpPayload(429, "Too Many Requests");
                }
                assertTrue(uri.toString().contains("photon.komoot.io/api"));
                return new PlacesService.HttpPayload(
                    200,
                    """
                    {
                      "features": [
                        {
                          "geometry": { "coordinates": [78.3826, 17.4435] },
                          "properties": {
                            "osm_id": 99001,
                            "name": "HITEC City Cyber Towers",
                            "street": "Hitech City Main Rd",
                            "city": "Hyderabad",
                            "country": "India"
                          }
                        }
                      ]
                    }
                    """
                );
            }
        );

        PlaceSearchResponseDto res = service.searchPlaces("Cyber Towers", 17.44, 78.38);
        assertEquals("photon", res.source());
        assertEquals(1, res.results().size());
        assertEquals("HITEC City Cyber Towers", res.results().get(0).name());
        assertEquals(17.4435, res.results().get(0).latitude(), 0.0001);
        assertEquals(78.3826, res.results().get(0).longitude(), 0.0001);
    }

    @Test
    void throwsDistinctRateLimitTimeoutAndValidationErrors() {
        PlacesService shortQueryService = new PlacesService(objectMapper, "", uri -> new PlacesService.HttpPayload(200, "[]"));
        BadRequestException shortEx = assertThrows(
            BadRequestException.class,
            () -> shortQueryService.searchPlaces("a", null, null)
        );
        assertEquals("INVALID_QUERY", shortEx.getCode());

        PlacesService rateLimitedService = new PlacesService(
            objectMapper,
            "",
            uri -> new PlacesService.HttpPayload(429, "rate limit")
        );
        BadRequestException rateEx = assertThrows(
            BadRequestException.class,
            () -> rateLimitedService.searchPlaces("Charminar", null, null)
        );
        assertEquals("PLACE_SEARCH_RATE_LIMITED", rateEx.getCode());

        PlacesService timeoutService = new PlacesService(
            objectMapper,
            "",
            uri -> {
                throw new HttpTimeoutException("timed out");
            }
        );
        BadRequestException timeoutEx = assertThrows(
            BadRequestException.class,
            () -> timeoutService.searchPlaces("Charminar", null, null)
        );
        assertEquals("PLACE_SEARCH_TIMEOUT", timeoutEx.getCode());
    }
}
