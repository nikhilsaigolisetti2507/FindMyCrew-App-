package com.findmycrew;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.dto.RoomChatEventDto;
import java.lang.reflect.Type;
import java.nio.charset.StandardCharsets;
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
import org.springframework.core.io.ByteArrayResource;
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
import org.springframework.test.context.TestPropertySource;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@TestPropertySource(properties = "app.rooms.max-members=2")
class Phase2ProfileQrAndPresenceIntegrationTest {

    private static final byte[] MINIMAL_PNG = new byte[] {
        (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
        0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
        0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
        0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, (byte) 0xC4, (byte) 0x89,
        0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44,
        (byte) 0xAE, 0x42, 0x60, (byte) 0x82
    };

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

    private record AuthSession(String userId, String token, String username) {
    }

    private AuthSession registerUser(String tag) {
        String unique = UUID.randomUUID().toString().substring(0, 8);
        String username = tag.toLowerCase() + "_" + unique;
        ResponseEntity<JsonNode> res = restTemplate.postForEntity(
            "/api/auth/register",
            Map.of(
                "fullName", "User " + tag,
                "username", username,
                "email", username + "@findmycrew.test",
                "password", "Password123!",
                "avatarColor", "#789579",
                "termsAccepted", true
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, res.getStatusCode());
        return new AuthSession(
            res.getBody().get("user").get("id").asText(),
            res.getBody().get("accessToken").asText(),
            username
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
        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("Authorization", "Bearer " + token);
        return client
            .connectAsync(
                wsUrl,
                new WebSocketHttpHeaders(),
                connectHeaders,
                new StompSessionHandlerAdapter() {}
            )
            .get(5, TimeUnit.SECONDS);
    }

    @Test
    void profileAvatarUploadQrValidationAndLiveWebSocketPresenceWorkEndToEnd() throws Exception {
        AuthSession alice = registerUser("p2alice");
        AuthSession bob = registerUser("p2bob");
        AuthSession carol = registerUser("p2carol");

        // 1. Alice uploads a 1:1 cropped PNG avatar via /api/media/upload and saves it on /api/users/me
        HttpHeaders uploadHeaders = new HttpHeaders();
        uploadHeaders.setBearerAuth(alice.token());
        uploadHeaders.setContentType(MediaType.MULTIPART_FORM_DATA);
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        ByteArrayResource resource = new ByteArrayResource(MINIMAL_PNG) {
            @Override
            public String getFilename() {
                return "avatar.png";
            }
        };
        HttpHeaders partHeaders = new HttpHeaders();
        partHeaders.setContentType(MediaType.IMAGE_PNG);
        body.add("file", new HttpEntity<>(resource, partHeaders));
        body.add("category", "AVATAR");

        ResponseEntity<JsonNode> uploadRes = restTemplate.postForEntity(
            "/api/media/upload",
            new HttpEntity<>(body, uploadHeaders),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, uploadRes.getStatusCode());
        String uploadedUrl = uploadRes.getBody().get("url").asText();
        assertTrue(uploadedUrl.startsWith("/api/media/"));

        ResponseEntity<JsonNode> profileRes = restTemplate.exchange(
            "/api/users/me",
            HttpMethod.PUT,
            new HttpEntity<>(
                Map.of(
                    "fullName", "Alice Cropped",
                    "username", alice.username(),
                    "bio", "Live avatar ready",
                    "avatarColor", "#4F8460",
                    "profileImageUrl", uploadedUrl
                ),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, profileRes.getStatusCode());
        assertEquals(uploadedUrl, profileRes.getBody().get("profileImageUrl").asText());

        // 2. Alice creates a room and gets unique QR payload on its invitation
        ResponseEntity<JsonNode> roomRes = restTemplate.postForEntity(
            "/api/rooms",
            new HttpEntity<>(
                Map.of(
                    "roomName", "QR Trail Crew",
                    "description", "Phase 2 room",
                    "iconName", "compass",
                    "accentColor", "#789579",
                    "requireApproval", false
                ),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, roomRes.getStatusCode());
        String roomId = roomRes.getBody().get("id").asText();
        String inviteCode = roomRes.getBody().get("inviteCode").asText();

        ResponseEntity<JsonNode> invitesRes = restTemplate.exchange(
            "/api/rooms/" + roomId + "/invitations",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, invitesRes.getStatusCode());
        String qrPayload = invitesRes.getBody().get(0).get("qrPayload").asText();
        assertEquals("findmycrew://join/" + inviteCode, qrPayload);

        // 3. Bob joins via /api/rooms/join-by-qr using scanned QR payload, duplicate join fails (409),
        //    and 3rd member fails when room hits max-members=2
        ResponseEntity<JsonNode> bobJoinRes = restTemplate.postForEntity(
            "/api/rooms/join-by-qr",
            new HttpEntity<>(Map.of("invitationCode", qrPayload), authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, bobJoinRes.getStatusCode());
        assertEquals(roomId, bobJoinRes.getBody().get("room").get("id").asText());

        boolean aliceAvatarVisible = false;
        for (JsonNode member : bobJoinRes.getBody().get("members")) {
            if (alice.userId().equals(member.get("userId").asText())) {
                aliceAvatarVisible = uploadedUrl.equals(member.get("user").get("profileImageUrl").asText());
            }
        }
        assertTrue(aliceAvatarVisible);

        ResponseEntity<JsonNode> duplicateJoinRes = restTemplate.postForEntity(
            "/api/rooms/join-by-qr",
            new HttpEntity<>(Map.of("invitationCode", qrPayload), authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.CONFLICT, duplicateJoinRes.getStatusCode());

        ResponseEntity<JsonNode> carolLimitRes = restTemplate.postForEntity(
            "/api/rooms/join-by-qr",
            new HttpEntity<>(Map.of("invitationCode", qrPayload), authHeaders(carol.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.CONFLICT, carolLimitRes.getStatusCode());
        assertEquals("ROOM_MEMBER_LIMIT_REACHED", carolLimitRes.getBody().get("code").asText());

        // 4. WebSocket presence works even when GPS location sharing is OFF:
        //    Alice listens on /topic/rooms/{roomId}/chat -> Bob connects -> receives MEMBER_PRESENCE online=true
        //    -> Bob disconnects -> receives MEMBER_PRESENCE online=false
        WebSocketStompClient clientAlice = createStompClient();
        WebSocketStompClient clientBob = createStompClient();
        StompSession sessionAlice = connectStomp(clientAlice, alice.token());

        BlockingQueue<RoomChatEventDto> aliceChatEvents = new LinkedBlockingQueue<>();
        sessionAlice.subscribe("/topic/rooms/" + roomId + "/chat", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return RoomChatEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                aliceChatEvents.offer((RoomChatEventDto) payload);
            }
        });
        Thread.sleep(200);

        StompSession sessionBob = connectStomp(clientBob, bob.token());
        RoomChatEventDto onlineEvt = aliceChatEvents.poll(5, TimeUnit.SECONDS);
        assertNotNull(onlineEvt);
        assertEquals("MEMBER_PRESENCE", onlineEvt.eventType());
        assertEquals(bob.userId(), onlineEvt.userId());
        assertEquals(Boolean.TRUE, onlineEvt.actorOnline());

        sessionBob.disconnect();
        RoomChatEventDto offlineEvt = aliceChatEvents.poll(5, TimeUnit.SECONDS);
        assertNotNull(offlineEvt);
        assertEquals("MEMBER_PRESENCE", offlineEvt.eventType());
        assertEquals(bob.userId(), offlineEvt.userId());
        assertEquals(Boolean.FALSE, offlineEvt.actorOnline());

        if (sessionAlice.isConnected()) {
            sessionAlice.disconnect();
        }
    }
}
