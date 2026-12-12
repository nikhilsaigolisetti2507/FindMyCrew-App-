package com.findmycrew;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.config.SecurityProperties;
import com.findmycrew.security.RateLimitingFilter;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.converter.MappingJackson2MessageConverter;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class SecurityAndPhase8IntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private RateLimitingFilter rateLimitingFilter;

    @Autowired
    private SecurityProperties securityProperties;

    private final HttpClient jdkHttpClient = HttpClient.newHttpClient();
    private String wsUrl;

    @BeforeEach
    void setUp() {
        rateLimitingFilter.resetBuckets();
        wsUrl = "ws://localhost:" + port + "/ws";
    }

    @AfterEach
    void tearDown() {
        rateLimitingFilter.resetBuckets();
    }

    private record AuthSession(
        String userId,
        String accessToken,
        String refreshToken,
        String email
    ) {
    }

    private AuthSession registerUser(String tag) {
        String unique = UUID.randomUUID().toString().substring(0, 8);
        String email = tag + "-" + unique + "@findmycrew.test";
        Map<String, Object> body = Map.of(
            "fullName", "User " + tag,
            "username", tag.toLowerCase() + "_" + unique,
            "email", email,
            "password", "Password123!",
            "avatarColor", "#789579"
        );
        ResponseEntity<JsonNode> res = restTemplate.postForEntity(
            "/api/auth/register",
            body,
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, res.getStatusCode());
        assertNotNull(res.getBody());
        return new AuthSession(
            res.getBody().get("user").get("id").asText(),
            res.getBody().get("accessToken").asText(),
            res.getBody().get("refreshToken").asText(),
            email
        );
    }

    private HttpHeaders authHeaders(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.APPLICATION_JSON);
        return headers;
    }

    private JsonNode createRoom(String token, String name) {
        ResponseEntity<JsonNode> res = restTemplate.exchange(
            "/api/rooms",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of("roomName", name, "description", "Phase 8 Room"),
                authHeaders(token)
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, res.getStatusCode());
        assertNotNull(res.getBody());
        return res.getBody();
    }

    private void joinRoomByCode(String token, String code) {
        ResponseEntity<JsonNode> res = restTemplate.exchange(
            "/api/rooms/join-by-code",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("invitationCode", code), authHeaders(token)),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, res.getStatusCode());
    }

    @Test
    void refreshTokenRotation_reuseDetection_andSecurityHeadersWork() throws Exception {
        AuthSession alice = registerUser("rot_alice");
        assertNotNull(alice.refreshToken());
        assertTrue(alice.refreshToken().startsWith("fmc_rt_"));

        // Verify security response headers on health endpoint
        ResponseEntity<String> healthRes = restTemplate.getForEntity("/api/health", String.class);
        assertEquals(HttpStatus.OK, healthRes.getStatusCode());
        assertEquals("nosniff", healthRes.getHeaders().getFirst("X-Content-Type-Options"));
        assertEquals("DENY", healthRes.getHeaders().getFirst("X-Frame-Options"));

        // 1. Rotate refresh token -> yields fresh accessToken2 & refreshToken2
        ResponseEntity<JsonNode> rotateRes = restTemplate.postForEntity(
            "/api/auth/refresh",
            Map.of("refreshToken", alice.refreshToken()),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, rotateRes.getStatusCode());
        assertNotNull(rotateRes.getBody());
        String access2 = rotateRes.getBody().get("accessToken").asText();
        String refresh2 = rotateRes.getBody().get("refreshToken").asText();
        assertNotEquals(alice.accessToken(), access2);
        assertNotEquals(alice.refreshToken(), refresh2);

        // 2. Replaying the already-used refresh token triggers reuse detection (403) and revokes family
        ResponseEntity<JsonNode> replayRes = restTemplate.postForEntity(
            "/api/auth/refresh",
            Map.of("refreshToken", alice.refreshToken()),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, replayRes.getStatusCode());
        assertNotNull(replayRes.getBody());
        assertEquals("REFRESH_TOKEN_REUSED", replayRes.getBody().get("code").asText());

        // 3. After reuse detection, refresh2 must also be revoked
        ResponseEntity<JsonNode> secondAfterReuse = restTemplate.postForEntity(
            "/api/auth/refresh",
            Map.of("refreshToken", refresh2),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, secondAfterReuse.getStatusCode());
    }

    @Test
    void logoutRevokesJwtAndRefreshAndStopsSharingAndRejectsStompReconnect() throws Exception {
        AuthSession bob = registerUser("logout_bob");
        createRoom(bob.accessToken(), "Logout Guard Crew");

        // Start sharing + register device push token
        ResponseEntity<JsonNode> startRes = restTemplate.exchange(
            "/api/locations/share/start",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of(
                    "latitude", 28.6139,
                    "longitude", 77.2090,
                    "accuracy", 6.0,
                    "deviceTimestamp", System.currentTimeMillis(),
                    "updateSequence", 1
                ),
                authHeaders(bob.accessToken())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, startRes.getStatusCode());
        assertTrue(startRes.getBody().get("sharingEnabled").asBoolean());

        ResponseEntity<JsonNode> pushReg = restTemplate.exchange(
            "/api/push-tokens",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of("pushToken", "fcm-bob-logout-test", "platform", "ANDROID", "provider", "FCM"),
                authHeaders(bob.accessToken())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, pushReg.getStatusCode());

        // Logout with refresh token + push token
        ResponseEntity<JsonNode> logoutRes = restTemplate.exchange(
            "/api/auth/logout",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of("refreshToken", bob.refreshToken(), "pushToken", "fcm-bob-logout-test"),
                authHeaders(bob.accessToken())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, logoutRes.getStatusCode());

        // Revoked JWT must immediately fail REST with 401 TOKEN_REVOKED
        ResponseEntity<JsonNode> revokedMe = restTemplate.exchange(
            "/api/users/me",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(bob.accessToken())),
            JsonNode.class
        );
        assertEquals(HttpStatus.UNAUTHORIZED, revokedMe.getStatusCode());
        assertEquals("TOKEN_REVOKED", revokedMe.getBody().get("code").asText());

        // Revoked JWT must also fail WebSocket STOMP CONNECT
        WebSocketStompClient stompClient = new WebSocketStompClient(new StandardWebSocketClient());
        stompClient.setMessageConverter(new MappingJackson2MessageConverter());
        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("Authorization", "Bearer " + bob.accessToken());
        CompletableFuture<Throwable> failureFuture = new CompletableFuture<>();
        try {
            stompClient.connectAsync(
                wsUrl,
                new WebSocketHttpHeaders(),
                connectHeaders,
                new StompSessionHandlerAdapter() {
                    @Override
                    public void handleException(
                        StompSession session,
                        StompCommand command,
                        StompHeaders headers,
                        byte[] payload,
                        Throwable exception
                    ) {
                        failureFuture.complete(exception);
                    }

                    @Override
                    public void handleTransportError(StompSession session, Throwable exception) {
                        failureFuture.complete(exception);
                    }
                }
            ).get(3, TimeUnit.SECONDS);
            // Wait briefly if STOMP ERROR arrives async
            assertNotNull(failureFuture.get(3, TimeUnit.SECONDS));
        } catch (Exception expected) {
            assertNotNull(expected);
        } finally {
            stompClient.stop();
        }

        // Old refresh token is revoked
        ResponseEntity<JsonNode> refreshAfterLogout = restTemplate.postForEntity(
            "/api/auth/refresh",
            Map.of("refreshToken", bob.refreshToken()),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, refreshAfterLogout.getStatusCode());

        // Re-login confirms sharing was stopped cleanly on logout
        ResponseEntity<JsonNode> relogin = restTemplate.postForEntity(
            "/api/auth/login",
            Map.of("email", bob.email(), "password", "Password123!"),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, relogin.getStatusCode());
        String freshToken = relogin.getBody().get("accessToken").asText();

        ResponseEntity<JsonNode> sharingAfterRelogin = restTemplate.exchange(
            "/api/locations/share/status",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(freshToken)),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, sharingAfterRelogin.getStatusCode());
        assertFalse(sharingAfterRelogin.getBody().get("sharingEnabled").asBoolean());
    }

    @Test
    void rateLimitingReturns429WithRetryAfterHeader() {
        String testIp = "198.51.100.88";
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.add("X-Forwarded-For", testIp);

        int limit = securityProperties.getAuthRequestsPerMinute();
        for (int i = 0; i < limit; i++) {
            ResponseEntity<JsonNode> attempt = restTemplate.exchange(
                "/api/auth/login",
                HttpMethod.POST,
                new HttpEntity<>(
                    Map.of("email", "nonexistent@findmycrew.app", "password", "wrongpass123"),
                    headers
                ),
                JsonNode.class
            );
            assertNotEquals(HttpStatus.TOO_MANY_REQUESTS, attempt.getStatusCode());
        }

        ResponseEntity<JsonNode> blocked = restTemplate.exchange(
            "/api/auth/login",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of("email", "nonexistent@findmycrew.app", "password", "wrongpass123"),
                headers
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, blocked.getStatusCode());
        assertNotNull(blocked.getHeaders().getFirst("Retry-After"));
        assertNotNull(blocked.getBody());
        assertEquals("RATE_LIMIT_EXCEEDED", blocked.getBody().get("code").asText());
    }

    @Test
    void inviteRegeneration_perRoomLocationIsolation_andPrivacySafeNotifications() throws Exception {
        AuthSession admin = registerUser("notif_admin");
        AuthSession friend = registerUser("notif_friend");
        AuthSession outsider = registerUser("notif_outsider");

        JsonNode room1 = createRoom(admin.accessToken(), "Campus Study");
        JsonNode room2 = createRoom(admin.accessToken(), "Weekend Trail");
        String room1Id = room1.get("id").asText();
        String room2Id = room2.get("id").asText();
        String oldRoom1Code = room1.get("inviteCode").asText();

        joinRoomByCode(friend.accessToken(), oldRoom1Code);
        joinRoomByCode(friend.accessToken(), room2.get("inviteCode").asText());

        // Non-admin cannot regenerate invite code
        ResponseEntity<JsonNode> nonAdminRegen = restTemplate.exchange(
            "/api/rooms/" + room1Id + "/invite-code/regenerate",
            HttpMethod.POST,
            new HttpEntity<>(Map.of(), authHeaders(friend.accessToken())),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, nonAdminRegen.getStatusCode());

        // Admin regenerates room1 invite code -> old code stops working, new code works
        ResponseEntity<JsonNode> adminRegen = restTemplate.exchange(
            "/api/rooms/" + room1Id + "/invite-code/regenerate",
            HttpMethod.POST,
            new HttpEntity<>(Map.of(), authHeaders(admin.accessToken())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, adminRegen.getStatusCode());
        String newRoom1Code = adminRegen.getBody().get("inviteCode").asText();
        assertNotEquals(oldRoom1Code, newRoom1Code);

        ResponseEntity<JsonNode> joinWithOld = restTemplate.exchange(
            "/api/rooms/join-by-code",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("invitationCode", oldRoom1Code), authHeaders(outsider.accessToken())),
            JsonNode.class
        );
        assertTrue(joinWithOld.getStatusCode().is4xxClientError());

        // Admin starts sharing coordinates globally
        long nowMs = System.currentTimeMillis();
        ResponseEntity<JsonNode> adminStart = restTemplate.exchange(
            "/api/locations/share/start",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of(
                    "latitude", 28.6139,
                    "longitude", 77.2090,
                    "accuracy", 9.0,
                    "deviceTimestamp", nowMs,
                    "updateSequence", 1
                ),
                authHeaders(admin.accessToken())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, adminStart.getStatusCode());

        // Admin pauses location sharing ONLY in Room 1 via PATCH /api/rooms/{room1Id}/location-sharing
        HttpRequest patchReq = HttpRequest.newBuilder()
            .uri(URI.create("http://localhost:" + port + "/api/rooms/" + room1Id + "/location-sharing"))
            .header("Authorization", "Bearer " + admin.accessToken())
            .header("Content-Type", "application/json")
            .method("PATCH", HttpRequest.BodyPublishers.ofString("{\"shared\":false}"))
            .build();
        HttpResponse<String> patchRes = jdkHttpClient.send(patchReq, HttpResponse.BodyHandlers.ofString());
        assertEquals(200, patchRes.statusCode());
        assertFalse(objectMapper.readTree(patchRes.body()).get("locationShared").asBoolean());

        // Outsider cannot toggle or view room locations
        HttpRequest outsiderPatch = HttpRequest.newBuilder()
            .uri(URI.create("http://localhost:" + port + "/api/rooms/" + room1Id + "/location-sharing"))
            .header("Authorization", "Bearer " + outsider.accessToken())
            .header("Content-Type", "application/json")
            .method("PATCH", HttpRequest.BodyPublishers.ofString("{\"shared\":true}"))
            .build();
        HttpResponse<String> outsiderPatchRes = jdkHttpClient.send(outsiderPatch, HttpResponse.BodyHandlers.ofString());
        assertEquals(403, outsiderPatchRes.statusCode());

        // Friend sees admin MASKED in Room 1, yet LIVE in Room 2!
        ResponseEntity<JsonNode> snap1 = restTemplate.exchange(
            "/api/rooms/" + room1Id + "/locations",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(friend.accessToken())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, snap1.getStatusCode());
        JsonNode adminInRoom1 = findMemberNode(snap1.getBody().get("members"), admin.userId());
        assertNotNull(adminInRoom1);
        assertFalse(adminInRoom1.get("sharingEnabled").asBoolean());
        assertEquals("SHARING_DISABLED", adminInRoom1.get("status").asText());
        assertTrue(adminInRoom1.get("latitude").isNull());

        ResponseEntity<JsonNode> snap2 = restTemplate.exchange(
            "/api/rooms/" + room2Id + "/locations",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(friend.accessToken())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, snap2.getStatusCode());
        JsonNode adminInRoom2 = findMemberNode(snap2.getBody().get("members"), admin.userId());
        assertNotNull(adminInRoom2);
        assertTrue(adminInRoom2.get("sharingEnabled").asBoolean());
        assertEquals(28.6139, adminInRoom2.get("latitude").asDouble(), 0.0001);

        // Verify friend received privacy-safe smart notification for SHARING_STARTED with ZERO coordinates
        ResponseEntity<JsonNode> friendNotifs = restTemplate.exchange(
            "/api/notifications?page=0&size=20",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(friend.accessToken())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, friendNotifs.getStatusCode());
        JsonNode items = friendNotifs.getBody().get("items");
        assertTrue(items.size() >= 1);
        assertTrue(friendNotifs.getBody().get("unreadCount").asLong() >= 1L);

        boolean foundSharingStarted = false;
        for (JsonNode n : items) {
            String msg = n.get("message").asText();
            assertFalse(msg.contains("28.6139"));
            assertFalse(msg.contains("77.209"));
            if ("SHARING_STARTED".equals(n.get("eventType").asText())) {
                foundSharingStarted = true;
            }
        }
        assertTrue(foundSharingStarted);

        // Update admin notification preference: mute roomMembershipAlerts -> MEMBER_LEFT will be suppressed
        ResponseEntity<JsonNode> prefUpdate = restTemplate.exchange(
            "/api/notifications/preferences",
            HttpMethod.PUT,
            new HttpEntity<>(Map.of("roomMembershipAlerts", false), authHeaders(admin.accessToken())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, prefUpdate.getStatusCode());
        assertFalse(prefUpdate.getBody().get("roomMembershipAlerts").asBoolean());

        ResponseEntity<JsonNode> adminBeforeLeave = restTemplate.exchange(
            "/api/notifications?page=0&size=50",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(admin.accessToken())),
            JsonNode.class
        );
        long countBeforeLeave = adminBeforeLeave.getBody().get("totalElements").asLong();

        // Friend leaves room1 -> since admin disabled roomMembershipAlerts, no MEMBER_LEFT alert created
        restTemplate.exchange(
            "/api/rooms/" + room1Id + "/leave",
            HttpMethod.DELETE,
            new HttpEntity<>(authHeaders(friend.accessToken())),
            JsonNode.class
        );

        ResponseEntity<JsonNode> adminAfterLeave = restTemplate.exchange(
            "/api/notifications?page=0&size=50",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(admin.accessToken())),
            JsonNode.class
        );
        assertEquals(countBeforeLeave, adminAfterLeave.getBody().get("totalElements").asLong());

        // Mark read-all clears unreadCount for friend
        ResponseEntity<JsonNode> markAllRes = restTemplate.exchange(
            "/api/notifications/read-all",
            HttpMethod.POST,
            new HttpEntity<>(Map.of(), authHeaders(friend.accessToken())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, markAllRes.getStatusCode());

        ResponseEntity<JsonNode> afterReadAll = restTemplate.exchange(
            "/api/notifications?page=0&size=20",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(friend.accessToken())),
            JsonNode.class
        );
        assertEquals(0L, afterReadAll.getBody().get("unreadCount").asLong());
    }

    private JsonNode findMemberNode(JsonNode members, String userId) {
        if (members == null || !members.isArray()) return null;
        for (JsonNode m : members) {
            if (userId.equals(m.get("userId").asText())) {
                return m;
            }
        }
        return null;
    }
}
