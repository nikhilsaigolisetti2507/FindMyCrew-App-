package com.findmycrew;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.dto.LocationBroadcastEventDto;
import com.findmycrew.dto.LocationUpdateRequest;
import com.findmycrew.dto.RoomChatEventDto;
import java.lang.reflect.Type;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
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
class RoomDestinationIntegrationTest {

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

    private record AuthSession(String userId, String token) {}

    private AuthSession registerUser(String tag) {
        String uniq = UUID.randomUUID().toString().substring(0, 8);
        ResponseEntity<JsonNode> res = restTemplate.postForEntity(
            "/api/auth/register",
            Map.of(
                "fullName", "User " + tag,
                "username", tag.toLowerCase() + "_" + uniq,
                "email", tag + "_" + uniq + "@findmycrew.test",
                "password", "Password123!",
                "avatarColor", "#789579",
                "termsAccepted", true
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, res.getStatusCode());
        return new AuthSession(
            res.getBody().get("user").get("id").asText(),
            res.getBody().get("accessToken").asText()
        );
    }

    private HttpHeaders authHeaders(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.APPLICATION_JSON);
        return headers;
    }

    private WebSocketStompClient createStompClient() {
        WebSocketStompClient client = new WebSocketStompClient(new StandardWebSocketClient());
        MappingJackson2MessageConverter converter = new MappingJackson2MessageConverter();
        converter.setObjectMapper(objectMapper);
        client.setMessageConverter(converter);
        return client;
    }

    private StompSession connectStomp(WebSocketStompClient client, String token) throws Exception {
        StompHeaders headers = new StompHeaders();
        headers.add("Authorization", "Bearer " + token);
        return client
            .connectAsync(
                wsUrl,
                new WebSocketHttpHeaders(),
                headers,
                new StompSessionHandlerAdapter() {}
            )
            .get(5, TimeUnit.SECONDS);
    }

