package com.findmycrew.config;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.cors.CorsConfiguration;

@Configuration
@ConfigurationProperties(prefix = "app.cors")
public class CorsProperties {

    private static final List<String> SAFE_FALLBACK_ORIGINS = List.of(
        "http://localhost:8081",
        "http://127.0.0.1:8081",
        "https://findmycrew.app"
    );

    private List<String> allowedOrigins = new ArrayList<>();
    private String frontendTunnelOrigin = "";

    public List<String> getAllowedOrigins() {
        return allowedOrigins;
    }

    public void setAllowedOrigins(List<String> allowedOrigins) {
        this.allowedOrigins = allowedOrigins != null ? allowedOrigins : new ArrayList<>();
    }

    public String getFrontendTunnelOrigin() {
        return frontendTunnelOrigin;
    }

    public void setFrontendTunnelOrigin(String frontendTunnelOrigin) {
        this.frontendTunnelOrigin = frontendTunnelOrigin != null ? frontendTunnelOrigin : "";
    }

    public List<String> resolveAuthorizedOrigins() {
        Set<String> sanitized = new LinkedHashSet<>();

        for (String raw : allowedOrigins) {
            addIfSafeOrigin(sanitized, raw);
        }
        addIfSafeOrigin(sanitized, frontendTunnelOrigin);

        if (sanitized.isEmpty()) {
            sanitized.addAll(SAFE_FALLBACK_ORIGINS);
        }
        return List.copyOf(sanitized);
    }

    public CorsConfiguration buildCorsConfiguration() {
        List<String> origins = resolveAuthorizedOrigins();
        boolean containsPattern = origins.stream().anyMatch(origin -> origin.contains("*"));

        CorsConfiguration configuration = new CorsConfiguration();
        if (containsPattern) {
            configuration.setAllowedOriginPatterns(origins);
            // Never combine wildcard origin patterns with allowCredentials(true)
            configuration.setAllowCredentials(false);
        } else {
            configuration.setAllowedOrigins(origins);
            configuration.setAllowCredentials(true);
        }

        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(
            List.of("Authorization", "Content-Type", "Accept", "Origin", "X-Requested-With", "Cache-Control")
        );
        configuration.setExposedHeaders(List.of("Authorization", "Content-Type"));
        configuration.setMaxAge(3600L);
        return configuration;
    }

    private void addIfSafeOrigin(Set<String> target, String candidate) {
        if (candidate == null) {
            return;
        }
        String trimmed = candidate.trim().replaceAll("/+$", "");
        // Never allow unrestricted wildcard "*" CORS
        if (trimmed.isEmpty() || "*".equals(trimmed)) {
            return;
        }
        target.add(trimmed);
    }
}
