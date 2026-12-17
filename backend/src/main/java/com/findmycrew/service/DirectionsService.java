package com.findmycrew.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.dto.DirectionsResponseDto;
import com.findmycrew.dto.DirectionsRouteDto;
import com.findmycrew.dto.NavigationStepDto;
import com.findmycrew.dto.RouteCoordinateDto;
import com.findmycrew.exception.BadRequestException;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Computes real road-network directions (with alternatives & bright route colors)
 * using Google Directions API when configured and OSRM road-routing servers as fallback.
 * Never fabricates straight-line geodesic routes when a destination cannot be routed on roads.
 */
@Service
public class DirectionsService {

    private static final Logger log = LoggerFactory.getLogger(DirectionsService.class);
    private static final List<String> BRIGHT_ROUTE_COLORS = List.of(
        "#2979FF",
        "#FF6D00",
        "#D500F9",
        "#00B8D4"
    );

    @FunctionalInterface
    interface HttpFetcher {
        HttpPayload get(URI uri) throws IOException, InterruptedException;
    }

    record HttpPayload(int statusCode, String body) {
    }

    private final ObjectMapper objectMapper;
    private final String googleMapsApiKey;
    private final HttpFetcher httpFetcher;

    @Autowired
    public DirectionsService(
        ObjectMapper objectMapper,
        @Value("${app.maps.google-api-key:}") String googleMapsApiKey
    ) {
        this(
            objectMapper,
            googleMapsApiKey,
            defaultHttpFetcher()
        );
    }

    DirectionsService(
        ObjectMapper objectMapper,
        String googleMapsApiKey,
        HttpFetcher httpFetcher
    ) {
        this.objectMapper = objectMapper;
        this.googleMapsApiKey = googleMapsApiKey != null ? googleMapsApiKey.trim() : "";
        this.httpFetcher = httpFetcher;
    }

