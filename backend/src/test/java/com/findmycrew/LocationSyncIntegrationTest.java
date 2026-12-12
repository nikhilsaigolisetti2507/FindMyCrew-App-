package com.findmycrew;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.dto.LocationBroadcastEventDto;
import com.findmycrew.dto.LocationUpdateRequest;
import com.findmycrew.model.MemberLocationStatus;
import java.lang.reflect.Type;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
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
class LocationSyncIntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    private String wsUrl;

    @BeforeEach
    void setUp() {
        wsUrl = "ws://localhost:" + port + "/ws";
    }

    private record AuthSession(String userId, String token, String email) {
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
            new HttpEntity<>(Map.of("roomName", name, "description", "Test crew"), authHeaders(token)),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, res.getStatusCode());
        assertNotNull(res.getBody());
        return res.getBody();
    }

    private void joinRoomByCode(String token, String inviteCode) {
        ResponseEntity<JsonNode> res = restTemplate.exchange(
            "/api/rooms/join-by-code",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("invitationCode", inviteCode), authHeaders(token)),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, res.getStatusCode());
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
        String jwtToken,
        CompletableFuture<String> errorFuture
    ) throws Exception {
        StompHeaders connectHeaders = new StompHeaders();
        if (jwtToken != null) {
            connectHeaders.add("Authorization", "Bearer " + jwtToken);
        }
        return client.connectAsync(
            wsUrl,
            new WebSocketHttpHeaders(),
            connectHeaders,
            new StompSessionHandlerAdapter() {
                @Override
                public void handleFrame(StompHeaders headers, Object payload) {
                    String errMsg = headers.getFirst("message");
                    if (errMsg != null && !errorFuture.isDone()) {
                        errorFuture.complete(errMsg);
                    }
                }

                @Override
                public void handleException(
                    StompSession session,
                    StompCommand command,
                    StompHeaders headers,
                    byte[] payload,
                    Throwable exception
                ) {
                    if (!errorFuture.isDone()) {
                        errorFuture.complete(exception.getMessage());
                    }
                }

                @Override
                public void handleTransportError(StompSession session, Throwable exception) {
                    if (!errorFuture.isDone()) {
                        errorFuture.complete(exception.getMessage());
                    }
                }
            }
        ).get(5, TimeUnit.SECONDS);
    }

    @Test
    void defaultSharingOff_validation_outOfOrderRejection_andPrivacyClear() {
        AuthSession alice = registerUser("alice");
        AuthSession bob = registerUser("bob");
        AuthSession outsider = registerUser("outsider");

        // Sharing is OFF by default
        ResponseEntity<JsonNode> initialStatus = restTemplate.exchange(
            "/api/locations/share/status",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, initialStatus.getStatusCode());
        assertFalse(initialStatus.getBody().get("sharingEnabled").asBoolean());
        assertEquals("SHARING_DISABLED", initialStatus.getBody().get("status").asText());

        // Cannot start sharing without belonging to at least one room
        ResponseEntity<JsonNode> noRoomStart = restTemplate.exchange(
            "/api/locations/share/start",
            HttpMethod.POST,
            new HttpEntity<>(Map.of(), authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.BAD_REQUEST, noRoomStart.getStatusCode());

        // Alice creates Room 1, Bob joins Room 1
        JsonNode room = createRoom(alice.token(), "Coastal Crew");
        String roomId = room.get("id").asText();
        joinRoomByCode(bob.token(), room.get("inviteCode").asText());

        // Cannot send coordinates while sharing is OFF
        long nowMs = System.currentTimeMillis();
        ResponseEntity<JsonNode> updateWhileOff = restTemplate.exchange(
            "/api/locations/update",
            HttpMethod.PUT,
            new HttpEntity<>(
                Map.of(
                    "latitude", 37.7749,
                    "longitude", -122.4194,
                    "accuracy", 8.5,
                    "deviceTimestamp", nowMs,
                    "updateSequence", 1
                ),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, updateWhileOff.getStatusCode());

        // Enable sharing explicitly
        ResponseEntity<JsonNode> started = restTemplate.exchange(
            "/api/locations/share/start",
            HttpMethod.POST,
            new HttpEntity<>(Map.of(), authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, started.getStatusCode());
        assertTrue(started.getBody().get("sharingEnabled").asBoolean());
        assertEquals("LOCATION_UNAVAILABLE", started.getBody().get("status").asText());

        // Reject invalid latitude, negative accuracy, and old timestamp
        ResponseEntity<JsonNode> badLat = restTemplate.exchange(
            "/api/locations/update",
            HttpMethod.PUT,
            new HttpEntity<>(
                Map.of(
                    "latitude", 95.5,
                    "longitude", -122.4,
                    "accuracy", 10.0,
                    "deviceTimestamp", nowMs
                ),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.BAD_REQUEST, badLat.getStatusCode());

        ResponseEntity<JsonNode> negAcc = restTemplate.exchange(
            "/api/locations/update",
            HttpMethod.PUT,
            new HttpEntity<>(
                Map.of(
                    "latitude", 37.7,
                    "longitude", -122.4,
                    "accuracy", -4.0,
                    "deviceTimestamp", nowMs
                ),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.BAD_REQUEST, negAcc.getStatusCode());

        long twentyMinutesAgoMs = Instant.now().minus(20, ChronoUnit.MINUTES).toEpochMilli();
        ResponseEntity<JsonNode> staleFix = restTemplate.exchange(
            "/api/locations/update",
            HttpMethod.PUT,
            new HttpEntity<>(
                Map.of(
                    "latitude", 37.7,
                    "longitude", -122.4,
                    "accuracy", 10.0,
                    "deviceTimestamp", twentyMinutesAgoMs
                ),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.BAD_REQUEST, staleFix.getStatusCode());

        // Submit valid GPS update
        ResponseEntity<JsonNode> validFix = restTemplate.exchange(
            "/api/locations/update",
            HttpMethod.PUT,
            new HttpEntity<>(
                Map.of(
                    "latitude", 37.7749,
                    "longitude", -122.4194,
                    "accuracy", 7.2,
                    "speed", 1.4,
                    "deviceTimestamp", nowMs,
                    "updateSequence", 5
                ),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, validFix.getStatusCode());
        assertEquals("LIVE", validFix.getBody().get("status").asText());
        assertEquals(7.2, validFix.getBody().get("accuracy").asDouble(), 0.001);

        // Out-of-order older fix cannot overwrite newer fix
        ResponseEntity<JsonNode> outOfOrder = restTemplate.exchange(
            "/api/locations/update",
            HttpMethod.PUT,
            new HttpEntity<>(
                Map.of(
                    "latitude", 35.0,
                    "longitude", -120.0,
                    "accuracy", 5.0,
                    "deviceTimestamp", nowMs - 2000L,
                    "updateSequence", 4
                ),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.BAD_REQUEST, outOfOrder.getStatusCode());

        // Bob fetches room snapshot -> sees Alice's newest coordinates & Bob's sharing OFF
        ResponseEntity<JsonNode> bobSnapshot = restTemplate.exchange(
            "/api/rooms/" + roomId + "/locations/latest",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, bobSnapshot.getStatusCode());
        assertEquals(1, bobSnapshot.getBody().get("liveMemberCount").asInt());

        JsonNode aliceNode = null;
        for (JsonNode m : bobSnapshot.getBody().get("members")) {
            if (alice.userId().equals(m.get("userId").asText())) {
                aliceNode = m;
            }
        }
        assertNotNull(aliceNode);
        assertEquals(37.7749, aliceNode.get("latitude").asDouble(), 0.0001);
        assertEquals(7.2, aliceNode.get("accuracy").asDouble(), 0.001);

        // Outsider cannot read room locations (IDOR protection)
        ResponseEntity<JsonNode> outsiderRead = restTemplate.exchange(
            "/api/rooms/" + roomId + "/locations",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(outsider.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, outsiderRead.getStatusCode());

        // Alice stops sharing -> coordinates wiped immediately
        ResponseEntity<JsonNode> stopped = restTemplate.exchange(
            "/api/locations/share/stop",
            HttpMethod.POST,
            new HttpEntity<>(Map.of(), authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, stopped.getStatusCode());
        assertFalse(stopped.getBody().get("sharingEnabled").asBoolean());
        assertTrue(stopped.getBody().get("latestLocation").isNull());

        ResponseEntity<JsonNode> postStopSnapshot = restTemplate.exchange(
            "/api/rooms/" + roomId + "/locations",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(0, postStopSnapshot.getBody().get("liveMemberCount").asInt());
        for (JsonNode m : postStopSnapshot.getBody().get("members")) {
            assertFalse(m.get("sharingEnabled").asBoolean());
            assertTrue(m.get("latitude").isNull());
            assertTrue(m.get("longitude").isNull());
        }
    }

    @Test
    void webSocketSecurity_multiRoomBroadcast_disconnectOffline_andLeaveRevocation()
        throws Exception {
        AuthSession alice = registerUser("ws_alice");
        AuthSession bob = registerUser("ws_bob");
        AuthSession carol = registerUser("ws_carol");

        JsonNode room1 = createRoom(alice.token(), "Alpha Crew");
        String room1Id = room1.get("id").asText();
        joinRoomByCode(bob.token(), room1.get("inviteCode").asText());

        JsonNode room2 = createRoom(alice.token(), "Beta Crew");
        String room2Id = room2.get("id").asText();
        joinRoomByCode(carol.token(), room2.get("inviteCode").asText());

        // 1. Reject unauthenticated WebSocket CONNECT
        WebSocketStompClient unauthClient = createStompClient();
        CompletableFuture<String> unauthError = new CompletableFuture<>();
        assertThrows(Exception.class, () -> connectStomp(unauthClient, null, unauthError));

        // 2. Reject invalid JWT CONNECT
        WebSocketStompClient badTokenClient = createStompClient();
        CompletableFuture<String> badJwtError = new CompletableFuture<>();
        assertThrows(
            Exception.class,
            () -> connectStomp(badTokenClient, "not.a.valid.jwt", badJwtError)
        );

        // 3. Carol (member of Room 2 ONLY) must NOT be able to subscribe to Room 1
        WebSocketStompClient carolForbiddenClient = createStompClient();
        CompletableFuture<String> carolForbiddenError = new CompletableFuture<>();
        StompSession carolBadSession = connectStomp(
            carolForbiddenClient,
            carol.token(),
            carolForbiddenError
        );
        BlockingQueue<LocationBroadcastEventDto> carolForbiddenQueue = new LinkedBlockingQueue<>();
        carolBadSession.subscribe(
            "/topic/rooms/" + room1Id + "/locations",
            new StompFrameHandler() {
                @Override
                public Type getPayloadType(StompHeaders headers) {
                    return LocationBroadcastEventDto.class;
                }

                @Override
                public void handleFrame(StompHeaders headers, Object payload) {
                    carolForbiddenQueue.offer((LocationBroadcastEventDto) payload);
                }
            }
        );
        assertNotNull(carolForbiddenError.get(5, TimeUnit.SECONDS));

        // 4. Alice, Bob (Room 1), and Carol (Room 2) connect cleanly with valid JWTs
        WebSocketStompClient aliceClient = createStompClient();
        WebSocketStompClient bobClient = createStompClient();
        WebSocketStompClient carolClient = createStompClient();

        StompSession aliceSession = connectStomp(aliceClient, alice.token(), new CompletableFuture<>());
        StompSession bobSession = connectStomp(bobClient, bob.token(), new CompletableFuture<>());
        StompSession carolSession = connectStomp(carolClient, carol.token(), new CompletableFuture<>());

        BlockingQueue<LocationBroadcastEventDto> bobEvents = new LinkedBlockingQueue<>();
        BlockingQueue<LocationBroadcastEventDto> carolEvents = new LinkedBlockingQueue<>();

        bobSession.subscribe("/topic/rooms/" + room1Id + "/locations", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return LocationBroadcastEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                bobEvents.offer((LocationBroadcastEventDto) payload);
            }
        });

        carolSession.subscribe("/topic/rooms/" + room2Id + "/locations", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return LocationBroadcastEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                carolEvents.offer((LocationBroadcastEventDto) payload);
            }
        });

        // Allow SUBSCRIBE frames to register with SimpleBroker
        Thread.sleep(250);

        // 5. Client attempting direct publish to /topic/... must be rejected
        WebSocketStompClient spoofingClient = createStompClient();
        CompletableFuture<String> spoofError = new CompletableFuture<>();
        StompSession spoofSession = connectStomp(spoofingClient, bob.token(), spoofError);
        spoofSession.send(
            "/topic/rooms/" + room1Id + "/locations",
            new LocationBroadcastEventDto("SPOOFED", room1Id, bob.userId(), null, Instant.now())
        );
        assertNotNull(spoofError.get(5, TimeUnit.SECONDS));

        // 6. Alice starts sharing via REST and sends GPS update via STOMP /app destination
        restTemplate.exchange(
            "/api/locations/share/start",
            HttpMethod.POST,
            new HttpEntity<>(Map.of(), authHeaders(alice.token())),
            JsonNode.class
        );
        bobEvents.poll(2, TimeUnit.SECONDS); // SHARING_STARTED
        carolEvents.poll(2, TimeUnit.SECONDS); // SHARING_STARTED

        long fixTimeMs = System.currentTimeMillis();
        aliceSession.send(
            "/app/rooms/" + room1Id + "/location/update",
            new LocationUpdateRequest(
                37.7812,
                -122.4115,
                6.4,
                14.0,
                2.1,
                125.0,
                fixTimeMs,
                1L
            )
        );

        // Both Room 1 (Bob) and Room 2 (Carol) receive Alice's update automatically
        LocationBroadcastEventDto bobReceived = bobEvents.poll(5, TimeUnit.SECONDS);
        LocationBroadcastEventDto carolReceived = carolEvents.poll(5, TimeUnit.SECONDS);
        assertNotNull(bobReceived);
        assertNotNull(carolReceived);
        assertEquals("LOCATION_UPDATED", bobReceived.eventType());
        assertEquals("LOCATION_UPDATED", carolReceived.eventType());
        assertEquals(37.7812, bobReceived.memberLocation().latitude(), 0.0001);
        assertEquals(6.4, bobReceived.memberLocation().accuracy(), 0.01);
        assertEquals(MemberLocationStatus.LIVE, bobReceived.memberLocation().status());

        // Carol (not in Room 1) never received anything on Room 1 forbidden queue
        assertNull(carolForbiddenQueue.poll(300, TimeUnit.MILLISECONDS));

        // 7. Bob leaves Room 1 while keeping WebSocket open -> immediate outbound revocation
        ResponseEntity<JsonNode> leaveRes = restTemplate.exchange(
            "/api/rooms/" + room1Id + "/leave",
            HttpMethod.DELETE,
            new HttpEntity<>(authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, leaveRes.getStatusCode());
        bobEvents.clear();

        // Alice sends second update -> Carol (Room 2) gets it, Bob (left Room 1) gets ZERO frames
        aliceSession.send(
            "/app/rooms/" + room1Id + "/location/update",
            new LocationUpdateRequest(
                37.7825,
                -122.4101,
                5.5,
                15.0,
                1.8,
                130.0,
                fixTimeMs + 4000L,
                2L
            )
        );

        LocationBroadcastEventDto carolSecond = carolEvents.poll(5, TimeUnit.SECONDS);
        assertNotNull(carolSecond);
        assertEquals(37.7825, carolSecond.memberLocation().latitude(), 0.0001);
        assertNull(bobEvents.poll(500, TimeUnit.MILLISECONDS));

        // 8. Alice disconnects WebSocket abruptly while sharing is still ON -> Carol gets MEMBER_OFFLINE
        aliceSession.disconnect();
        LocationBroadcastEventDto offlineEvt = carolEvents.poll(5, TimeUnit.SECONDS);
        assertNotNull(offlineEvt);
        assertEquals("MEMBER_OFFLINE", offlineEvt.eventType());
        assertEquals(MemberLocationStatus.OFFLINE, offlineEvt.memberLocation().status());
        assertFalse(offlineEvt.memberLocation().online());

        if (bobSession.isConnected()) bobSession.disconnect();
        if (carolSession.isConnected()) carolSession.disconnect();
    }

    @Test
    void sharedRoomMap_multiMemberSnapshot_joinNotification_andReconnectRecovery()
        throws Exception {
        AuthSession userA = registerUser("map_a");
        AuthSession userB = registerUser("map_b");
        AuthSession userC = registerUser("map_c");

        JsonNode room = createRoom(userA.token(), "Shared Crew Map");
        String roomId = room.get("id").asText();
        String inviteCode = room.get("inviteCode").asText();
        joinRoomByCode(userB.token(), inviteCode);
        joinRoomByCode(userC.token(), inviteCode);

        WebSocketStompClient clientA = createStompClient();
        WebSocketStompClient clientB = createStompClient();
        WebSocketStompClient clientC = createStompClient();

        StompSession sessionA = connectStomp(clientA, userA.token(), new CompletableFuture<>());
        StompSession sessionB = connectStomp(clientB, userB.token(), new CompletableFuture<>());
        StompSession sessionC = connectStomp(clientC, userC.token(), new CompletableFuture<>());

        BlockingQueue<LocationBroadcastEventDto> aEvents = new LinkedBlockingQueue<>();
        BlockingQueue<LocationBroadcastEventDto> bEvents = new LinkedBlockingQueue<>();
        BlockingQueue<LocationBroadcastEventDto> cEvents = new LinkedBlockingQueue<>();

        sessionA.subscribe("/topic/rooms/" + roomId + "/locations", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return LocationBroadcastEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                aEvents.offer((LocationBroadcastEventDto) payload);
            }
        });
        sessionB.subscribe("/topic/rooms/" + roomId + "/locations", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return LocationBroadcastEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                bEvents.offer((LocationBroadcastEventDto) payload);
            }
        });
        sessionC.subscribe("/topic/rooms/" + roomId + "/locations", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return LocationBroadcastEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                cEvents.offer((LocationBroadcastEventDto) payload);
            }
        });

        Thread.sleep(250);

        // All 3 users explicitly start sharing and publish distinct GPS fixes
        for (AuthSession member : List.of(userA, userB, userC)) {
            restTemplate.exchange(
                "/api/locations/share/start",
                HttpMethod.POST,
                new HttpEntity<>(Map.of(), authHeaders(member.token())),
                JsonNode.class
            );
        }

        long ts = System.currentTimeMillis();
        sessionA.send(
            "/app/rooms/" + roomId + "/location/update",
            new LocationUpdateRequest(37.7749, -122.4194, 7.0, 12.0, 0.5, 10.0, ts, 1L)
        );
        sessionB.send(
            "/app/rooms/" + roomId + "/location/update",
            new LocationUpdateRequest(37.7795, -122.4142, 9.5, 15.0, 1.4, 85.0, ts, 1L)
        );
        sessionC.send(
            "/app/rooms/" + roomId + "/location/update",
            new LocationUpdateRequest(37.7688, -122.4265, 11.0, 18.0, 0.0, 0.0, ts, 1L)
        );

        Thread.sleep(350);

        // Snapshot returns ALL 3 members on the same shared room map with unique userIds & distinct coordinates
        ResponseEntity<JsonNode> snapshot = restTemplate.exchange(
            "/api/rooms/" + roomId + "/locations",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(userA.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, snapshot.getStatusCode());
        assertEquals(3, snapshot.getBody().get("totalMembers").asInt());
        assertEquals(3, snapshot.getBody().get("liveMemberCount").asInt());
        assertEquals(3, snapshot.getBody().get("members").size());

        // Clear queues before testing single-member movement, join notification, and reconnect recovery
        aEvents.clear();
        bEvents.clear();
        cEvents.clear();

        // User B moves -> A, B, and C receive User B's updated coordinates while A & C stay untouched in snapshot
        sessionB.send(
            "/app/rooms/" + roomId + "/location/update",
            new LocationUpdateRequest(37.7841, -122.4088, 6.0, 16.0, 2.5, 90.0, ts + 4000L, 2L)
        );

        LocationBroadcastEventDto aSawB = aEvents.poll(5, TimeUnit.SECONDS);
        LocationBroadcastEventDto cSawB = cEvents.poll(5, TimeUnit.SECONDS);
        assertNotNull(aSawB);
        assertNotNull(cSawB);
        assertEquals("LOCATION_UPDATED", aSawB.eventType());
        assertEquals(userB.userId(), aSawB.userId());
        assertEquals(37.7841, aSawB.memberLocation().latitude(), 0.0001);
        assertEquals(37.7841, cSawB.memberLocation().latitude(), 0.0001);

        // Verify snapshot still holds all 3 members with User A & C preserved
        ResponseEntity<JsonNode> afterMoveSnapshot = restTemplate.exchange(
            "/api/rooms/" + roomId + "/locations",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(userC.token())),
            JsonNode.class
        );
        assertEquals(3, afterMoveSnapshot.getBody().get("liveMemberCount").asInt());

        // New member User D joins while room subscribers are watching -> MEMBER_JOINED_ROOM emitted immediately
        aEvents.clear();
        AuthSession userD = registerUser("map_d");
        joinRoomByCode(userD.token(), inviteCode);

        LocationBroadcastEventDto joinedEvt = aEvents.poll(5, TimeUnit.SECONDS);
        assertNotNull(joinedEvt);
        assertEquals("MEMBER_JOINED_ROOM", joinedEvt.eventType());
        assertEquals(userD.userId(), joinedEvt.userId());
        assertFalse(joinedEvt.memberLocation().sharingEnabled());

        // User A drops WebSocket while stationary & sharing ON -> offline broadcast, then reconnect recovers LIVE
        cEvents.clear();
        sessionA.disconnect();
        LocationBroadcastEventDto aOffline = cEvents.poll(5, TimeUnit.SECONDS);
        assertNotNull(aOffline);
        assertEquals("MEMBER_OFFLINE", aOffline.eventType());
        assertEquals(userA.userId(), aOffline.userId());

        StompSession sessionAReconnected = connectStomp(clientA, userA.token(), new CompletableFuture<>());
        LocationBroadcastEventDto aRecovered = cEvents.poll(5, TimeUnit.SECONDS);
        assertNotNull(aRecovered);
        assertEquals("LOCATION_UPDATED", aRecovered.eventType());
        assertEquals(userA.userId(), aRecovered.userId());
        assertTrue(aRecovered.memberLocation().online());
        assertEquals(MemberLocationStatus.LIVE, aRecovered.memberLocation().status());
        assertEquals(37.7749, aRecovered.memberLocation().latitude(), 0.0001);

        if (sessionAReconnected.isConnected()) sessionAReconnected.disconnect();
        if (sessionB.isConnected()) sessionB.disconnect();
        if (sessionC.isConnected()) sessionC.disconnect();
    }

    @Test
    void offlineBatchSyncChronologicalDedupNeverOverwritesNewerAndBroadcastsBufferedStatus() throws Exception {
        AuthSession userA = registerUser("batch_a");
        AuthSession userB = registerUser("batch_b");

        JsonNode room = createRoom(userA.token(), "Offline Sync Crew");
        String roomId = room.get("id").asText();
        String inviteCode = room.get("inviteCode").asText();
        joinRoomByCode(userB.token(), inviteCode);

        // 1. Batch sync is forbidden (403) while location sharing is OFF
        long nowMs = System.currentTimeMillis();
        Map<String, Object> blockedPayload = Map.of(
            "points", List.of(
                Map.of(
                    "clientFixId", "fix-blocked-1",
                    "latitude", 37.7749,
                    "longitude", -122.4194,
                    "accuracy", 9.0,
                    "deviceTimestamp", nowMs - 60_000L,
                    "updateSequence", 1L
                )
            )
        );
        ResponseEntity<JsonNode> blockedRes = restTemplate.exchange(
            "/api/locations/sync-batch",
            HttpMethod.POST,
            new HttpEntity<>(blockedPayload, authHeaders(userA.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, blockedRes.getStatusCode());

        // 2. Start sharing for User A & connect User B via WebSocket to verify live room broadcast
        restTemplate.exchange(
            "/api/locations/share/start",
            HttpMethod.POST,
            new HttpEntity<>(Map.of(), authHeaders(userA.token())),
            JsonNode.class
        );

        WebSocketStompClient clientB = createStompClient();
        StompSession sessionB = connectStomp(clientB, userB.token(), new CompletableFuture<>());
        BlockingQueue<LocationBroadcastEventDto> bEvents = new LinkedBlockingQueue<>();
        sessionB.subscribe("/topic/rooms/" + roomId + "/locations", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return LocationBroadcastEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                bEvents.add((LocationBroadcastEventDto) payload);
            }
        });
        Thread.sleep(250);
        bEvents.clear();

        // 3. Submit unsorted offline fixes + 1 stale (>24h old) fix in one batch
        long olderOfflineTs = nowMs - 180_000L;
        long newestOfflineTs = nowMs - 45_000L;
        long expiredTs = nowMs - (25L * 3600L * 1000L);

        Map<String, Object> batchPayload = Map.of(
            "points", List.of(
                Map.of(
                    "clientFixId", "fix-newest",
                    "latitude", 37.7810,
                    "longitude", -122.4110,
                    "accuracy", 6.5,
                    "altitude", 14.0,
                    "speed", 1.8,
                    "heading", 72.0,
                    "deviceTimestamp", newestOfflineTs,
                    "updateSequence", 2L
                ),
                Map.of(
                    "clientFixId", "fix-older",
                    "latitude", 37.7720,
                    "longitude", -122.4210,
                    "accuracy", 8.0,
                    "deviceTimestamp", olderOfflineTs,
                    "updateSequence", 1L
                ),
                Map.of(
                    "clientFixId", "fix-expired-25h",
                    "latitude", 37.7700,
                    "longitude", -122.4250,
                    "accuracy", 10.0,
                    "deviceTimestamp", expiredTs,
                    "updateSequence", 0L
                )
            )
        );

        ResponseEntity<JsonNode> syncRes = restTemplate.exchange(
            "/api/locations/sync-batch",
            HttpMethod.POST,
            new HttpEntity<>(batchPayload, authHeaders(userA.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, syncRes.getStatusCode());
        JsonNode syncBody = syncRes.getBody();
        assertNotNull(syncBody);
        assertEquals(3, syncBody.get("receivedCount").asInt());
        assertEquals(2, syncBody.get("acceptedCount").asInt());
        assertEquals(0, syncBody.get("duplicateCount").asInt());
        assertEquals(0, syncBody.get("ignoredOlderCount").asInt());
        assertEquals(1, syncBody.get("rejectedCount").asInt());
        assertEquals("fix-expired-25h", syncBody.get("rejectedFixIds").get(0).asText());

        // Latest location reflects fix-newest with BUFFERED status & original GPS deviceTimestamp
        JsonNode latestLoc = syncBody.get("latestLocation");
        assertEquals("BUFFERED", latestLoc.get("status").asText());
        assertTrue(latestLoc.get("buffered").asBoolean());
        assertEquals(37.7810, latestLoc.get("latitude").asDouble(), 0.0001);
        assertEquals(-122.4110, latestLoc.get("longitude").asDouble(), 0.0001);
        assertEquals(Instant.ofEpochMilli(newestOfflineTs), Instant.parse(latestLoc.get("deviceTimestamp").asText()));

        // User B receives WS LOCATION_UPDATED with BUFFERED status
        LocationBroadcastEventDto bSawBuffered = bEvents.poll(5, TimeUnit.SECONDS);
        assertNotNull(bSawBuffered);
        assertEquals("LOCATION_UPDATED", bSawBuffered.eventType());
        assertEquals(MemberLocationStatus.BUFFERED, bSawBuffered.memberLocation().status());
        assertTrue(bSawBuffered.memberLocation().buffered());
        assertEquals(37.7810, bSawBuffered.memberLocation().latitude(), 0.0001);

        // Room snapshot shows 1 sharing member, 0 liveMemberCount (since status is BUFFERED)
        ResponseEntity<JsonNode> snapshotRes = restTemplate.exchange(
            "/api/rooms/" + roomId + "/locations",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(userB.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, snapshotRes.getStatusCode());
        assertEquals(1, snapshotRes.getBody().get("sharingMemberCount").asInt());
        assertEquals(0, snapshotRes.getBody().get("liveMemberCount").asInt());

        // 4. Re-sending the exact same fix IDs is idempotent (duplicates=2, accepted=0)
        ResponseEntity<JsonNode> dupRes = restTemplate.exchange(
            "/api/locations/sync-batch",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("points", List.of(
                Map.of(
                    "clientFixId", "fix-older",
                    "latitude", 37.7720,
                    "longitude", -122.4210,
                    "accuracy", 8.0,
                    "deviceTimestamp", olderOfflineTs,
                    "updateSequence", 1L
                ),
                Map.of(
                    "clientFixId", "fix-newest",
                    "latitude", 37.7810,
                    "longitude", -122.4110,
                    "accuracy", 6.5,
                    "deviceTimestamp", newestOfflineTs,
                    "updateSequence", 2L
                )
            )), authHeaders(userA.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, dupRes.getStatusCode());
        assertEquals(0, dupRes.getBody().get("acceptedCount").asInt());
        assertEquals(2, dupRes.getBody().get("duplicateCount").asInt());

        // 5. Real live update transitions user from BUFFERED -> LIVE (buffered=false)
        long liveTs = System.currentTimeMillis();
        ResponseEntity<JsonNode> liveUpdateRes = restTemplate.exchange(
            "/api/locations/update",
            HttpMethod.PUT,
            new HttpEntity<>(
                new LocationUpdateRequest(37.7900, -122.4000, 5.0, 20.0, 1.2, 45.0, liveTs, 3L),
                authHeaders(userA.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, liveUpdateRes.getStatusCode());
        assertEquals("LIVE", liveUpdateRes.getBody().get("status").asText());
        assertFalse(liveUpdateRes.getBody().get("buffered").asBoolean());

        // 6. Late delayed buffered fix older than liveTs must NEVER overwrite the newer LIVE fix
        ResponseEntity<JsonNode> lateOlderRes = restTemplate.exchange(
            "/api/locations/sync-batch",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("points", List.of(
                Map.of(
                    "clientFixId", "fix-delayed-older",
                    "latitude", 37.7000,
                    "longitude", -122.5000,
                    "accuracy", 9.0,
                    "deviceTimestamp", liveTs - 90_000L,
                    "updateSequence", 4L
                )
            )), authHeaders(userA.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, lateOlderRes.getStatusCode());
        assertEquals(0, lateOlderRes.getBody().get("acceptedCount").asInt());
        assertEquals(1, lateOlderRes.getBody().get("ignoredOlderCount").asInt());
        assertEquals(37.7900, lateOlderRes.getBody().get("latestLocation").get("latitude").asDouble(), 0.0001);
        assertEquals("LIVE", lateOlderRes.getBody().get("latestLocation").get("status").asText());
        assertFalse(lateOlderRes.getBody().get("latestLocation").get("buffered").asBoolean());

        // 7. Stop sharing clears coordinates and purges deduplication table
        restTemplate.exchange(
            "/api/locations/share/stop",
            HttpMethod.POST,
            new HttpEntity<>(Map.of(), authHeaders(userA.token())),
            JsonNode.class
        );

        if (sessionB.isConnected()) sessionB.disconnect();
    }
}
