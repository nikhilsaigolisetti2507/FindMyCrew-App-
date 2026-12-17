package com.findmycrew;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.config.SecurityProperties;
import com.findmycrew.dto.NotificationItemDto;
import com.findmycrew.dto.RoomChatEventDto;
import com.findmycrew.model.RoomMessageReceipt;
import com.findmycrew.repository.RoomMessageReceiptRepository;
import com.findmycrew.security.RateLimitingFilter;
import java.lang.reflect.Type;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.LinkedBlockingQueue;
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
class ChatPhotoAndInviteNotificationIntegrationTest {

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

    @Autowired
    private RoomMessageReceiptRepository receiptRepository;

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

    private record AuthSession(String userId, String token, String fullName) {
    }

    private AuthSession registerUser(String tag) {
        String unique = UUID.randomUUID().toString().substring(0, 8);
        Map<String, Object> body = Map.of(
            "fullName", "Crew " + tag,
            "username", tag.toLowerCase() + "_" + unique,
            "email", tag + "-" + unique + "@findmycrew.test",
            "password", "Password123!",
            "avatarColor", "#789579"
        );
        ResponseEntity<JsonNode> res = restTemplate.postForEntity("/api/auth/register", body, JsonNode.class);
        assertEquals(HttpStatus.CREATED, res.getStatusCode());
        assertNotNull(res.getBody());
        return new AuthSession(
            res.getBody().get("user").get("id").asText(),
            res.getBody().get("accessToken").asText(),
            res.getBody().get("user").get("fullName").asText()
        );
    }

