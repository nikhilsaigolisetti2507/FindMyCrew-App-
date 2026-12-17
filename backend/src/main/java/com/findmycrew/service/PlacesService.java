package com.findmycrew.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.dto.PlaceSearchResponseDto;
import com.findmycrew.dto.PlaceSearchSuggestionDto;
import com.findmycrew.exception.BadRequestException;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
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
 * Searches real geographical places (landmarks, restaurants, parks, streets, addresses)
 * using Google Places Text Search when configured, OpenStreetMap Nominatim with compliant
 * identification headers, and Photon Komoot as a resilient secondary OSM geocoder.
 * Never returns synthetic or hardcoded locations.
 */
@Service
public class PlacesService {

    private static final Logger log = LoggerFactory.getLogger(PlacesService.class);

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
    public PlacesService(
        ObjectMapper objectMapper,
        @Value("${app.maps.google-api-key:}") String googleMapsApiKey
    ) {
        this(objectMapper, googleMapsApiKey, defaultHttpFetcher());
    }

    PlacesService(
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
            .connectTimeout(Duration.ofSeconds(6))
            .build();
        return uri -> {
            HttpRequest req = HttpRequest.newBuilder(uri)
                .timeout(Duration.ofSeconds(8))
                .header("Accept", "application/json")
                .header("Accept-Language", "en")
                .header("User-Agent", "FindMyCrew/1.0 (https://findmycrew.app)")
                .GET()
                .build();
            HttpResponse<String> res = client.send(req, HttpResponse.BodyHandlers.ofString());
            return new HttpPayload(res.statusCode(), res.body());
        };
    }

    public PlaceSearchResponseDto searchPlaces(String rawQuery, Double lat, Double lng) {
        String cleanQuery = rawQuery != null ? rawQuery.trim() : "";
        if (cleanQuery.length() < 2) {
            throw new BadRequestException("INVALID_QUERY", "Enter at least 2 characters to search places.");
        }
        if (cleanQuery.length() > 160) {
            cleanQuery = cleanQuery.substring(0, 160);
        }

        boolean hasProximity = lat != null && lng != null
            && Double.isFinite(lat) && Double.isFinite(lng)
            && lat >= -90.0 && lat <= 90.0
            && lng >= -180.0 && lng <= 180.0;

        boolean sawRateLimit = false;
        boolean sawTimeout = false;
        String googleDeniedDetail = null;

        if (!googleMapsApiKey.isEmpty()) {
            try {
                List<PlaceSearchSuggestionDto> googleResults = fetchGoogleTextSearch(
                    cleanQuery,
                    hasProximity ? lat : null,
                    hasProximity ? lng : null
                );
                if (!googleResults.isEmpty()) {
                    return new PlaceSearchResponseDto(cleanQuery, "google", googleResults);
                }
            } catch (ProviderErrorException pex) {
                if ("RATE_LIMITED".equals(pex.code)) {
                    sawRateLimit = true;
                } else if ("TIMEOUT".equals(pex.code)) {
                    sawTimeout = true;
                } else if ("API_KEY_INVALID".equals(pex.code)) {
                    googleDeniedDetail = pex.getMessage();
                }
                log.warn("Google Places search fallback triggered: {} ({})", pex.code, pex.getMessage());
            } catch (Exception ex) {
                log.warn("Google Places request failed cleanly: {}", ex.getMessage());
            }
        }

        try {
            List<PlaceSearchSuggestionDto> nominatimResults = fetchNominatimSearch(
                cleanQuery,
                hasProximity ? lat : null,
                hasProximity ? lng : null
            );
            if (nominatimResults != null) {
                return new PlaceSearchResponseDto(cleanQuery, "nominatim", nominatimResults);
            }
        } catch (ProviderErrorException pex) {
            if ("RATE_LIMITED".equals(pex.code)) sawRateLimit = true;
            if ("TIMEOUT".equals(pex.code)) sawTimeout = true;
            log.warn("Nominatim search error ({}): {}", pex.code, pex.getMessage());
        } catch (Exception ex) {
            log.warn("Nominatim search unavailable: {}", ex.getMessage());
        }

        try {
            List<PlaceSearchSuggestionDto> photonResults = fetchPhotonSearch(
                cleanQuery,
                hasProximity ? lat : null,
                hasProximity ? lng : null
            );
            if (photonResults != null) {
                return new PlaceSearchResponseDto(cleanQuery, "photon", photonResults);
            }
        } catch (ProviderErrorException pex) {
            if ("RATE_LIMITED".equals(pex.code)) sawRateLimit = true;
            if ("TIMEOUT".equals(pex.code)) sawTimeout = true;
            log.warn("Photon search fallback error ({}): {}", pex.code, pex.getMessage());
        } catch (Exception ex) {
            log.warn("Photon search fallback unavailable: {}", ex.getMessage());
        }

        if (sawRateLimit) {
            throw new BadRequestException(
                "PLACE_SEARCH_RATE_LIMITED",
                "Location search is temporarily rate limited. Wait a few seconds and retry."
            );
        }
        if (sawTimeout) {
            throw new BadRequestException(
                "PLACE_SEARCH_TIMEOUT",
                "Location search timed out. Check internet connectivity and retry."
            );
        }
        if (googleDeniedDetail != null) {
            throw new BadRequestException(
                "PLACE_SEARCH_KEY_ERROR",
                googleDeniedDetail
            );
        }
        throw new BadRequestException(
            "PLACE_SEARCH_UNAVAILABLE",
            "Location search providers are temporarily unavailable. Please retry or use Current GPS Pin."
        );
    }

