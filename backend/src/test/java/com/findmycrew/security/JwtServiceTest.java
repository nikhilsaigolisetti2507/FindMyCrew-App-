package com.findmycrew.security;

import static org.assertj.core.api.Assertions.assertThat;

import com.findmycrew.config.JwtProperties;
import com.findmycrew.model.User;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class JwtServiceTest {

    private JwtService jwtService;

    @BeforeEach
    void setUp() {
        JwtProperties props = new JwtProperties();
        props.setSecret("unit-test-secret-key-with-at-least-32-bytes-length");
        props.setExpirationMs(3600_000L);
        jwtService = new JwtService(props);
        jwtService.init();
    }

    @Test
    void generatesAndValidatesTokenForUser() {
        User user = new User();
        user.setId(UUID.randomUUID());
        user.setEmail("maya@findmycrew.app");
        user.setUsername("maya.lin");

        JwtService.TokenResult result = jwtService.generateToken(user);

        assertThat(result.token()).isNotBlank();
        assertThat(jwtService.isTokenValid(result.token())).isTrue();
        assertThat(jwtService.extractUserId(result.token())).isEqualTo(user.getId());
    }

    @Test
    void rejectsTamperedOrMalformedTokens() {
        assertThat(jwtService.isTokenValid("not.a.jwt")).isFalse();
        assertThat(jwtService.isTokenValid("")).isFalse();
    }
}
