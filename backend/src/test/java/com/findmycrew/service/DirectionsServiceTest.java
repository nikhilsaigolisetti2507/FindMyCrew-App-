package com.findmycrew.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.dto.DirectionsResponseDto;
import com.findmycrew.exception.BadRequestException;
import java.util.HashSet;
import java.util.Set;
import org.junit.jupiter.api.Test;

class DirectionsServiceTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void prefersGoogleDirectionsWithAlternativeColorsWhenKeyConfigured() {
        DirectionsService service = new DirectionsService(
            objectMapper,
            "test-google-key",
            uri -> {
                assertTrue(uri.toString().contains("maps.googleapis.com/maps/api/directions/json"));
                assertTrue(uri.toString().contains("alternatives=true"));
                assertTrue(uri.toString().contains("mode=walking"));
                return new DirectionsService.HttpPayload(
                    200,
                    """
                    {
                      "status": "OK",
                      "routes": [
                        {
                          "summary": "Embarcadero Path",
                          "overview_polyline": { "points": "_p~iF~ps|U_ulLnnqC_mqNvxq`@" },
                          "legs": [{ "distance": { "value": 1800 }, "duration": { "value": 1320 } }]
                        },
                        {
                          "summary": "Market St Walk",
                          "overview_polyline": { "points": "_p~iF~ps|U_ulLnnqC" },
                          "legs": [{ "distance": { "value": 2100 }, "duration": { "value": 1500 } }]
                        }
                      ]
                    }
                    """
                );
            }
        );

        DirectionsResponseDto res = service.getDirections(37.7749, -122.4194, 37.8029, -122.4484, "walking");
        assertEquals("google", res.source());
        assertEquals("walking", res.mode());
        assertEquals(2, res.routes().size());
        assertTrue(res.routes().get(0).selected());
        assertFalse(res.routes().get(1).selected());
        assertEquals(3, res.routes().get(0).coordinates().size());

        Set<String> colors = new HashSet<>();
        res.routes().forEach(r -> colors.add(r.color()));
        assertEquals(2, colors.size(), "Alternative routes must have distinct bright colors");
    }

    @Test
    void fallsBackToOsrmFullAlternativesAndRejectsUnreachableDestinationInsteadOfStraightLine() {
        DirectionsService osrmService = new DirectionsService(
            objectMapper,
            "",
            uri -> {
                assertTrue(uri.toString().contains("overview=full"));
                assertTrue(uri.toString().contains("alternatives=3"));
                return new DirectionsService.HttpPayload(
                    200,
                    """
                    {
                      "code": "Ok",
                      "routes": [
                        {
                          "distance": 4200.5,
                          "duration": 540.0,
                          "geometry": {
                            "type": "LineString",
                            "coordinates": [[-122.4194, 37.7749], [-122.4150, 37.7810], [-122.4074, 37.7879]]
                          }
                        },
                        {
                          "distance": 4650.0,
                          "duration": 610.0,
                          "geometry": {
                            "type": "LineString",
                            "coordinates": [[-122.4194, 37.7749], [-122.4220, 37.7830], [-122.4074, 37.7879]]
                          }
                        }
                      ]
                    }
                    """
                );
            }
        );

        DirectionsResponseDto osrmRes = osrmService.getDirections(37.7749, -122.4194, 37.7879, -122.4074, "driving");
        assertEquals("osrm", osrmRes.source());
        assertEquals(2, osrmRes.routes().size());
        assertEquals(3, osrmRes.routes().get(0).coordinates().size());
        assertFalse(osrmRes.routes().get(0).color().equalsIgnoreCase(osrmRes.routes().get(1).color()));

        DirectionsService unreachableService = new DirectionsService(
            objectMapper,
            "",
            uri -> new DirectionsService.HttpPayload(200, "{\"code\":\"NoRoute\",\"message\":\"No route found\"}")
        );

        BadRequestException ex = assertThrows(
            BadRequestException.class,
            () -> unreachableService.getDirections(37.7749, -122.4194, 0.0, 0.0, "bicycling")
        );
        assertEquals("ROUTE_UNAVAILABLE", ex.getCode());
    }

    @Test
    void computesDistinctRoadRoutesForTwoCrewMembersAtDifferentCoordinates() {
        DirectionsService crewRouter = new DirectionsService(
            objectMapper,
            "",
            uri -> {
                String q = uri.toString();
                if (q.contains("-122.4194")) {
                    return new DirectionsService.HttpPayload(
                        200,
                        """
                        {
                          "code": "Ok",
                          "routes": [{
                            "distance": 3100.0,
                            "duration": 420.0,
                            "geometry": {
                              "type": "LineString",
                              "coordinates": [[-122.4194, 37.7749], [-122.4100, 37.7860], [-122.3937, 37.7955]]
                            }
                          }]
                        }
                        """
                    );
                }
                return new DirectionsService.HttpPayload(
                    200,
                    """
                    {
                      "code": "Ok",
                      "routes": [{
                        "distance": 1450.0,
                        "duration": 210.0,
                        "geometry": {
                          "type": "LineString",
                          "coordinates": [[-122.4014, 37.7897], [-122.3980, 37.7920], [-122.3937, 37.7955]]
                        }
                      }]
                    }
                    """
                );
            }
        );

        DirectionsResponseDto memberARoute = crewRouter.getDirections(37.7749, -122.4194, 37.7955, -122.3937, "driving");
        DirectionsResponseDto memberBRoute = crewRouter.getDirections(37.7897, -122.4014, 37.7955, -122.3937, "driving");

        assertEquals(3100.0, memberARoute.routes().get(0).distanceMeters(), 0.1);
        assertEquals(1450.0, memberBRoute.routes().get(0).distanceMeters(), 0.1);
        assertEquals(37.7749, memberARoute.routes().get(0).coordinates().get(0).latitude(), 0.0001);
        assertEquals(37.7897, memberBRoute.routes().get(0).coordinates().get(0).latitude(), 0.0001);
    }

    @Test
    void rejectsInvalidCoordinatesAndDistinguishesRoutingServiceOutageFromNoRoute() {
        DirectionsService failingService = new DirectionsService(
            objectMapper,
            "",
            uri -> new DirectionsService.HttpPayload(503, "Service Unavailable")
        );

        BadRequestException badLat = assertThrows(
            BadRequestException.class,
            () -> failingService.getDirections(91.5, 78.3489, 17.4401, 78.3489, "driving")
        );
        assertEquals("INVALID_COORDINATES", badLat.getCode());

        BadRequestException outage = assertThrows(
            BadRequestException.class,
            () -> failingService.getDirections(17.4326, 78.4071, 17.4401, 78.3489, "driving")
        );
        assertEquals("ROUTING_UNAVAILABLE", outage.getCode());
    }
}