    private List<PlaceSearchSuggestionDto> fetchGoogleTextSearch(String query, Double lat, Double lng) {
        StringBuilder sb = new StringBuilder(
            "https://maps.googleapis.com/maps/api/place/textsearch/json?query="
        );
        sb.append(URLEncoder.encode(query, StandardCharsets.UTF_8));
        if (lat != null && lng != null) {
            sb.append(String.format(Locale.US, "&location=%.6f,%.6f&radius=50000", lat, lng));
        }
        sb.append("&key=").append(URLEncoder.encode(googleMapsApiKey, StandardCharsets.UTF_8));

        HttpPayload payload = invokeGet(sb.toString());
        if (payload.statusCode() == 429) {
            throw new ProviderErrorException("RATE_LIMITED", "Google Places rate limit exceeded.");
        }
        if (payload.statusCode() < 200 || payload.statusCode() >= 300 || payload.body() == null) {
            throw new ProviderErrorException("PROVIDER_ERROR", "Google Places returned HTTP " + payload.statusCode());
        }

        JsonNode root;
        try {
            root = objectMapper.readTree(payload.body());
        } catch (IOException ex) {
            throw new ProviderErrorException("PROVIDER_ERROR", "Malformed Google Places response.");
        }

        String status = root.path("status").asText("");
        if ("ZERO_RESULTS".equalsIgnoreCase(status)) {
            return List.of();
        }
        if ("OVER_QUERY_LIMIT".equalsIgnoreCase(status)) {
            throw new ProviderErrorException("RATE_LIMITED", "Google Places quota exceeded.");
        }
        if ("REQUEST_DENIED".equalsIgnoreCase(status)) {
            String errMsg = root.path("error_message").asText("Google Places API key rejected or billing disabled.");
            throw new ProviderErrorException("API_KEY_INVALID", errMsg);
        }
        if (!"OK".equalsIgnoreCase(status)) {
            throw new ProviderErrorException("PROVIDER_ERROR", "Google Places status=" + status);
        }

        List<PlaceSearchSuggestionDto> list = new ArrayList<>();
        JsonNode results = root.path("results");
        if (results.isArray()) {
            int limit = Math.min(7, results.size());
            for (int i = 0; i < limit; i++) {
                JsonNode item = results.get(i);
                JsonNode loc = item.path("geometry").path("location");
                double itemLat = loc.path("lat").asDouble(Double.NaN);
                double itemLng = loc.path("lng").asDouble(Double.NaN);
                if (!Double.isFinite(itemLat) || !Double.isFinite(itemLng)) {
                    continue;
                }
                String placeId = item.path("place_id").asText("g-" + i);
                String name = item.path("name").asText("").trim();
                String addr = item.path("formatted_address").asText("").trim();
                if (name.isEmpty()) {
                    name = addr.isEmpty() ? "Shared Destination" : addr.split(",")[0].trim();
                }
                if (addr.isEmpty()) {
                    addr = name;
                }
                list.add(new PlaceSearchSuggestionDto(
                    "google-" + placeId,
                    placeId,
                    name,
                    addr,
                    itemLat,
                    itemLng,
                    "google"
                ));
            }
        }
        return list;
    }

