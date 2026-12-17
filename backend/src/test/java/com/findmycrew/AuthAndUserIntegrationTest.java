package com.findmycrew;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.config.CorsProperties;
import com.findmycrew.config.JwtProperties;
import com.findmycrew.dto.ForgotPasswordRequest;
import com.findmycrew.dto.LoginRequest;
import com.findmycrew.dto.RegisterRequest;
import com.findmycrew.dto.ResetPasswordRequest;
import com.findmycrew.dto.UpdateProfileRequest;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.cors.CorsConfiguration;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class AuthAndUserIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JwtProperties jwtProperties;

    @Test
    void healthAndCorsPreflightForLocalDevOriginsWork() throws Exception {
        mockMvc.perform(get("/api/health"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("UP"))
            .andExpect(jsonPath("$.application").value("FindMyCrew"))
            .andExpect(jsonPath("$.demoEnabled").value(true))
            .andExpect(jsonPath("$.database.connected").value(true));

        mockMvc.perform(get("/api/health/details"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("UP"))
            .andExpect(jsonPath("$.application").value("FindMyCrew"))
            .andExpect(jsonPath("$.database.connected").value(true));

        for (String origin : new String[] {
            "http://localhost:8081",
            "http://127.0.0.1:8081",
            "http://192.168.55.106:8081",
            "https://s00wjj2l-8082.inc1.devtunnels.ms",
            "https://findmycrew.app"
        }) {
            mockMvc.perform(
                    options("/api/auth/login")
                        .header("Origin", origin)
                        .header("Access-Control-Request-Method", "POST")
                        .header("Access-Control-Request-Headers", "content-type,authorization")
                )
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", origin));

            // Preflight carrying an expired/malformed token must never be rejected by JWT filter
            mockMvc.perform(
                    options("/api/users/me")
                        .header("Origin", origin)
                        .header("Authorization", "Bearer malformed.expired.token")
                        .header("Access-Control-Request-Method", "GET")
                        .header("Access-Control-Request-Headers", "authorization")
                )
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", origin));
        }

        // Untrusted origins must be denied cleanly
        mockMvc.perform(
                options("/api/auth/login")
                    .header("Origin", "https://untrusted-site.example")
                    .header("Access-Control-Request-Method", "POST")
                    .header("Access-Control-Request-Headers", "content-type")
            )
            .andExpect(status().isForbidden())
            .andExpect(header().doesNotExist("Access-Control-Allow-Origin"));

        // Verify CorsProperties strips "*" and allows credentials only for explicit non-wildcard origins
        CorsProperties explicitProps = new CorsProperties();
        explicitProps.setAllowedOrigins(List.of("http://localhost:8081", "https://findmycrew.app", "*"));
        explicitProps.setFrontendTunnelOrigin("https://custom-8081.devtunnels.ms/");
        CorsConfiguration explicitCors = explicitProps.buildCorsConfiguration();
        assertThat(explicitCors.getAllowCredentials()).isTrue();
        assertThat(explicitCors.getAllowedOrigins())
            .containsExactly("http://localhost:8081", "https://findmycrew.app", "https://custom-8081.devtunnels.ms");

        CorsProperties patternProps = new CorsProperties();
        patternProps.setAllowedOrigins(List.of("http://localhost:8081", "https://*.devtunnels.ms"));
        CorsConfiguration patternCors = patternProps.buildCorsConfiguration();
        assertThat(patternCors.getAllowCredentials()).isFalse();
        assertThat(patternCors.getAllowedOriginPatterns()).contains("https://*.devtunnels.ms");

        // Non-existent account returns uniform 401 INVALID_CREDENTIALS (prevents email enumeration)
        mockMvc.perform(
                post("/api/auth/login")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(
                        new LoginRequest("missing.user@findmycrew.app", "crewSecret123")
                    ))
            )
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));

        // Demo login endpoint provisions demo user (BCrypt) and issues real JWT
        MvcResult demoResult = mockMvc.perform(post("/api/auth/demo-login"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.user.email").value("alex@findmycrew.app"))
            .andExpect(jsonPath("$.accessToken").isNotEmpty())
            .andReturn();

        String demoToken = objectMapper
            .readTree(demoResult.getResponse().getContentAsString())
            .get("accessToken")
            .asText();

        mockMvc.perform(
                get("/api/users/me")
                    .header("Authorization", "Bearer " + demoToken)
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.email").value("alex@findmycrew.app"));

        // Expired token returns clear TOKEN_EXPIRED code
        Instant expiredAt = Instant.now().minusSeconds(120);
        String expiredToken = Jwts.builder()
            .subject(UUID.randomUUID().toString())
            .issuedAt(Date.from(expiredAt.minusSeconds(60)))
            .expiration(Date.from(expiredAt))
            .signWith(Keys.hmacShaKeyFor(jwtProperties.getSecret().getBytes(StandardCharsets.UTF_8)))
            .compact();

        mockMvc.perform(
                get("/api/users/me")
                    .header("Authorization", "Bearer " + expiredToken)
            )
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value("TOKEN_EXPIRED"));
    }

    @Test
    void registerLoginProfileUpdateAndPasswordResetFlow() throws Exception {
        // 1. Protected endpoints reject unauthenticated access
        mockMvc.perform(get("/api/users/me"))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.status").value(401));

        // 2. Register a new user
        RegisterRequest registerReq = new RegisterRequest(
            "Elena Rostova",
            "elena.r",
            "elena@findmycrew.app",
            "crewSecret123",
            "#789579",
            null
        );

        MvcResult regResult = mockMvc.perform(
                post("/api/auth/register")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(registerReq))
            )
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.user.id").isNotEmpty())
            .andExpect(jsonPath("$.user.email").value("elena@findmycrew.app"))
            .andExpect(jsonPath("$.user.username").value("elena.r"))
            .andExpect(jsonPath("$.user.avatarInitials").value("ER"))
            .andExpect(jsonPath("$.accessToken").isNotEmpty())
            .andReturn();

        JsonNode regJson = objectMapper.readTree(regResult.getResponse().getContentAsString());
        String token = regJson.get("accessToken").asText();
        assertThat(regJson.get("user").has("passwordHash")).isFalse();

        // 3. Duplicate registration fails with 409 Conflict
        mockMvc.perform(
                post("/api/auth/register")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(registerReq))
            )
            .andExpect(status().isConflict());

        // 4. Fetch profile with JWT
        mockMvc.perform(
                get("/api/users/me")
                    .header("Authorization", "Bearer " + token)
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.fullName").value("Elena Rostova"));

        // 5. Update profile with JWT
        UpdateProfileRequest updateReq = new UpdateProfileRequest(
            "Elena Novak",
            "elena.novak",
            "Trail runner & map explorer.",
            "#4F8460",
            null
        );

        mockMvc.perform(
                put("/api/users/me")
                    .header("Authorization", "Bearer " + token)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(updateReq))
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.fullName").value("Elena Novak"))
            .andExpect(jsonPath("$.username").value("elena.novak"))
            .andExpect(jsonPath("$.avatarInitials").value("EN"));

        // 6. Login with wrong password returns 401 INVALID_CREDENTIALS
        mockMvc.perform(
                post("/api/auth/login")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(
                        new LoginRequest("elena@findmycrew.app", "wrongpass")
                    ))
            )
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));

        // 7. Forgot password + Reset password flow
        MvcResult forgotResult = mockMvc.perform(
                post("/api/auth/forgot-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(
                        new ForgotPasswordRequest("elena@findmycrew.app")
                    ))
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.devResetToken").isNotEmpty())
            .andReturn();

        String resetToken = objectMapper
            .readTree(forgotResult.getResponse().getContentAsString())
            .get("devResetToken")
            .asText();

        mockMvc.perform(
                post("/api/auth/reset-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(
                        new ResetPasswordRequest(resetToken, "newCrewPass99")
                    ))
            )
            .andExpect(status().isOk());

        // Reuse of spent token must fail
        mockMvc.perform(
                post("/api/auth/reset-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(
                        new ResetPasswordRequest(resetToken, "anotherPass99")
                    ))
            )
            .andExpect(status().isBadRequest());

        // Login with new password succeeds
        mockMvc.perform(
                post("/api/auth/login")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(
                        new LoginRequest("elena@findmycrew.app", "newCrewPass99")
                    ))
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.accessToken").isNotEmpty());
    }

    @Test
    void registerSupportsOptionalBioAndProfileAvatarOrSkip() throws Exception {
        byte[] minimalPng = new byte[] {
            (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
            0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
            0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
            0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, (byte) 0xC4, (byte) 0x89,
            0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44,
            (byte) 0xAE, 0x42, 0x60, (byte) 0x82
        };

        // 1. Register with optional bio
        RegisterRequest withBio = new RegisterRequest(
            "Priya Nair",
            "priya.nair",
            "priya@findmycrew.app",
            "crewSecret123",
            "#789579",
            null,
            true,
            "Weekend hiker and map organizer"
        );

        MvcResult bioRegRes = mockMvc.perform(
                post("/api/auth/register")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(withBio))
            )
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.user.bio").value("Weekend hiker and map organizer"))
            .andReturn();

        String priyaToken = objectMapper
            .readTree(bioRegRes.getResponse().getContentAsString())
            .get("accessToken")
            .asText();

        // 2. Upload cropped 1:1 avatar and attach to profile
        MvcResult avatarUploadRes = mockMvc.perform(
                multipart("/api/media/upload")
                    .file(new MockMultipartFile("file", "avatar.png", "image/png", minimalPng))
                    .param("category", "AVATAR")
                    .header("Authorization", "Bearer " + priyaToken)
            )
            .andExpect(status().isCreated())
            .andReturn();
        String avatarUrl = objectMapper
            .readTree(avatarUploadRes.getResponse().getContentAsString())
            .get("url")
            .asText();

        mockMvc.perform(
                put("/api/users/me")
                    .header("Authorization", "Bearer " + priyaToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(
                        new UpdateProfileRequest(
                            "Priya Nair",
                            "priya.nair",
                            "Weekend hiker and map organizer",
                            "#789579",
                            avatarUrl
                        )
                    ))
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.profileImageUrl").value(avatarUrl))
            .andExpect(jsonPath("$.bio").value("Weekend hiker and map organizer"));

        mockMvc.perform(
                get("/api/users/me")
                    .header("Authorization", "Bearer " + priyaToken)
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.profileImageUrl").value(avatarUrl))
            .andExpect(jsonPath("$.bio").value("Weekend hiker and map organizer"));

        // 3. Register skipping photo and bio still succeeds cleanly
        RegisterRequest skipOptional = new RegisterRequest(
            "Sam Rivera",
            "sam.rivera",
            "sam@findmycrew.app",
            "crewSecret123",
            "#2B2D2F",
            null,
            true,
            null
        );

        mockMvc.perform(
                post("/api/auth/register")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(skipOptional))
            )
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.user.fullName").value("Sam Rivera"))
            .andExpect(jsonPath("$.user.bio").doesNotExist())
            .andExpect(jsonPath("$.user.profileImageUrl").doesNotExist());

        // 4. Bio exceeding 240 characters rejected cleanly
        RegisterRequest oversizedBio = new RegisterRequest(
            "Too Long Bio",
            "long.bio",
            "longbio@findmycrew.app",
            "crewSecret123",
            "#789579",
            null,
            true,
            "x".repeat(245)
        );

        mockMvc.perform(
                post("/api/auth/register")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(oversizedBio))
            )
            .andExpect(status().isBadRequest());
    }
}
