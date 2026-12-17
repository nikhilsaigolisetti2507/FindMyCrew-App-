package com.findmycrew;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.dto.CreateInvitationRequest;
import com.findmycrew.dto.JoinRoomRequest;
import com.findmycrew.repository.UserRepository;
import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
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
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class SingleDeviceInviteAndCrewRouteIntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    private String wsUrl;

    @BeforeEach
    void setUp() {
        wsUrl = "ws://localhost:" + port + "/ws";
    }

    private record AuthSession(String userId, String email, String token, String refreshToken) {}

    private AuthSession registerUser(String tag) {
        String uniq = UUID.randomUUID().toString().substring(0, 8);
        String email = tag + "_" + uniq + "@findmycrew.test";
        ResponseEntity<JsonNode> res = restTemplate.postForEntity(
            "/api/auth/register",
            Map.of(
                "fullName", "User " + tag,
                "username", tag.toLowerCase() + "_" + uniq,
                "email", email,
                "password", "Password123!",
                "avatarColor", "#789579",
                "termsAccepted", true
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, res.getStatusCode());
        JsonNode body = res.getBody();
        assertNotNull(body);
        return new AuthSession(
            body.get("user").get("id").asText(),
            email,
            body.get("accessToken").asText(),
            body.get("refreshToken").asText()
        );
    }

    private AuthSession loginUser(String email, String password) {
        ResponseEntity<JsonNode> res = restTemplate.postForEntity(
            "/api/auth/login",
            Map.of("email", email, "password", password, "rememberMe", true),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, res.getStatusCode());
        JsonNode body = res.getBody();
        assertNotNull(body);
        return new AuthSession(
            body.get("user").get("id").asText(),
            email,
            body.get("accessToken").asText(),
            body.get("refreshToken").asText()
        );
    }

    private HttpHeaders authHeaders(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.APPLICATION_JSON);
        return headers;
    }

    private String createRoom(String token, String name) {
        ResponseEntity<JsonNode> res = restTemplate.postForEntity(
            "/api/rooms",
            new HttpEntity<>(
                Map.of(
                    "roomName", name,
                    "description", "Integration test room",
                    "iconName", "compass",
                    "accentColor", "#789579",
                    "requireApproval", false
                ),
                authHeaders(token)
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, res.getStatusCode());
        return res.getBody().get("id").asText();
    }

    private WebSocketStompClient createStompClient() {
        WebSocketStompClient client = new WebSocketStompClient(new StandardWebSocketClient());
        MappingJackson2MessageConverter converter = new MappingJackson2MessageConverter();
        converter.setObjectMapper(objectMapper);
        client.setMessageConverter(converter);
        return client;
    }

    private StompSession connectStomp(
        WebSocketStompClient client,
        String token,
        BlockingQueue<Throwable> errorQueue
    ) throws Exception {
        StompHeaders headers = new StompHeaders();
        headers.add("Authorization", "Bearer " + token);
        return client
            .connectAsync(
                wsUrl,
                new WebSocketHttpHeaders(),
                headers,
                new StompSessionHandlerAdapter() {
                    @Override
                    public void handleException(
                        StompSession session,
                        StompCommand command,
                        StompHeaders headers,
                        byte[] payload,
                        Throwable exception
                    ) {
                        errorQueue.offer(exception);
                    }

                    @Override
                    public void handleTransportError(StompSession session, Throwable exception) {
                        errorQueue.offer(exception);
                    }
                }
            )
            .get(5, TimeUnit.SECONDS);
    }

    @Test
    void regeneratingInvitationCodeInvalidatesPreviousCodesQrPayloadsAndHandlesRaces()
        throws Exception {
        AuthSession admin = registerUser("invadmin");
        AuthSession friend = registerUser("invfriend");
        AuthSession racer = registerUser("invracer");

        ResponseEntity<JsonNode> createRes = restTemplate.postForEntity(
            "/api/rooms",
            new HttpEntity<>(
                Map.of(
                    "roomName", "Invite Rotation Crew",
                    "description", "Testing single latest invitation code",
                    "iconName", "compass",
                    "accentColor", "#789579",
                    "requireApproval", false
                ),
                authHeaders(admin.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, createRes.getStatusCode());
        String roomId = createRes.getBody().get("id").asText();
        String code1 = createRes.getBody().get("inviteCode").asText();

        // Generate a second code via /invitations -> code1 must be replaced & invalidated immediately
        ResponseEntity<JsonNode> invite2Res = restTemplate.postForEntity(
            "/api/rooms/" + roomId + "/invitations",
            new HttpEntity<>(new CreateInvitationRequest(72, null, null, true), authHeaders(admin.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, invite2Res.getStatusCode());
        String code2 = invite2Res.getBody().get("invitationCode").asText();
        assertNotEquals(code1, code2);

        // Generate a third code via /invite-code/regenerate -> both code1 and code2 must become invalid
        ResponseEntity<JsonNode> regen3Res = restTemplate.postForEntity(
            "/api/rooms/" + roomId + "/invite-code/regenerate",
            new HttpEntity<>(authHeaders(admin.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, regen3Res.getStatusCode());
        String code3 = regen3Res.getBody().get("inviteCode").asText();
        assertNotEquals(code2, code3);

        // Listing invitations and room details must expose ONLY the single latest active code3
        ResponseEntity<JsonNode> listRes = restTemplate.exchange(
            "/api/rooms/" + roomId + "/invitations",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(admin.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, listRes.getStatusCode());
        assertEquals(1, listRes.getBody().size());
        assertEquals(code3, listRes.getBody().get(0).get("invitationCode").asText());
        assertEquals("findmycrew://join/" + code3, listRes.getBody().get(0).get("qrPayload").asText());

        ResponseEntity<JsonNode> detailsRes = restTemplate.exchange(
            "/api/rooms/" + roomId,
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(admin.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, detailsRes.getStatusCode());
        assertEquals(code3, detailsRes.getBody().get("room").get("inviteCode").asText());
        assertEquals(1, detailsRes.getBody().get("invitations").size());
        assertEquals(code3, detailsRes.getBody().get("invitations").get(0).get("invitationCode").asText());

        // Old code1, old code2, and their QR payloads must be rejected with 400 INVITATION_REVOKED
        for (String stalePayload : List.of(
            code1,
            "findmycrew://join/" + code1,
            code2,
            "findmycrew://join/" + code2
        )) {
            ResponseEntity<JsonNode> badJoin = restTemplate.postForEntity(
                "/api/rooms/join-by-qr",
                new HttpEntity<>(new JoinRoomRequest(stalePayload), authHeaders(friend.token())),
                JsonNode.class
            );
            assertEquals(HttpStatus.BAD_REQUEST, badJoin.getStatusCode());
            assertEquals("INVITATION_REVOKED", badJoin.getBody().get("code").asText());
        }

        // Latest QR code3 succeeds cleanly
        ResponseEntity<JsonNode> goodJoin = restTemplate.postForEntity(
            "/api/rooms/join-by-qr",
            new HttpEntity<>(new JoinRoomRequest("findmycrew://join/" + code3), authHeaders(friend.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, goodJoin.getStatusCode());
        assertEquals(roomId, goodJoin.getBody().get("room").get("id").asText());

        // Concurrent regeneration + join race with code3 must serialize without deadlocks/500s
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch go = new CountDownLatch(1);
        Future<ResponseEntity<JsonNode>> regenFuture = pool.submit(() -> {
            ready.countDown();
            go.await(3, TimeUnit.SECONDS);
            return restTemplate.postForEntity(
                "/api/rooms/" + roomId + "/invite-code/regenerate",
                new HttpEntity<>(authHeaders(admin.token())),
                JsonNode.class
            );
        });
        Future<ResponseEntity<JsonNode>> joinFuture = pool.submit(() -> {
            ready.countDown();
            go.await(3, TimeUnit.SECONDS);
            return restTemplate.postForEntity(
                "/api/rooms/join-by-code",
                new HttpEntity<>(new JoinRoomRequest(code3), authHeaders(racer.token())),
                JsonNode.class
            );
        });
        assertTrue(ready.await(3, TimeUnit.SECONDS));
        go.countDown();

        ResponseEntity<JsonNode> raceRegen = regenFuture.get(10, TimeUnit.SECONDS);
        ResponseEntity<JsonNode> raceJoin = joinFuture.get(10, TimeUnit.SECONDS);
        pool.shutdownNow();

        assertEquals(HttpStatus.OK, raceRegen.getStatusCode());
        String code4 = raceRegen.getBody().get("inviteCode").asText();
        assertNotEquals(code3, code4);
        assertTrue(
            raceJoin.getStatusCode() == HttpStatus.OK
                || raceJoin.getStatusCode() == HttpStatus.BAD_REQUEST
        );
        if (raceJoin.getStatusCode() == HttpStatus.BAD_REQUEST) {
            assertEquals("INVITATION_REVOKED", raceJoin.getBody().get("code").asText());
            ResponseEntity<JsonNode> joinLatest = restTemplate.postForEntity(
                "/api/rooms/join-by-code",
                new HttpEntity<>(new JoinRoomRequest(code4), authHeaders(racer.token())),
                JsonNode.class
            );
            assertEquals(HttpStatus.OK, joinLatest.getStatusCode());
        }
    }

    @Test
    void singleActiveDeviceLoginEvictsDeviceAOverWebSocketAndHttpAndKeepsOtherUsersUnaffected()
        throws Exception {
        AuthSession deviceA = registerUser("singledev");
        AuthSession otherUser = registerUser("otheruser");
        String roomId = createRoom(deviceA.token(), "Single Device Crew");

        WebSocketStompClient clientA = createStompClient();
        BlockingQueue<Throwable> errorsA = new LinkedBlockingQueue<>();
        StompSession stompA = connectStomp(clientA, deviceA.token(), errorsA);

        BlockingQueue<JsonNode> sessionEventsA = new LinkedBlockingQueue<>();
        stompA.subscribe(
            "/topic/users/" + deviceA.userId() + "/session",
            new StompFrameHandler() {
                @Override
                public Type getPayloadType(StompHeaders headers) {
                    return JsonNode.class;
                }

                @Override
                public void handleFrame(StompHeaders headers, Object payload) {
                    if (payload instanceof JsonNode node) {
                        sessionEventsA.offer(node);
                    }
                }
            }
        );
        stompA.subscribe(
            "/topic/rooms/" + roomId + "/locations",
            new StompFrameHandler() {
                @Override
                public Type getPayloadType(StompHeaders headers) {
                    return JsonNode.class;
                }

                @Override
                public void handleFrame(StompHeaders headers, Object payload) {}
            }
        );

        // Wait briefly so broker subscription registration settles
        Thread.sleep(150);

        // Device A works normally before Device B logs in
        ResponseEntity<JsonNode> meA = restTemplate.exchange(
            "/api/users/me",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(deviceA.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, meA.getStatusCode());

        // Same user logs in on Device B
        AuthSession deviceB = loginUser(deviceA.email(), "Password123!");
        assertNotEquals(deviceA.token(), deviceB.token());

        // Device A must immediately receive SESSION_REPLACED event via WebSocket
        JsonNode replacedEvt = sessionEventsA.poll(5, TimeUnit.SECONDS);
        assertNotNull(replacedEvt);
        assertEquals("SESSION_REPLACED", replacedEvt.get("eventType").asText());
        assertEquals(deviceA.userId(), replacedEvt.get("userId").asText());
        assertEquals(
            "Your account was logged in on another device. You have been logged out.",
            replacedEvt.get("message").asText()
        );

        // Device A's old HTTP token is rejected with 401 SESSION_REPLACED
        ResponseEntity<JsonNode> rejectedA = restTemplate.exchange(
            "/api/users/me",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(deviceA.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.UNAUTHORIZED, rejectedA.getStatusCode());
        assertEquals("SESSION_REPLACED", rejectedA.getBody().get("code").asText());
        assertEquals(
            "Your account was logged in on another device. You have been logged out.",
            rejectedA.getBody().get("message").asText()
        );

        // Device A's old refresh token is rejected with 403 SESSION_REPLACED
        ResponseEntity<JsonNode> refreshA = restTemplate.postForEntity(
            "/api/auth/refresh",
            Map.of("refreshToken", deviceA.refreshToken()),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, refreshA.getStatusCode());
        assertEquals("SESSION_REPLACED", refreshA.getBody().get("code").asText());

        // Device A cannot open a new STOMP connection using old tokenA
        WebSocketStompClient reconnectA = createStompClient();
        BlockingQueue<Throwable> reconnectErrs = new LinkedBlockingQueue<>();
        try {
            connectStomp(reconnectA, deviceA.token(), reconnectErrs);
            assertNotNull(reconnectErrs.poll(3, TimeUnit.SECONDS));
        } catch (Exception expected) {
            assertNotNull(expected);
        } finally {
            reconnectA.stop();
        }

        // Device B's new session & refresh rotation STILL work normally even after Device A failed
        ResponseEntity<JsonNode> meB = restTemplate.exchange(
            "/api/users/me",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(deviceB.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, meB.getStatusCode());

        ResponseEntity<JsonNode> refreshB = restTemplate.postForEntity(
            "/api/auth/refresh",
            Map.of("refreshToken", deviceB.refreshToken()),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, refreshB.getStatusCode());
        String rotatedTokenB = refreshB.getBody().get("accessToken").asText();
        ResponseEntity<JsonNode> meAfterRotateB = restTemplate.exchange(
            "/api/users/me",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(rotatedTokenB)),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, meAfterRotateB.getStatusCode());

        // Unrelated User C stays completely unaffected
        ResponseEntity<JsonNode> meC = restTemplate.exchange(
            "/api/users/me",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(otherUser.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, meC.getStatusCode());

        // Concurrent login stress: 3 parallel logins leave exactly ONE active token working
        ExecutorService loginPool = Executors.newFixedThreadPool(3);
        CountDownLatch ready = new CountDownLatch(3);
        CountDownLatch go = new CountDownLatch(1);
        List<Callable<AuthSession>> tasks = new ArrayList<>();
        for (int i = 0; i < 3; i++) {
            tasks.add(() -> {
                ready.countDown();
                go.await(3, TimeUnit.SECONDS);
                return loginUser(deviceA.email(), "Password123!");
            });
        }
        List<Future<AuthSession>> futures = tasks.stream().map(loginPool::submit).toList();
        assertTrue(ready.await(3, TimeUnit.SECONDS));
        go.countDown();
        List<AuthSession> sessions = new ArrayList<>();
        for (Future<AuthSession> f : futures) {
            sessions.add(f.get(10, TimeUnit.SECONDS));
        }
        loginPool.shutdownNow();

        AtomicInteger okCount = new AtomicInteger();
        AtomicInteger evictedCount = new AtomicInteger();
        for (AuthSession s : sessions) {
            ResponseEntity<JsonNode> probe = restTemplate.exchange(
                "/api/users/me",
                HttpMethod.GET,
                new HttpEntity<>(authHeaders(s.token())),
                JsonNode.class
            );
            if (probe.getStatusCode() == HttpStatus.OK) {
                okCount.incrementAndGet();
            } else {
                assertEquals(HttpStatus.UNAUTHORIZED, probe.getStatusCode());
                assertEquals("SESSION_REPLACED", probe.getBody().get("code").asText());
                evictedCount.incrementAndGet();
            }
        }
        assertEquals(1, okCount.get());
        assertEquals(2, evictedCount.get());
        assertFalse(userRepository.findActiveSessionIdById(UUID.fromString(deviceA.userId())).orElse("").isBlank());

        clientA.stop();
    }
}