    private List<PlaceSearchSuggestionDto> fetchNominatimSearch(String query, Double lat, Double lng) {
        StringBuilder sb = new StringBuilder(
            "https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=7"
        );
        if (lat != null && lng != null) {
            sb.append(String.format(
                Locale.US,
                "&viewbox=%.4f,%.4f,%.4f,%.4f",
                lng - 0.8,
                lat + 0.8,
                lng + 0.8,
                lat - 0.8
            ));
        }
        sb.append("&q=").append(URLEncoder.encode(query, StandardCharsets.UTF_8));

        HttpPayload payload = invokeGet(sb.toString());
        if (payload.statusCode() == 429) {
            throw new ProviderErrorException("RATE_LIMITED", "OpenStreetMap Nominatim rate limit reached.");
        }
        if (payload.statusCode() < 200 || payload.statusCode() >= 300 || payload.body() == null) {
            throw new ProviderErrorException("PROVIDER_ERROR", "Nominatim returned HTTP " + payload.statusCode());
        }

        JsonNode items;
        try {
            items = objectMapper.readTree(payload.body());
        } catch (IOException ex) {
            throw new ProviderErrorException("PROVIDER_ERROR", "Malformed Nominatim JSON response.");
        }
        if (!items.isArray()) {
            return List.of();
        }

        List<PlaceSearchSuggestionDto> results = new ArrayList<>();
        for (JsonNode item : items) {
            double itemLat = item.path("lat").asDouble(Double.NaN);
            double itemLng = item.path("lon").asDouble(Double.NaN);
            if (!Double.isFinite(itemLat) || !Double.isFinite(itemLng)) {
                continue;
            }
            String displayName = item.path("display_name").asText("").trim();
            String name = item.path("name").asText("").trim();
            if (name.isEmpty()) {
                name = !displayName.isEmpty() ? displayName.split(",")[0].trim() : "Shared Destination";
            }
            String address = !displayName.isEmpty() ? displayName : name;
            String placeId = item.hasNonNull("osm_id")
                ? item.path("osm_id").asText()
                : item.path("place_id").asText("nom-" + results.size());
            results.add(new PlaceSearchSuggestionDto(
                "nom-" + item.path("place_id").asText(placeId),
                placeId,
                name,
                address,
                itemLat,
                itemLng,
                "nominatim"
            ));
        }
        return results;
    }

    private List<PlaceSearchSuggestionDto> fetchPhotonSearch(String query, Double lat, Double lng) {
        StringBuilder sb = new StringBuilder("https://photon.komoot.io/api/?limit=7&q=");
        sb.append(URLEncoder.encode(query, StandardCharsets.UTF_8));
        if (lat != null && lng != null) {
            sb.append(String.format(Locale.US, "&lat=%.6f&lon=%.6f", lat, lng));
        }

        HttpPayload payload = invokeGet(sb.toString());
        if (payload.statusCode() == 429) {
            throw new ProviderErrorException("RATE_LIMITED", "Geocoder rate limit reached.");
        }
        if (payload.statusCode() < 200 || payload.statusCode() >= 300 || payload.body() == null) {
            throw new ProviderErrorException("PROVIDER_ERROR", "Photon returned HTTP " + payload.statusCode());
        }

        JsonNode root;
        try {
            root = objectMapper.readTree(payload.body());
        } catch (IOException ex) {
            throw new ProviderErrorException("PROVIDER_ERROR", "Malformed Photon JSON response.");
        }

        JsonNode features = root.path("features");
        if (!features.isArray()) {
            return List.of();
        }

        List<PlaceSearchSuggestionDto> results = new ArrayList<>();
        for (int i = 0; i < features.size(); i++) {
            JsonNode feat = features.get(i);
            JsonNode coords = feat.path("geometry").path("coordinates");
            if (!coords.isArray() || coords.size() < 2) {
                continue;
            }
            double itemLng = coords.get(0).asDouble(Double.NaN);
            double itemLat = coords.get(1).asDouble(Double.NaN);
            if (!Double.isFinite(itemLat) || !Double.isFinite(itemLng)) {
                continue;
            }
            JsonNode props = feat.path("properties");
            String name = props.path("name").asText("").trim();
            String street = props.path("street").asText("").trim();
            String city = props.path("city").asText("").trim();
            String state = props.path("state").asText("").trim();
            String country = props.path("country").asText("").trim();

            List<String> parts = new ArrayList<>();
            if (!name.isEmpty()) parts.add(name);
            if (!street.isEmpty() && !street.equalsIgnoreCase(name)) parts.add(street);
            if (!city.isEmpty()) parts.add(city);
            if (!state.isEmpty()) parts.add(state);
            if (!country.isEmpty()) parts.add(country);

            String primary = !name.isEmpty()
                ? name
                : (!street.isEmpty() ? street : (!city.isEmpty() ? city : "Shared Destination"));
            String address = parts.isEmpty() ? primary : String.join(", ", parts);
            String osmId = props.path("osm_id").asText("ph-" + i);
            results.add(new PlaceSearchSuggestionDto(
                "photon-" + osmId + "-" + i,
                osmId,
                primary,
                address,
                itemLat,
                itemLng,
                "nominatim"
            ));
        }
        return results;
    }

    private HttpPayload invokeGet(String url) {
        try {
            return httpFetcher.get(URI.create(url));
        } catch (HttpTimeoutException tex) {
            throw new ProviderErrorException("TIMEOUT", "Location search request timed out.");
        } catch (InterruptedException iex) {
            Thread.currentThread().interrupt();
            throw new ProviderErrorException("TIMEOUT", "Location search interrupted.");
        } catch (IOException ioex) {
            throw new ProviderErrorException("PROVIDER_ERROR", ioex.getMessage());
        }
    }

    private static final class ProviderErrorException extends RuntimeException {
        private final String code;

        private ProviderErrorException(String code, String message) {
            super(message);
            this.code = code;
        }
    }
}