    private static HttpFetcher defaultHttpFetcher() {
        HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(8))
            .build();
        return uri -> {
            HttpRequest req = HttpRequest.newBuilder(uri)
                .timeout(Duration.ofSeconds(14))
                .header("Accept", "application/json")
                .header("User-Agent", "FindMyCrew-Routing/1.0")
                .GET()
                .build();
            HttpResponse<String> res = client.send(req, HttpResponse.BodyHandlers.ofString());
            return new HttpPayload(res.statusCode(), res.body());
        };
    }

    public DirectionsResponseDto getDirections(
        double originLat,
        double originLng,
        double destLat,
        double destLng,
        String rawMode
    ) {
        validateCoordinate(originLat, originLng, "origin");
        validateCoordinate(destLat, destLng, "destination");
        String mode = normalizeMode(rawMode);

        if (!googleMapsApiKey.isEmpty()) {
            try {
                List<DirectionsRouteDto> googleRoutes = fetchFromGoogleDirections(
                    originLat,
                    originLng,
                    destLat,
                    destLng,
                    mode
                );
                if (!googleRoutes.isEmpty()) {
                    return new DirectionsResponseDto(mode, "google", googleRoutes);
                }
            } catch (BadRequestException bre) {
                throw bre;
            } catch (Exception ex) {
                log.warn("Google Directions unavailable for mode={}: {}", mode, ex.getMessage());
            }
        }

        List<DirectionsRouteDto> osrmRoutes = fetchFromOsrm(originLat, originLng, destLat, destLng, mode);
        if (!osrmRoutes.isEmpty()) {
            return new DirectionsResponseDto(mode, "osrm", osrmRoutes);
        }

        throw new BadRequestException(
            "ROUTING_UNAVAILABLE",
            "Unable to compute a road route right now. Please try again."
        );
    }

    private List<DirectionsRouteDto> fetchFromGoogleDirections(
        double originLat,
        double originLng,
        double destLat,
        double destLng,
        String mode
    ) throws IOException, InterruptedException {
        String url = String.format(
            Locale.US,
            "https://maps.googleapis.com/maps/api/directions/json?origin=%.6f,%.6f&destination=%.6f,%.6f&mode=%s&alternatives=true&key=%s",
            originLat,
            originLng,
            destLat,
            destLng,
            URLEncoder.encode(mode, StandardCharsets.UTF_8),
            URLEncoder.encode(googleMapsApiKey, StandardCharsets.UTF_8)
        );
        HttpPayload payload = httpFetcher.get(URI.create(url));
        if (payload.statusCode() < 200 || payload.statusCode() >= 300 || payload.body() == null) {
            throw new IllegalStateException("Google Directions HTTP status " + payload.statusCode());
        }

        JsonNode root = objectMapper.readTree(payload.body());
        String status = root.path("status").asText("");
        if ("ZERO_RESULTS".equalsIgnoreCase(status) || "NOT_FOUND".equalsIgnoreCase(status)) {
            throw new BadRequestException(
                "ROUTE_UNAVAILABLE",
                "No accessible road route was found to this destination for " + mode + "."
            );
        }
        if (!"OK".equalsIgnoreCase(status)) {
            throw new IllegalStateException("Google Directions status=" + status);
        }

        JsonNode routesNode = root.path("routes");
        if (!routesNode.isArray() || routesNode.isEmpty()) {
            throw new BadRequestException(
                "ROUTE_UNAVAILABLE",
                "No accessible road route was found to this destination."
            );
        }

        List<DirectionsRouteDto> results = new ArrayList<>();
        int maxRoutes = Math.min(4, routesNode.size());
        for (int i = 0; i < maxRoutes; i++) {
            JsonNode routeNode = routesNode.get(i);
            String encoded = routeNode.path("overview_polyline").path("points").asText("");
            List<RouteCoordinateDto> coords = decodeGooglePolyline(encoded);
            if (coords.size() < 2) {
                continue;
            }
            double totalDist = 0;
            double totalDur = 0;
            List<NavigationStepDto> steps = new ArrayList<>();
            JsonNode legs = routeNode.path("legs");
            if (legs.isArray()) {
                for (JsonNode leg : legs) {
                    totalDist += leg.path("distance").path("value").asDouble(0);
                    totalDur += leg.path("duration").path("value").asDouble(0);
                    JsonNode rawSteps = leg.path("steps");
                    if (rawSteps.isArray()) {
                        for (JsonNode step : rawSteps) {
                            double startLat = step.path("start_location").path("lat").asDouble(Double.NaN);
                            double startLng = step.path("start_location").path("lng").asDouble(Double.NaN);
                            double endLat = step.path("end_location").path("lat").asDouble(Double.NaN);
                            double endLng = step.path("end_location").path("lng").asDouble(Double.NaN);
                            if (!Double.isFinite(startLat) || !Double.isFinite(startLng)
                                || !Double.isFinite(endLat) || !Double.isFinite(endLng)) {
                                continue;
                            }
                            String instruction = stripHtmlTags(step.path("html_instructions").asText(""));
                            if (instruction.isEmpty()) {
                                instruction = "Continue along route";
                            }
                            String rawManeuver = step.path("maneuver").asText("").trim().toLowerCase(Locale.ROOT);
                            String mType = rawManeuver.contains("roundabout")
                                ? "roundabout"
                                : rawManeuver.isEmpty() ? "continue" : "turn";
                            String mMod = rawManeuver.isEmpty()
                                ? ""
                                : rawManeuver.replace("turn-", "").replace('-', ' ');
                            steps.add(new NavigationStepDto(
                                instruction,
                                mType,
                                mMod,
                                null,
                                step.path("distance").path("value").asDouble(0),
                                step.path("duration").path("value").asDouble(0),
                                startLat,
                                startLng,
                                endLat,
                                endLng
                            ));
                        }
                    }
                }
            }
            String summary = routeNode.path("summary").asText("").trim();
            if (summary.isEmpty()) {
                summary = results.isEmpty() ? "Fastest route" : "Alternative " + results.size();
            }
            int idx = results.size();
            results.add(new DirectionsRouteDto(
                "google-" + idx,
                idx,
                summary,
                "google",
                mode,
                totalDist,
                totalDur,
                BRIGHT_ROUTE_COLORS.get(idx % BRIGHT_ROUTE_COLORS.size()),
                idx == 0,
                coords,
                steps
            ));
        }
        if (results.isEmpty()) {
            throw new BadRequestException(
                "ROUTE_UNAVAILABLE",
                "No accessible road geometry was returned for this route."
            );
        }
        return results;
    }

    private List<DirectionsRouteDto> fetchFromOsrm(
        double originLat,
        double originLng,
        double destLat,
        double destLng,
        String mode
    ) {
        List<String> candidateUrls = buildOsrmUrls(originLat, originLng, destLat, destLng, mode);
        boolean sawNoRouteResponse = false;

        for (String url : candidateUrls) {
            try {
                HttpPayload payload = httpFetcher.get(URI.create(url));
                if (payload.body() == null || payload.body().isBlank()) {
                    continue;
                }
                JsonNode root = objectMapper.readTree(payload.body());
                String code = root.path("code").asText("");
                if ("NoRoute".equalsIgnoreCase(code) || "NoSegment".equalsIgnoreCase(code)) {
                    sawNoRouteResponse = true;
                    continue;
                }
                if (payload.statusCode() < 200 || payload.statusCode() >= 300 || !"Ok".equalsIgnoreCase(code)) {
                    continue;
                }

                JsonNode routesNode = root.path("routes");
                if (!routesNode.isArray() || routesNode.isEmpty()) {
                    sawNoRouteResponse = true;
                    continue;
                }

                List<DirectionsRouteDto> parsed = new ArrayList<>();
                int maxRoutes = Math.min(4, routesNode.size());
                for (int i = 0; i < maxRoutes; i++) {
                    JsonNode r = routesNode.get(i);
                    JsonNode rawCoords = r.path("geometry").path("coordinates");
                    if (!rawCoords.isArray() || rawCoords.size() < 2) {
                        continue;
                    }
                    List<RouteCoordinateDto> coords = new ArrayList<>(rawCoords.size());
                    for (JsonNode pt : rawCoords) {
                        if (pt.isArray() && pt.size() >= 2) {
                            double lng = pt.get(0).asDouble(Double.NaN);
                            double lat = pt.get(1).asDouble(Double.NaN);
                            if (Double.isFinite(lat) && Double.isFinite(lng)) {
                                coords.add(new RouteCoordinateDto(lat, lng));
                            }
                        }
                    }
                    if (coords.size() < 2) {
                        continue;
                    }
                    int idx = parsed.size();
                    double dist = r.path("distance").asDouble(0);
                    double dur = r.path("duration").asDouble(0);
                    List<NavigationStepDto> steps = parseOsrmSteps(r, coords);
                    String summary = idx == 0 ? "Primary road route" : "Alternative " + idx;
                    parsed.add(new DirectionsRouteDto(
                        "osrm-" + idx,
                        idx,
                        summary,
                        "osrm",
                        mode,
                        dist,
                        dur,
                        BRIGHT_ROUTE_COLORS.get(idx % BRIGHT_ROUTE_COLORS.size()),
                        idx == 0,
                        coords,
                        steps
                    ));
                }
                if (!parsed.isEmpty()) {
                    return parsed;
                }
            } catch (Exception ex) {
                log.debug("OSRM endpoint failed ({}): {}", url, ex.getMessage());
            }
        }

        if (sawNoRouteResponse) {
            throw new BadRequestException(
                "ROUTE_UNAVAILABLE",
                "Destination is unreachable by road for " + mode + "."
            );
        }
        return List.of();
    }

    private static List<String> buildOsrmUrls(
        double originLat,
        double originLng,
        double destLat,
        double destLng,
        String mode
    ) {
        String coords = String.format(
            Locale.US,
            "%.6f,%.6f;%.6f,%.6f?overview=full&alternatives=3&geometries=geojson&steps=true",
            originLng,
            originLat,
            destLng,
            destLat
        );
        return switch (mode) {
            case "walking" -> List.of(
                "https://routing.openstreetmap.de/routed-foot/route/v1/driving/" + coords,
                "https://router.project-osrm.org/route/v1/foot/" + coords
            );
            case "bicycling" -> List.of(
                "https://routing.openstreetmap.de/routed-bike/route/v1/driving/" + coords,
                "https://router.project-osrm.org/route/v1/bike/" + coords
            );
            default -> List.of(
                "https://router.project-osrm.org/route/v1/driving/" + coords,
                "https://routing.openstreetmap.de/routed-car/route/v1/driving/" + coords
            );
        };
    }

    private static List<NavigationStepDto> parseOsrmSteps(JsonNode routeNode, List<RouteCoordinateDto> coords) {
        List<JsonNode> flatSteps = new ArrayList<>();
        JsonNode legs = routeNode.path("legs");
        if (legs.isArray()) {
            for (JsonNode leg : legs) {
                JsonNode steps = leg.path("steps");
                if (steps.isArray()) {
                    steps.forEach(flatSteps::add);
                }
            }
        }
        List<NavigationStepDto> result = new ArrayList<>();
        RouteCoordinateDto fallbackEnd = coords.get(coords.size() - 1);
        for (int i = 0; i < flatSteps.size(); i++) {
            JsonNode step = flatSteps.get(i);
            JsonNode loc = step.path("maneuver").path("location");
            if (!loc.isArray() || loc.size() < 2) {
                continue;
            }
            double startLng = loc.get(0).asDouble(Double.NaN);
            double startLat = loc.get(1).asDouble(Double.NaN);
            if (!Double.isFinite(startLat) || !Double.isFinite(startLng)) {
                continue;
            }
            double endLat = fallbackEnd.latitude();
            double endLng = fallbackEnd.longitude();
            if (i + 1 < flatSteps.size()) {
                JsonNode nextLoc = flatSteps.get(i + 1).path("maneuver").path("location");
                if (nextLoc.isArray() && nextLoc.size() >= 2) {
                    double nl0 = nextLoc.get(0).asDouble(Double.NaN);
                    double nl1 = nextLoc.get(1).asDouble(Double.NaN);
                    if (Double.isFinite(nl1) && Double.isFinite(nl0)) {
                        endLat = nl1;
                        endLng = nl0;
                    }
                }
            }
            String type = step.path("maneuver").path("type").asText("");
            String modifier = step.path("maneuver").path("modifier").asText("");
            int exitNum = step.path("maneuver").path("exit").asInt(0);
            String streetName = step.path("name").asText("").trim();
            String instruction = formatOsrmStepInstruction(type, modifier, streetName, exitNum);
            result.add(new NavigationStepDto(
                instruction,
                type.isEmpty() ? "continue" : type,
                modifier,
                streetName.isEmpty() ? null : streetName,
                step.path("distance").asDouble(0),
                step.path("duration").asDouble(0),
                startLat,
                startLng,
                endLat,
                endLng
            ));
        }
        return result;
    }

    private static String stripHtmlTags(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        return raw.replaceAll("<[^>]*>", " ")
            .replace("&nbsp;", " ")
            .replace("&amp;", "&")
            .replaceAll("\\s+", " ")
            .trim();
    }

    private static String formatOsrmStepInstruction(
        String rawType,
        String rawModifier,
        String rawStreet,
        int exitNumber
    ) {
        String type = rawType == null ? "" : rawType.toLowerCase(Locale.ROOT);
        String modifier = rawModifier == null ? "" : rawModifier.toLowerCase(Locale.ROOT);
        String street = rawStreet == null ? "" : rawStreet.trim();
        String onto = street.isEmpty() ? "" : " onto " + street;

        if ("arrive".equals(type)) {
            return street.isEmpty() ? "Arrive at destination" : "Arrive at " + street;
        }
        if ("depart".equals(type)) {
            return street.isEmpty() ? "Start on route" : "Head out on " + street;
        }
        if ("roundabout".equals(type) || "rotary".equals(type)) {
            return exitNumber > 0
                ? "At roundabout, take exit " + exitNumber + onto
                : "Enter roundabout" + onto;
        }
        if ("fork".equals(type)) {
            if (modifier.contains("left")) return "Keep left at fork" + onto;
            if (modifier.contains("right")) return "Keep right at fork" + onto;
        }
        if (modifier.contains("uturn")) return "Make a U-turn" + onto;
        if (modifier.contains("sharp left")) return "Turn sharp left" + onto;
        if (modifier.contains("sharp right")) return "Turn sharp right" + onto;
        if (modifier.contains("slight left")) return "Keep slight left" + onto;
        if (modifier.contains("slight right")) return "Keep slight right" + onto;
        if (modifier.contains("left")) return "Turn left" + onto;
        if (modifier.contains("right")) return "Turn right" + onto;
        return street.isEmpty() ? "Continue straight" : "Continue onto " + street;
    }

    static List<RouteCoordinateDto> decodeGooglePolyline(String encoded) {
        List<RouteCoordinateDto> points = new ArrayList<>();
        if (encoded == null || encoded.isBlank()) {
            return points;
        }
        int index = 0;
        int len = encoded.length();
        int lat = 0;
        int lng = 0;

        while (index < len) {
            int result = 0;
            int shift = 0;
            int b;
            do {
                b = encoded.charAt(index++) - 63;
                result |= (b & 0x1f) << shift;
                shift += 5;
            } while (b >= 0x20 && index < len);
            int dlat = ((result & 1) != 0) ? ~(result >> 1) : (result >> 1);
            lat += dlat;

            result = 0;
            shift = 0;
            do {
                b = encoded.charAt(index++) - 63;
                result |= (b & 0x1f) << shift;
                shift += 5;
            } while (b >= 0x20 && index < len);
            int dlng = ((result & 1) != 0) ? ~(result >> 1) : (result >> 1);
            lng += dlng;

            points.add(new RouteCoordinateDto(lat / 1e5d, lng / 1e5d));
        }
        return points;
    }

    private static String normalizeMode(String rawMode) {
        if (rawMode == null || rawMode.isBlank()) {
            return "driving";
        }
        return switch (rawMode.trim().toLowerCase(Locale.ROOT)) {
            case "walking", "walk", "foot" -> "walking";
            case "bicycling", "bike", "cycling" -> "bicycling";
            case "driving", "drive", "car" -> "driving";
            default -> throw new BadRequestException(
                "INVALID_TRAVEL_MODE",
                "Travel mode must be driving, walking, or bicycling."
            );
        };
    }

    private static void validateCoordinate(double lat, double lng, String label) {
        if (!Double.isFinite(lat) || !Double.isFinite(lng) || lat < -90.0 || lat > 90.0 || lng < -180.0 || lng > 180.0) {
            throw new BadRequestException(
                "INVALID_COORDINATES",
                "Valid latitude and longitude are required for " + label + "."
            );
        }
    }
}
