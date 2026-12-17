package com.findmycrew.security;

import com.findmycrew.config.JwtProperties;
import com.findmycrew.model.User;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import jakarta.annotation.PostConstruct;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.UUID;
import javax.crypto.SecretKey;
import org.springframework.stereotype.Service;

@Service
public class JwtService {

    private final JwtProperties properties;
    private SecretKey signingKey;

    public JwtService(JwtProperties properties) {
        this.properties = properties;
    }

    @PostConstruct
    void init() {
        String secret = properties.getSecret();
        if (secret == null || secret.getBytes(StandardCharsets.UTF_8).length < 32) {
            throw new IllegalStateException(
                "app.jwt.secret (JWT_SECRET) must be configured with at least 32 bytes."
            );
        }
        this.signingKey = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
    }

    public record TokenResult(String token, Instant expiresAt) {
    }

    public TokenResult generateToken(User user) {
        Instant issuedAt = Instant.now();
        Instant expiresAt = issuedAt.plusMillis(properties.getExpirationMs());
        String jti = UUID.randomUUID().toString();
        var builder = Jwts.builder()
            .id(jti)
            .subject(user.getId().toString())
            .claim("email", user.getEmail())
            .claim("username", user.getUsername());
        if (user.getActiveSessionId() != null && !user.getActiveSessionId().isBlank()) {
            builder.claim("sid", user.getActiveSessionId());
        }
        String token = builder
            .issuedAt(Date.from(issuedAt))
            .expiration(Date.from(expiresAt))
            .signWith(signingKey)
            .compact();
        return new TokenResult(token, expiresAt);
    }

    public String extractJti(Claims claims) {
        return claims != null ? claims.getId() : null;
    }

    public String extractSessionId(Claims claims) {
        return claims != null ? claims.get("sid", String.class) : null;
    }

    public UUID extractUserId(String token) {
        Claims claims = parseClaims(token);
        return UUID.fromString(claims.getSubject());
    }

    public Claims parseClaims(String token) {
        return Jwts.parser()
            .verifyWith(signingKey)
            .build()
            .parseSignedClaims(token)
            .getPayload();
    }

    public boolean isTokenValid(String token) {
        try {
            parseClaims(token);
            return true;
        } catch (JwtException | IllegalArgumentException ex) {
            return false;
        }
    }
}
