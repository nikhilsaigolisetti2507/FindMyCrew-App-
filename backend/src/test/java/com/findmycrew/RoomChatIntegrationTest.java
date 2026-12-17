package com.findmycrew;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.config.JwtProperties;
import com.findmycrew.dto.RoomChatEventDto;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import java.nio.charset.StandardCharsets;
import java.lang.reflect.Type;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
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
class RoomChatIntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JwtProperties jwtProperties;

    private String wsUrl;

    @BeforeEach
    void setUp() {
        wsUrl = "ws://localhost:" + port + "/ws";
    }

    private record AuthSession(String userId, String token, String fullName) {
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
            res.getBody().get("user").get("fullName").asText()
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
            new HttpEntity<>(Map.of("roomName", name, "description", "Chat room test"), authHeaders(token)),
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
    void authenticationAndMembershipAuthorizationEnforcedForChatRestAndWebSocket() throws Exception {
        AuthSession alice = registerUser("alice");
        AuthSession outsider = registerUser("outsider");

        JsonNode room = createRoom(alice.token(), "Private Alpha");
        String roomId = room.get("id").asText();

        // Unauthenticated REST rejected
        ResponseEntity<JsonNode> unauthChatRooms = restTemplate.getForEntity("/api/chat/rooms", JsonNode.class);
        assertEquals(HttpStatus.UNAUTHORIZED, unauthChatRooms.getStatusCode());

        ResponseEntity<JsonNode> unauthHistory = restTemplate.getForEntity(
            "/api/rooms/" + roomId + "/messages",
            JsonNode.class
        );
        assertEquals(HttpStatus.UNAUTHORIZED, unauthHistory.getStatusCode());

        // Outsider cannot read, send, or mark read
        ResponseEntity<JsonNode> outsiderHistory = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(outsider.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, outsiderHistory.getStatusCode());

        ResponseEntity<JsonNode> outsiderSend = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("content", "Intrusion attempt"), authHeaders(outsider.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, outsiderSend.getStatusCode());

        ResponseEntity<JsonNode> outsiderRead = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages/read",
            HttpMethod.POST,
            new HttpEntity<>(Map.of(), authHeaders(outsider.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, outsiderRead.getStatusCode());

        // Outsider cannot subscribe to /topic/rooms/{roomId}/chat over STOMP
        WebSocketStompClient client = createStompClient();
        CompletableFuture<String> wsError = new CompletableFuture<>();
        StompSession outsiderSession = connectStomp(client, outsider.token(), wsError);
        outsiderSession.subscribe("/topic/rooms/" + roomId + "/chat", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return RoomChatEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                // Should never be invoked for non-member
            }
        });
        String errorMsg = wsError.get(5, TimeUnit.SECONDS);
        assertNotNull(errorMsg);
    }

    @Test
    void realtimeGroupChat_unreadCounts_readReceipts_dedup_andMemberPresence() throws Exception {
        AuthSession alice = registerUser("alice");
        AuthSession bob = registerUser("bob");

        // 1. User A creates Room 1 & Room 2; User B joins both
        JsonNode room1 = createRoom(alice.token(), "Roadtrip Alpha");
        String room1Id = room1.get("id").asText();
        joinRoomByCode(bob.token(), room1.get("inviteCode").asText());

        JsonNode room2 = createRoom(alice.token(), "Coffee Beta");
        String room2Id = room2.get("id").asText();
        joinRoomByCode(bob.token(), room2.get("inviteCode").asText());

        // Both see both rooms in /api/chat/rooms
        ResponseEntity<JsonNode> bobInitialChatRooms = restTemplate.exchange(
            "/api/chat/rooms",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, bobInitialChatRooms.getStatusCode());
        assertEquals(2, bobInitialChatRooms.getBody().size());

        // Connect both users via authenticated STOMP WebSocket
        WebSocketStompClient aliceWs = createStompClient();
        WebSocketStompClient bobWs = createStompClient();
        CompletableFuture<String> aliceErr = new CompletableFuture<>();
        CompletableFuture<String> bobErr = new CompletableFuture<>();

        StompSession aliceSession = connectStomp(aliceWs, alice.token(), aliceErr);
        StompSession bobSession = connectStomp(bobWs, bob.token(), bobErr);

        BlockingQueue<RoomChatEventDto> aliceEvents = new LinkedBlockingQueue<>();
        BlockingQueue<RoomChatEventDto> bobEvents = new LinkedBlockingQueue<>();

        aliceSession.subscribe("/topic/rooms/" + room1Id + "/chat", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return RoomChatEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                aliceEvents.offer((RoomChatEventDto) payload);
            }
        });

        bobSession.subscribe("/topic/rooms/" + room1Id + "/chat", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return RoomChatEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                bobEvents.offer((RoomChatEventDto) payload);
            }
        });

        // Allow STOMP subscriptions to register cleanly
        Thread.sleep(250);

        // Blank message rejected on REST
        ResponseEntity<JsonNode> blankRes = restTemplate.exchange(
            "/api/rooms/" + room1Id + "/messages",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("content", "   \u0000\n  "), authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.BAD_REQUEST, blankRes.getStatusCode());

        // 4. User A sends message via WebSocket (including spoofed senderId which MUST be ignored)
        Map<String, Object> spoofedWsPayload = new HashMap<>();
        spoofedWsPayload.put("content", "  Hey crew!\u0007 Ready for the coast?  ");
        spoofedWsPayload.put("clientMessageId", "dedup-ws-1");
        spoofedWsPayload.put("senderId", bob.userId()); // spoofed field must never be trusted
        aliceSession.send("/app/rooms/" + room1Id + "/chat/send", spoofedWsPayload);

        // 5. User B receives it in real time without refreshing
        RoomChatEventDto bobReceived = bobEvents.poll(5, TimeUnit.SECONDS);
        assertNotNull(bobReceived);
        assertEquals("MESSAGE_CREATED", bobReceived.eventType());
        assertNotNull(bobReceived.message());
        assertEquals(alice.userId(), bobReceived.message().senderId());
        assertEquals("Hey crew! Ready for the coast?", bobReceived.message().content());
        assertEquals("DELIVERED", bobReceived.message().deliveryStatus());

        // Duplicate clientMessageId via REST returns existing message and does NOT duplicate
        ResponseEntity<JsonNode> dupRest = restTemplate.exchange(
            "/api/rooms/" + room1Id + "/messages",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of("content", "Hey crew! Ready for the coast?", "clientMessageId", "dedup-ws-1"),
                authHeaders(alice.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, dupRest.getStatusCode());
        assertEquals(bobReceived.message().id(), dupRest.getBody().get("id").asText());

        // Check Bob's chat room summary: Room 1 sorted first, unreadCount = 1, lastMessage set
        ResponseEntity<JsonNode> bobRoomsAfterA = restTemplate.exchange(
            "/api/chat/rooms",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, bobRoomsAfterA.getStatusCode());
        JsonNode firstSummary = bobRoomsAfterA.getBody().get(0);
        assertEquals(room1Id, firstSummary.get("roomId").asText());
        assertEquals(1, firstSummary.get("unreadCount").asInt());
        assertEquals("Hey crew! Ready for the coast?", firstSummary.get("lastMessage").get("content").asText());
        assertEquals(alice.fullName(), firstSummary.get("lastMessage").get("senderName").asText());
        assertEquals(2, firstSummary.get("onlineMemberCount").asInt());

        // Mark Room 1 as read by Bob -> unreadCount becomes 0, Alice receives READ_RECEIPT
        ResponseEntity<JsonNode> markReadRes = restTemplate.exchange(
            "/api/rooms/" + room1Id + "/messages/read",
            HttpMethod.POST,
            new HttpEntity<>(Map.of(), authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, markReadRes.getStatusCode());
        assertEquals(0, markReadRes.getBody().get("unreadCount").asInt());

        boolean sawReadReceipt = false;
        long deadline = System.currentTimeMillis() + 5000;
        while (System.currentTimeMillis() < deadline && !sawReadReceipt) {
            RoomChatEventDto evt = aliceEvents.poll(500, TimeUnit.MILLISECONDS);
            if (evt != null && "READ_RECEIPT".equals(evt.eventType()) && bob.userId().equals(evt.userId())) {
                sawReadReceipt = true;
            }
        }
        assertTrue(sawReadReceipt);

        // 6. User B replies; User A receives reply in real time
        bobEvents.clear();
        aliceEvents.clear();
        bobSession.send(
            "/app/rooms/" + room1Id + "/chat/send",
            Map.of("content", "On my way! Be there in 5.", "clientMessageId", "bob-reply-1")
        );

        RoomChatEventDto aliceReceived = aliceEvents.poll(5, TimeUnit.SECONDS);
        assertNotNull(aliceReceived);
        assertEquals("MESSAGE_CREATED", aliceReceived.eventType());
        assertEquals(bob.userId(), aliceReceived.message().senderId());
        assertEquals("On my way! Be there in 5.", aliceReceived.message().content());

        // Alice's unreadCount for Room 1 is now 1
        ResponseEntity<JsonNode> aliceSummaries = restTemplate.exchange(
            "/api/chat/rooms",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, aliceSummaries.getStatusCode());
        assertEquals(room1Id, aliceSummaries.getBody().get(0).get("roomId").asText());
        assertEquals(1, aliceSummaries.getBody().get(0).get("unreadCount").asInt());

        // 8. Reopen chat history: both messages persisted and Alice's first message now shows READ
        ResponseEntity<JsonNode> historyRes = restTemplate.exchange(
            "/api/rooms/" + room1Id + "/messages?limit=30",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, historyRes.getStatusCode());
        JsonNode msgs = historyRes.getBody().get("messages");
        assertEquals(2, msgs.size());
        assertEquals("READ", msgs.get(0).get("deliveryStatus").asText());
        assertEquals("On my way! Be there in 5.", msgs.get(1).get("content").asText());

        // Room members endpoint returns online=true and permitted lastActiveAt
        ResponseEntity<JsonNode> membersRes = restTemplate.exchange(
            "/api/rooms/" + room1Id + "/members",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, membersRes.getStatusCode());
        assertEquals(2, membersRes.getBody().size());
        for (JsonNode memberNode : membersRes.getBody()) {
            assertTrue(memberNode.get("online").asBoolean());
            assertFalse(memberNode.get("lastActiveAt").isNull());
        }

        // Bob turns off locationShared for Room 1 -> Alice sees Bob's lastActiveAt hidden (null)
        restTemplate.exchange(
            "/api/rooms/" + room1Id + "/location-sharing",
            HttpMethod.PATCH,
            new HttpEntity<>(Map.of("shared", false), authHeaders(bob.token())),
            JsonNode.class
        );
        ResponseEntity<JsonNode> membersPrivateRes = restTemplate.exchange(
            "/api/rooms/" + room1Id + "/members",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(alice.token())),
            JsonNode.class
        );
        for (JsonNode memberNode : membersPrivateRes.getBody()) {
            if (bob.userId().equals(memberNode.get("userId").asText())) {
                assertTrue(memberNode.get("lastActiveAt").isNull());
            }
        }

        // Removed/leaving user immediately loses access to chat history & outbound WS frames
        ResponseEntity<JsonNode> removeBobRes = restTemplate.exchange(
            "/api/rooms/" + room1Id + "/members/" + bob.userId(),
            HttpMethod.DELETE,
            new HttpEntity<>(authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, removeBobRes.getStatusCode());

        ResponseEntity<JsonNode> removedHistoryRes = restTemplate.exchange(
            "/api/rooms/" + room1Id + "/messages",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, removedHistoryRes.getStatusCode());

        bobEvents.clear();
        aliceSession.send(
            "/app/rooms/" + room1Id + "/chat/send",
            Map.of("content", "Post-removal private message", "clientMessageId", "after-remove-1")
        );
        assertNull(bobEvents.poll(600, TimeUnit.MILLISECONDS));

        aliceSession.disconnect();
        bobSession.disconnect();
    }

    @Test
    void historyPaginationReturnsOlderMessagesWithoutDuplicates() {
        AuthSession alice = registerUser("pager");
        JsonNode room = createRoom(alice.token(), "Pagination Crew");
        String roomId = room.get("id").asText();

        for (int i = 1; i <= 15; i++) {
            ResponseEntity<JsonNode> sendRes = restTemplate.exchange(
                "/api/rooms/" + roomId + "/messages",
                HttpMethod.POST,
                new HttpEntity<>(Map.of("content", "Message #" + i), authHeaders(alice.token())),
                JsonNode.class
            );
            assertEquals(HttpStatus.CREATED, sendRes.getStatusCode());
        }

        ResponseEntity<JsonNode> page1 = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages?limit=6",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, page1.getStatusCode());
        assertTrue(page1.getBody().get("hasMore").asBoolean());
        assertEquals(6, page1.getBody().get("messages").size());
        assertEquals("Message #10", page1.getBody().get("messages").get(0).get("content").asText());
        assertEquals("Message #15", page1.getBody().get("messages").get(5).get("content").asText());

        long cursor1 = page1.getBody().get("nextCursorSeq").asLong();
        ResponseEntity<JsonNode> page2 = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages?limit=6&beforeSeq=" + cursor1,
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, page2.getStatusCode());
        assertTrue(page2.getBody().get("hasMore").asBoolean());
        assertEquals("Message #4", page2.getBody().get("messages").get(0).get("content").asText());
        assertEquals("Message #9", page2.getBody().get("messages").get(5).get("content").asText());

        long cursor2 = page2.getBody().get("nextCursorSeq").asLong();
        ResponseEntity<JsonNode> page3 = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages?limit=6&beforeSeq=" + cursor2,
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, page3.getStatusCode());
        assertFalse(page3.getBody().get("hasMore").asBoolean());
        assertEquals(3, page3.getBody().get("messages").size());
        assertEquals("Message #1", page3.getBody().get("messages").get(0).get("content").asText());
        assertEquals("Message #3", page3.getBody().get("messages").get(2).get("content").asText());

        // Verify zero duplicate message IDs across all 3 pages
        Set<String> seenIds = new HashSet<>();
        List<JsonNode> allPages = List.of(
            page1.getBody().get("messages"),
            page2.getBody().get("messages"),
            page3.getBody().get("messages")
        );
        List<String> ids = new ArrayList<>();
        for (JsonNode arr : allPages) {
            for (JsonNode node : arr) {
                ids.add(node.get("id").asText());
                seenIds.add(node.get("id").asText());
            }
        }
        assertEquals(15, ids.size());
        assertEquals(15, seenIds.size());
    }

    @Test
    void unmappedAndInvalidChatRoutesReturnClientErrorsInsteadOf500() {
        AuthSession user = registerUser("routechk");

        ResponseEntity<JsonNode> unknownRoute = restTemplate.exchange(
            "/api/chat/nonexistent-endpoint",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(user.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.NOT_FOUND, unknownRoute.getStatusCode());
        assertNotNull(unknownRoute.getBody());
        assertEquals("NOT_FOUND", unknownRoute.getBody().get("code").asText());

        ResponseEntity<JsonNode> wrongMethod = restTemplate.exchange(
            "/api/chat/rooms",
            HttpMethod.DELETE,
            new HttpEntity<>(authHeaders(user.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.METHOD_NOT_ALLOWED, wrongMethod.getStatusCode());

        ResponseEntity<JsonNode> invalidUuid = restTemplate.exchange(
            "/api/rooms/not-a-valid-uuid/messages",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(user.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.BAD_REQUEST, invalidUuid.getStatusCode());
    }

    @Test
    void expiredJwtOnWebSocketConnectEmitsTokenExpiredAndValidTokenConnects() throws Exception {
        AuthSession alice = registerUser("wsexp");
        Instant past = Instant.now().minusSeconds(600);
        String expiredJwt = Jwts.builder()
            .id(UUID.randomUUID().toString())
            .subject(alice.userId())
            .claim("email", "expired@findmycrew.test")
            .claim("username", "expired_user")
            .issuedAt(Date.from(past.minusSeconds(300)))
            .expiration(Date.from(past))
            .signWith(Keys.hmacShaKeyFor(jwtProperties.getSecret().getBytes(StandardCharsets.UTF_8)))
            .compact();

        WebSocketStompClient client = createStompClient();
        CompletableFuture<String> errFuture = new CompletableFuture<>();
        try {
            StompHeaders connectHeaders = new StompHeaders();
            connectHeaders.add("Authorization", "Bearer " + expiredJwt);
            client.connectAsync(
                wsUrl,
                new WebSocketHttpHeaders(),
                connectHeaders,
                new StompSessionHandlerAdapter() {
                    @Override
                    public void handleFrame(StompHeaders headers, Object payload) {
                        String errMsg = headers.getFirst("message");
                        if (errMsg != null && !errFuture.isDone()) {
                            errFuture.complete(errMsg);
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
                        if (!errFuture.isDone()) {
                            errFuture.complete(exception.getMessage());
                        }
                    }

                    @Override
                    public void handleTransportError(StompSession session, Throwable exception) {
                        if (!errFuture.isDone()) {
                            errFuture.complete(exception.getMessage());
                        }
                    }
                }
            ).get(5, TimeUnit.SECONDS);
        } catch (Exception ignored) {
            // STOMP handshake error completes errFuture or throws on connect failure
        }

        String stompErr = errFuture.get(5, TimeUnit.SECONDS);
        assertNotNull(stompErr);
        assertTrue(
            stompErr.contains("TOKEN_EXPIRED"),
            "Expected TOKEN_EXPIRED in STOMP error but got: " + stompErr
        );

        CompletableFuture<String> okErr = new CompletableFuture<>();
        StompSession okSession = connectStomp(client, alice.token(), okErr);
        assertTrue(okSession.isConnected());
        okSession.disconnect();
    }

    @Test
    void multipleUsersInSameRoomReceiveMessagesAndBatchChatSummariesUpdateCleanly() throws Exception {
        AuthSession alice = registerUser("m3a");
        AuthSession bob = registerUser("m3b");
        AuthSession charlie = registerUser("m3c");

        JsonNode room1 = createRoom(alice.token(), "Summit Squad");
        JsonNode room2 = createRoom(alice.token(), "Base Camp");
        String room1Id = room1.get("id").asText();
        String invite1 = room1.get("inviteCode").asText();
        joinRoomByCode(bob.token(), invite1);
        joinRoomByCode(charlie.token(), invite1);
        joinRoomByCode(charlie.token(), room2.get("inviteCode").asText());

        WebSocketStompClient wsA = createStompClient();
        WebSocketStompClient wsB = createStompClient();
        WebSocketStompClient wsC = createStompClient();
        StompSession sessA = connectStomp(wsA, alice.token(), new CompletableFuture<>());
        StompSession sessB = connectStomp(wsB, bob.token(), new CompletableFuture<>());
        StompSession sessC = connectStomp(wsC, charlie.token(), new CompletableFuture<>());

        BlockingQueue<RoomChatEventDto> bobQueue = new LinkedBlockingQueue<>();
        BlockingQueue<RoomChatEventDto> charlieQueue = new LinkedBlockingQueue<>();

        sessB.subscribe("/topic/rooms/" + room1Id + "/chat", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return RoomChatEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                bobQueue.offer((RoomChatEventDto) payload);
            }
        });
        sessC.subscribe("/topic/rooms/" + room1Id + "/chat", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return RoomChatEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                charlieQueue.offer((RoomChatEventDto) payload);
            }
        });
        Thread.sleep(250);

        sessA.send(
            "/app/rooms/" + room1Id + "/chat/send",
            Map.of("content", "Team check-in from ridge", "clientMessageId", "m3-msg-1")
        );

        RoomChatEventDto bobMsg = bobQueue.poll(5, TimeUnit.SECONDS);
        RoomChatEventDto charlieMsg = charlieQueue.poll(5, TimeUnit.SECONDS);
        assertNotNull(bobMsg);
        assertNotNull(charlieMsg);
        assertEquals("Team check-in from ridge", bobMsg.message().content());
        assertEquals("Team check-in from ridge", charlieMsg.message().content());

        // Bob marks room1 read, Charlie leaves it unread
        restTemplate.exchange(
            "/api/rooms/" + room1Id + "/messages/read",
            HttpMethod.POST,
            new HttpEntity<>(Map.of(), authHeaders(bob.token())),
            JsonNode.class
        );

        ResponseEntity<JsonNode> aliceRooms = restTemplate.exchange(
            "/api/chat/rooms",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(alice.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, aliceRooms.getStatusCode());
        assertEquals(room1Id, aliceRooms.getBody().get(0).get("roomId").asText());
        assertEquals("READ", aliceRooms.getBody().get(0).get("lastMessage").get("deliveryStatus").asText());

        ResponseEntity<JsonNode> charlieRooms = restTemplate.exchange(
            "/api/chat/rooms",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(charlie.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, charlieRooms.getStatusCode());
        assertEquals(room1Id, charlieRooms.getBody().get(0).get("roomId").asText());
        assertEquals(1, charlieRooms.getBody().get(0).get("unreadCount").asInt());

        sessA.disconnect();
        sessB.disconnect();
        sessC.disconnect();
    }

    @Test
    void returnsLatest35MessagesFirstWithLightweightImageMetadataAndStableOlderCursor() {
        AuthSession alice = registerUser("pg35a");
        AuthSession bob = registerUser("pg35b");
        JsonNode room = createRoom(alice.token(), "Long History Crew");
        String roomId = room.get("id").asText();
        joinRoomByCode(bob.token(), room.get("inviteCode").asText());

        for (int i = 1; i <= 42; i++) {
            Map<String, Object> body = (i == 40)
                ? Map.of(
                    "messageType", "IMAGE",
                    "mediaUrl", "/api/media/photo-sample-40",
                    "content", "Trail photo #40",
                    "clientMessageId", "pg35-c-" + i
                )
                : Map.of(
                    "content", "History msg #" + i,
                    "clientMessageId", "pg35-c-" + i
                );
            ResponseEntity<JsonNode> sent = restTemplate.exchange(
                "/api/rooms/" + roomId + "/messages",
                HttpMethod.POST,
                new HttpEntity<>(body, authHeaders(alice.token())),
                JsonNode.class
            );
            assertEquals(HttpStatus.CREATED, sent.getStatusCode());
        }

        ResponseEntity<JsonNode> latestPage = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages?limit=35",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, latestPage.getStatusCode());
        assertTrue(latestPage.getBody().get("hasMore").asBoolean());
        JsonNode latestMsgs = latestPage.getBody().get("messages");
        assertEquals(35, latestMsgs.size());
        assertEquals("History msg #8", latestMsgs.get(0).get("content").asText());
        assertEquals("History msg #42", latestMsgs.get(34).get("content").asText());

        JsonNode imageMsg = latestMsgs.get(32); // msg #40
        assertEquals("IMAGE", imageMsg.get("messageType").asText());
        assertEquals("/api/media/photo-sample-40", imageMsg.get("mediaUrl").asText());
        assertEquals("Trail photo #40", imageMsg.get("content").asText());

        long beforeSeq = latestPage.getBody().get("nextCursorSeq").asLong();
        ResponseEntity<JsonNode> olderPage = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages?limit=35&beforeSeq=" + beforeSeq,
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, olderPage.getStatusCode());
        assertFalse(olderPage.getBody().get("hasMore").asBoolean());
        assertEquals(7, olderPage.getBody().get("messages").size());
        assertEquals("History msg #1", olderPage.getBody().get("messages").get(0).get("content").asText());
        assertEquals("History msg #7", olderPage.getBody().get("messages").get(6).get("content").asText());
    }
}
