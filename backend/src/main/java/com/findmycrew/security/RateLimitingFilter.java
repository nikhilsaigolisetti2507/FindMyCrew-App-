package com.findmycrew.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.config.SecurityProperties;
import com.findmycrew.dto.ApiErrorResponse;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Lightweight per-client fixed-window rate limiter protecting sensitive authentication,
 * invitation brute-force, and location sync endpoints from abuse.
 */
@Component
public class RateLimitingFilter extends OncePerRequestFilter {

    private static final long WINDOW_MS = 60_000L;
    private static final int MAX_TRACKED_KEYS = 10_000;

    private record WindowBucket(long windowStartMs, AtomicInteger count) {
    }

    private final ConcurrentHashMap<String, WindowBucket> buckets = new ConcurrentHashMap<>();
    private final SecurityProperties securityProperties;
    private final ObjectMapper objectMapper;

    public RateLimitingFilter(
        SecurityProperties securityProperties,
        ObjectMapper objectMapper
    ) {
        this.securityProperties = securityProperties;
        this.objectMapper = objectMapper;
    }

    public void resetBuckets() {
        buckets.clear();
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        if (!securityProperties.isEnabled()) {
            return true;
        }
        if (HttpMethod.OPTIONS.matches(request.getMethod())) {
            return true;
        }
        String path = request.getRequestURI();
        return path == null
            || path.startsWith("/api/health")
            || path.startsWith("/ws");
    }

    @Override
    protected void doFilterInternal(
        HttpServletRequest request,
        HttpServletResponse response,
        FilterChain filterChain
    ) throws ServletException, IOException {
        String path = request.getRequestURI();
        LimitRule rule = resolveRule(path);
        if (rule == null || rule.limit <= 0) {
            filterChain.doFilter(request, response);
            return;
        }

        if (buckets.size() > MAX_TRACKED_KEYS) {
            long cutoff = System.currentTimeMillis() - WINDOW_MS;
            buckets.entrySet().removeIf(e -> e.getValue().windowStartMs() < cutoff);
        }

        String clientKey = resolveClientKey(request, rule.bucketPrefix);
        long now = System.currentTimeMillis();

        WindowBucket bucket = buckets.compute(clientKey, (k, existing) -> {
            if (existing == null || now - existing.windowStartMs() >= WINDOW_MS) {
                return new WindowBucket(now, new AtomicInteger(1));
            }
            existing.count().incrementAndGet();
            return existing;
        });

        int currentCount = bucket.count().get();
        if (currentCount > rule.limit) {
            long retryAfterSeconds = Math.max(
                1L,
                (WINDOW_MS - (now - bucket.windowStartMs()) + 999L) / 1000L
            );
            response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
            response.setHeader("Retry-After", String.valueOf(retryAfterSeconds));
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            ApiErrorResponse err = new ApiErrorResponse(
                Instant.now(),
                HttpStatus.TOO_MANY_REQUESTS.value(),
                HttpStatus.TOO_MANY_REQUESTS.getReasonPhrase(),
                "RATE_LIMIT_EXCEEDED",
                "Too many requests. Please wait before trying again.",
                path,
                Map.of("retryAfterSeconds", String.valueOf(retryAfterSeconds))
            );
            objectMapper.writeValue(response.getOutputStream(), err);
            return;
        }

        filterChain.doFilter(request, response);
    }

    private record LimitRule(String bucketPrefix, int limit) {
    }

    private LimitRule resolveRule(String path) {
        if (path.equals("/api/auth/refresh")) {
            return new LimitRule("auth-refresh", Math.max(60, securityProperties.getAuthRequestsPerMinute() * 2));
        }
        if (path.startsWith("/api/auth/") && !path.equals("/api/auth/logout")) {
            return new LimitRule("auth", securityProperties.getAuthRequestsPerMinute());
        }
        if (path.equals("/api/users/me/change-password") || path.startsWith("/api/users/me/email-change/")) {
            return new LimitRule("auth", securityProperties.getAuthRequestsPerMinute());
        }
        if (path.equals("/api/rooms/join-by-code")
            || path.equals("/api/rooms/join-by-qr")
            || (path.startsWith("/api/rooms/") && path.contains("/invitations"))
            || (path.startsWith("/api/rooms/") && path.endsWith("/invite-code/regenerate"))) {
            return new LimitRule("invite", securityProperties.getInviteRequestsPerMinute());
        }
        if (path.startsWith("/api/locations/")) {
            return new LimitRule("location", securityProperties.getLocationRequestsPerMinute());
        }
        return null;
    }

    private String resolveClientKey(HttpServletRequest request, String prefix) {
        String forwardedFor = request.getHeader("X-Forwarded-For");
        String ip = (forwardedFor != null && !forwardedFor.isBlank())
            ? forwardedFor.split(",")[0].trim()
            : request.getRemoteAddr();
        return prefix + ":" + (ip != null ? ip : "unknown");
    }
}