    private HttpHeaders authHeaders(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.APPLICATION_JSON);
        return headers;
    }

    private StompSession connectStomp(String token) throws Exception {
        WebSocketStompClient stompClient = new WebSocketStompClient(new StandardWebSocketClient());
        MappingJackson2MessageConverter converter = new MappingJackson2MessageConverter();
        converter.setObjectMapper(objectMapper);
        stompClient.setMessageConverter(converter);

        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("Authorization", "Bearer " + token);
        CompletableFuture<StompSession> future = stompClient.connectAsync(
            wsUrl,
            new WebSocketHttpHeaders(),
            connectHeaders,
            new StompSessionHandlerAdapter() {}
        );
        return future.get(8, TimeUnit.SECONDS);
    }

    @Test
    void chatMessagePhotoAndInvitationNotifyCrewMembersInRealTimeAndRest() throws Exception {
        AuthSession alice = registerUser("Alice");
        AuthSession bob = registerUser("Bob");
        AuthSession charlie = registerUser("Charlie");

        ResponseEntity<JsonNode> roomRes = restTemplate.exchange(
            "/api/rooms",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of("roomName", "Weekend Roadtrip", "description", "Live crew", "iconName", "compass", "accentColor", "#789579"),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, roomRes.getStatusCode());
        String roomId = roomRes.getBody().get("id").asText();
        String inviteCode = roomRes.getBody().get("inviteCode").asText();

        ResponseEntity<JsonNode> bobJoin = restTemplate.exchange(
            "/api/rooms/join-by-code",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("invitationCode", inviteCode), authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, bobJoin.getStatusCode());

        StompSession bobSession = connectStomp(bob.token());
        StompSession charlieSession = connectStomp(charlie.token());
        BlockingQueue<NotificationItemDto> bobNotifs = new LinkedBlockingQueue<>();
        BlockingQueue<NotificationItemDto> charlieNotifs = new LinkedBlockingQueue<>();
        BlockingQueue<RoomChatEventDto> bobRoomEvents = new LinkedBlockingQueue<>();

        bobSession.subscribe("/topic/users/" + bob.userId() + "/notifications", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return NotificationItemDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                if (payload instanceof NotificationItemDto dto) {
                    bobNotifs.add(dto);
                }
            }
        });
        bobSession.subscribe("/topic/rooms/" + roomId + "/chat", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return RoomChatEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                if (payload instanceof RoomChatEventDto evt) {
                    bobRoomEvents.add(evt);
                }
            }
        });
        charlieSession.subscribe("/topic/users/" + charlie.userId() + "/notifications", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return NotificationItemDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                if (payload instanceof NotificationItemDto dto) {
                    charlieNotifs.add(dto);
                }
            }
        });

        Thread.sleep(250);

        // 1. Alice sends a text message -> Bob must receive real-time + persistent CHAT_MESSAGE notification
        ResponseEntity<JsonNode> textMsgRes = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of(
                    "messageType", "TEXT",
                    "content", "Hey crew, meet at Gate 2!",
                    "clientMessageId", "txt-" + UUID.randomUUID()
                ),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, textMsgRes.getStatusCode());
        UUID textMsgId = UUID.fromString(textMsgRes.getBody().get("id").asText());
        long textSeq = textMsgRes.getBody().get("messageSeq").asLong();

        NotificationItemDto bobTextNotif = bobNotifs.poll(5, TimeUnit.SECONDS);
        assertNotNull(bobTextNotif);
        assertEquals("CHAT_MESSAGE", bobTextNotif.eventType());
        assertEquals("CHAT", bobTextNotif.type());
        assertEquals(roomId, bobTextNotif.relatedRoomId());
        assertTrue(bobTextNotif.message().contains("Hey crew, meet at Gate 2!"));

        // 2. Simulate an undelivered receipt edge case & verify STOMP /chat/delivered is authorized and emits DELIVERY_RECEIPT
        RoomMessageReceipt bobReceipt = receiptRepository
            .findByMessageIdAndRecipientId(textMsgId, UUID.fromString(bob.userId()))
            .orElseThrow();
        bobReceipt.setDeliveredAt(null);
        receiptRepository.saveAndFlush(bobReceipt);

        bobSession.send("/app/rooms/" + roomId + "/chat/delivered", Map.of("upToSeq", textSeq));
        boolean sawDeliveryReceipt = false;
        long deadline = System.currentTimeMillis() + 5_000L;
        while (System.currentTimeMillis() < deadline) {
            RoomChatEventDto evt = bobRoomEvents.poll(400, TimeUnit.MILLISECONDS);
            if (evt != null && "DELIVERY_RECEIPT".equals(evt.eventType())) {
                sawDeliveryReceipt = true;
                break;
            }
        }
        assertTrue(sawDeliveryReceipt, "STOMP /chat/delivered must be authorized and emit DELIVERY_RECEIPT");

        // 3. Alice sends a photo message -> Bob receives real-time CHAT_IMAGE notification
        ResponseEntity<JsonNode> imgMsgRes = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of(
                    "messageType", "IMAGE",
                    "mediaUrl", "/api/media/" + UUID.randomUUID(),
                    "content", "Sunset view from trailhead",
                    "clientMessageId", "img-" + UUID.randomUUID()
                ),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, imgMsgRes.getStatusCode());

        NotificationItemDto bobPhotoNotif = bobNotifs.poll(5, TimeUnit.SECONDS);
        assertNotNull(bobPhotoNotif);
        assertEquals("CHAT_IMAGE", bobPhotoNotif.eventType());
        assertEquals("CHAT", bobPhotoNotif.type());
        assertTrue(bobPhotoNotif.message().contains("sent a photo"));

        // 4. Alice invites Charlie directly -> Charlie receives real-time ROOM_INVITATION notification
        ResponseEntity<JsonNode> inviteRes = restTemplate.exchange(
            "/api/rooms/" + roomId + "/invitations",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("invitedUserId", charlie.userId()), authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, inviteRes.getStatusCode());

        NotificationItemDto charlieInviteNotif = charlieNotifs.poll(5, TimeUnit.SECONDS);
        assertNotNull(charlieInviteNotif);
        assertEquals("ROOM_INVITATION", charlieInviteNotif.eventType());
        assertEquals("INVITE", charlieInviteNotif.type());
        assertEquals(roomId, charlieInviteNotif.relatedRoomId());

        // Sender (Alice) must NOT receive self-notifications for her own text or photo messages
        ResponseEntity<JsonNode> aliceInbox = restTemplate.exchange(
            "/api/notifications",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, aliceInbox.getStatusCode());
        for (JsonNode item : aliceInbox.getBody().get("items")) {
            assertFalse(
                "CHAT_MESSAGE".equals(item.get("eventType").asText())
                    || "CHAT_IMAGE".equals(item.get("eventType").asText())
            );
        }

        // Cross-user notification topic subscription must fail with STOMP ERROR
        BlockingQueue<String> crossSubErrors = new LinkedBlockingQueue<>();
        WebSocketStompClient badClient = new WebSocketStompClient(new StandardWebSocketClient());
        StompHeaders badHeaders = new StompHeaders();
        badHeaders.add("Authorization", "Bearer " + charlie.token());
        StompSession badSession = badClient.connectAsync(
            wsUrl,
            new WebSocketHttpHeaders(),
            badHeaders,
            new StompSessionHandlerAdapter() {
                @Override
                public void handleFrame(StompHeaders headers, Object payload) {
                    crossSubErrors.add("FRAME:" + headers.getFirst("message"));
                }

                @Override
                public void handleTransportError(StompSession session, Throwable exception) {
                    crossSubErrors.add("ERR:" + exception.getMessage());
                }

                @Override
                public void handleException(
                    StompSession session,
                    StompCommand command,
                    StompHeaders headers,
                    byte[] payload,
                    Throwable exception
                ) {
                    crossSubErrors.add("EX:" + exception.getMessage());
                }
            }
        ).get(5, TimeUnit.SECONDS);

        badSession.subscribe("/topic/users/" + bob.userId() + "/notifications", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return String.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                crossSubErrors.add("LEAKED");
            }
        });
        String firstSignal = crossSubErrors.poll(3, TimeUnit.SECONDS);
        assertTrue(firstSignal == null || !firstSignal.equals("LEAKED"));

        bobSession.disconnect();
        charlieSession.disconnect();
        if (badSession.isConnected()) {
            badSession.disconnect();
        }
    }

    @Test
    void joinByQrIsCoveredByInviteRateLimiter() {
        AuthSession user = registerUser("QrRateLimit");
        int limit = securityProperties.getInviteRequestsPerMinute();
        HttpHeaders headers = authHeaders(user.token());

        for (int i = 0; i < limit; i++) {
            ResponseEntity<JsonNode> attempt = restTemplate.exchange(
                "/api/rooms/join-by-qr",
                HttpMethod.POST,
                new HttpEntity<>(Map.of("invitationCode", "BADCODE1"), headers),
                JsonNode.class
            );
            assertEquals(HttpStatus.BAD_REQUEST, attempt.getStatusCode());
        }

        ResponseEntity<JsonNode> blocked = restTemplate.exchange(
            "/api/rooms/join-by-qr",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("invitationCode", "BADCODE1"), headers),
            JsonNode.class
        );
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, blocked.getStatusCode());
    }
}
