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
}