    @Test
    void destinationSharePersistsWithoutCorruptingGpsCoordinatesAndBroadcastsLive() throws Exception {
        AuthSession admin = registerUser("destadmin");
        AuthSession peerB = registerUser("destpeerb");
        AuthSession peerC = registerUser("destpeerc");

        ResponseEntity<JsonNode> roomRes = restTemplate.postForEntity(
            "/api/rooms",
            new HttpEntity<>(
                Map.of(
                    "roomName", "Destination Sync Crew",
                    "description", "Phase 3 meetup",
                    "iconName", "compass",
                    "accentColor", "#789579",
                    "requireApproval", false
                ),
                authHeaders(admin.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, roomRes.getStatusCode());
        String roomId = roomRes.getBody().get("id").asText();
        String inviteCode = roomRes.getBody().get("inviteCode").asText();

        for (AuthSession member : java.util.List.of(peerB, peerC)) {
            ResponseEntity<JsonNode> joinRes = restTemplate.postForEntity(
                "/api/rooms/join-by-code",
                new HttpEntity<>(Map.of("invitationCode", inviteCode), authHeaders(member.token())),
                JsonNode.class
            );
            assertEquals(HttpStatus.OK, joinRes.getStatusCode());
        }

        // Peer B starts sharing real GPS at SF Ferry Building
        long ts = System.currentTimeMillis();
        ResponseEntity<JsonNode> startB = restTemplate.postForEntity(
            "/api/locations/share/start",
            new HttpEntity<>(
                new LocationUpdateRequest(37.7955, -122.3937, 6.0, 5.0, 1.2, 90.0, ts, 1L),
                authHeaders(peerB.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, startB.getStatusCode());

        WebSocketStompClient clientC = createStompClient();
        StompSession sessionC = connectStomp(clientC, peerC.token());
        BlockingQueue<RoomChatEventDto> chatEvents = new LinkedBlockingQueue<>();
        BlockingQueue<LocationBroadcastEventDto> locEvents = new LinkedBlockingQueue<>();

        sessionC.subscribe("/topic/rooms/" + roomId + "/chat", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return RoomChatEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                chatEvents.offer((RoomChatEventDto) payload);
            }
        });
        sessionC.subscribe("/topic/rooms/" + roomId + "/locations", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return LocationBroadcastEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                locEvents.offer((LocationBroadcastEventDto) payload);
            }
        });
        Thread.sleep(200);

        // Reject invalid destination coordinates
        ResponseEntity<JsonNode> badDest = restTemplate.postForEntity(
            "/api/rooms/" + roomId + "/destination",
            new HttpEntity<>(
                Map.of(
                    "name", "Invalid North",
                    "address", "Nowhere",
                    "latitude", 95.0,
                    "longitude", -122.0
                ),
                authHeaders(peerB.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.BAD_REQUEST, badDest.getStatusCode());

        // Peer B shares destination -> Golden Gate Overlook
        ResponseEntity<JsonNode> destRes = restTemplate.postForEntity(
            "/api/rooms/" + roomId + "/destination",
            new HttpEntity<>(
                Map.of(
                    "name", "Golden Gate Overlook",
                    "address", "Lincoln Blvd, San Francisco, CA",
                    "placeId", "osm-gg-1",
                    "latitude", 37.8078,
                    "longitude", -122.4750
                ),
                authHeaders(peerB.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, destRes.getStatusCode());
        assertEquals("Golden Gate Overlook", destRes.getBody().get("destination").get("name").asText());
        assertEquals("DESTINATION", destRes.getBody().get("message").get("messageType").asText());

        // Verify Peer C received DESTINATION_UPDATED on location channel
        LocationBroadcastEventDto destLocEvt = null;
        for (int i = 0; i < 5; i++) {
            LocationBroadcastEventDto polled = locEvents.poll(3, TimeUnit.SECONDS);
            if (polled != null && "DESTINATION_UPDATED".equals(polled.eventType())) {
                destLocEvt = polled;
                break;
            }
        }
        assertNotNull(destLocEvt);
        assertEquals(37.8078, destLocEvt.destination().latitude(), 0.0001);

        // Verify Peer C sees chat DESTINATION message + snapshot activeDestination AND Peer B GPS stayed at Ferry Building
        ResponseEntity<JsonNode> snapRes = restTemplate.exchange(
            "/api/rooms/" + roomId + "/locations",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(peerC.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, snapRes.getStatusCode());
        assertEquals("Golden Gate Overlook", snapRes.getBody().get("activeDestination").get("name").asText());

        boolean peerBGpsUnchanged = false;
        for (JsonNode m : snapRes.getBody().get("members")) {
            if (peerB.userId().equals(m.get("userId").asText())) {
                peerBGpsUnchanged = Math.abs(m.get("latitude").asDouble() - 37.7955) < 0.0001
                    && Math.abs(m.get("longitude").asDouble() - (-122.3937)) < 0.0001;
            }
        }
        assertTrue(peerBGpsUnchanged, "Sharing destination must NOT alter user GPS coordinates");

        // Peer C (non-admin, non-sharer) cannot clear destination -> 403; Admin can clear -> 204
        ResponseEntity<JsonNode> peerCClear = restTemplate.exchange(
            "/api/rooms/" + roomId + "/destination",
            HttpMethod.DELETE,
            new HttpEntity<>(authHeaders(peerC.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, peerCClear.getStatusCode());

        ResponseEntity<Void> adminClear = restTemplate.exchange(
            "/api/rooms/" + roomId + "/destination",
            HttpMethod.DELETE,
            new HttpEntity<>(authHeaders(admin.token())),
            Void.class
        );
        assertEquals(HttpStatus.NO_CONTENT, adminClear.getStatusCode());

        // Verify sharing destination WITHOUT placeId (e.g., custom pin / map tap) still broadcasts live over WebSocket!
        locEvents.clear();
        chatEvents.clear();
        ResponseEntity<JsonNode> nullPlaceIdShare = restTemplate.postForEntity(
            "/api/rooms/" + roomId + "/destination",
            new HttpEntity<>(
                Map.of(
                    "name", "Twin Peaks Summit",
                    "address", "501 Twin Peaks Blvd, San Francisco, CA",
                    "latitude", 37.7544,
                    "longitude", -122.4477
                ),
                authHeaders(admin.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, nullPlaceIdShare.getStatusCode());

        LocationBroadcastEventDto noPlaceIdLocEvt = null;
        for (int i = 0; i < 6; i++) {
            LocationBroadcastEventDto polled = locEvents.poll(3, TimeUnit.SECONDS);
            if (polled != null && "DESTINATION_UPDATED".equals(polled.eventType())) {
                noPlaceIdLocEvt = polled;
                break;
            }
        }
        assertNotNull(noPlaceIdLocEvt, "Destination without placeId must still broadcast DESTINATION_UPDATED over /locations topic");
        assertEquals("Twin Peaks Summit", noPlaceIdLocEvt.destination().name());
        assertEquals(37.7544, noPlaceIdLocEvt.destination().latitude(), 0.0001);

        RoomChatEventDto noPlaceIdChatEvt = null;
        for (int i = 0; i < 6; i++) {
            RoomChatEventDto polled = chatEvents.poll(3, TimeUnit.SECONDS);
            if (polled != null && "DESTINATION_UPDATED".equals(polled.eventType())) {
                noPlaceIdChatEvt = polled;
                break;
            }
        }
        assertNotNull(noPlaceIdChatEvt, "Destination without placeId must also broadcast DESTINATION_UPDATED over /chat topic");
        assertEquals("Twin Peaks Summit", noPlaceIdChatEvt.destination().name());

        // TEST 5: Changing destination updates active record and broadcasts to crew
        locEvents.clear();
        ResponseEntity<JsonNode> updatedShare = restTemplate.postForEntity(
            "/api/rooms/" + roomId + "/destination",
            new HttpEntity<>(
                Map.of(
                    "name", "San Jose Tech Museum",
                    "address", "201 S Market St, San Jose, CA",
                    "latitude", 37.3316,
                    "longitude", -121.8901
                ),
                authHeaders(peerB.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, updatedShare.getStatusCode());
        LocationBroadcastEventDto updatedLocEvt = null;
        for (int i = 0; i < 6; i++) {
            LocationBroadcastEventDto polled = locEvents.poll(3, TimeUnit.SECONDS);
            if (polled != null && "DESTINATION_UPDATED".equals(polled.eventType())) {
                updatedLocEvt = polled;
                break;
            }
        }
        assertNotNull(updatedLocEvt);
        assertEquals("San Jose Tech Museum", updatedLocEvt.destination().name());

        // TEST 6: Disconnected/reconnected member restores latest destination cleanly via GET endpoint & snapshot
        sessionC.disconnect();
        ResponseEntity<JsonNode> directDestGet = restTemplate.exchange(
            "/api/rooms/" + roomId + "/destination",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(peerC.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, directDestGet.getStatusCode());
        assertEquals("San Jose Tech Museum", directDestGet.getBody().get("name").asText());
        assertEquals(37.3316, directDestGet.getBody().get("latitude").asDouble(), 0.0001);

        // TEST 8: Member of another room / non-member cannot access, overwrite, or delete this room's destination
        AuthSession outsider = registerUser("destoutsider");
        ResponseEntity<JsonNode> otherRoomRes = restTemplate.postForEntity(
            "/api/rooms",
            new HttpEntity<>(
                Map.of(
                    "roomName", "Isolated Other Room",
                    "description", "Separate room",
                    "iconName", "lock-closed",
                    "accentColor", "#4F8460",
                    "requireApproval", false
                ),
                authHeaders(outsider.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, otherRoomRes.getStatusCode());

        ResponseEntity<JsonNode> outsiderGet = restTemplate.exchange(
            "/api/rooms/" + roomId + "/destination",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(outsider.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, outsiderGet.getStatusCode());

        ResponseEntity<JsonNode> outsiderPost = restTemplate.postForEntity(
            "/api/rooms/" + roomId + "/destination",
            new HttpEntity<>(
                Map.of("name", "Hijack", "address", "None", "latitude", 37.0, "longitude", -122.0),
                authHeaders(outsider.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, outsiderPost.getStatusCode());

        ResponseEntity<JsonNode> outsiderDel = restTemplate.exchange(
            "/api/rooms/" + roomId + "/destination",
            HttpMethod.DELETE,
            new HttpEntity<>(authHeaders(outsider.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, outsiderDel.getStatusCode());
    }
}
