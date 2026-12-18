package com.findmycrew.controller;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Serves Android Digital Asset Links for verified HTTPS App Links (https://findmycrew.app/join/*
 * and https://findmycrew.app/reset-password) when SHA-256 signing fingerprints are configured.
 */
@RestController
public class WellKnownController {

    private static final String ANDROID_PACKAGE_NAME = "com.findmycrew.app";
    private static final Pattern SHA256_HEX_PATTERN = Pattern.compile("^[0-9A-Fa-f]{64}$");

    private final List<String> sha256Fingerprints;

    public WellKnownController(
        @Value("${app.app-links.android-sha256-fingerprints:}") String rawFingerprints
    ) {
        this.sha256Fingerprints = parseFingerprints(rawFingerprints);
    }

    @GetMapping(value = "/.well-known/assetlinks.json", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<List<Map<String, Object>>> getAndroidAssetLinks() {
        if (sha256Fingerprints.isEmpty()) {
            return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .contentType(MediaType.APPLICATION_JSON)
                .body(List.of());
        }

        Map<String, Object> target = new LinkedHashMap<>();
        target.put("namespace", "android_app");
        target.put("package_name", ANDROID_PACKAGE_NAME);
        target.put("sha256_cert_fingerprints", sha256Fingerprints);

        Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("relation", List.of("delegate_permission/common.handle_all_urls"));
        entry.put("target", target);

        return ResponseEntity.ok()
            .contentType(MediaType.APPLICATION_JSON)
            .body(List.of(entry));
    }

    static List<String> parseFingerprints(String rawFingerprints) {
        if (rawFingerprints == null || rawFingerprints.isBlank()) {
            return List.of();
        }
        List<String> valid = new ArrayList<>();
        for (String token : rawFingerprints.split(",")) {
            String hexOnly = token.trim().replace(":", "").toUpperCase(Locale.ROOT);
            if (!SHA256_HEX_PATTERN.matcher(hexOnly).matches()) {
                continue;
            }
            StringBuilder formatted = new StringBuilder(95);
            for (int i = 0; i < hexOnly.length(); i += 2) {
                if (i > 0) {
                    formatted.append(':');
                }
                formatted.append(hexOnly, i, i + 2);
            }
            String normalized = formatted.toString();
            if (!valid.contains(normalized)) {
                valid.add(normalized);
            }
        }
        return List.copyOf(valid);
    }
}
