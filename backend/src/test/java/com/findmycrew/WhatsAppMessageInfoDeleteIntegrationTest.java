package com.findmycrew;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.dto.RoomChatEventDto;
import com.findmycrew.model.RoomMessage;
import com.findmycrew.model.RoomMessageType;
import com.findmycrew.repository.RoomMessageReceiptRepository;
import com.findmycrew.repository.RoomMessageRepository;
import com.findmycrew.repository.RoomRepository;
import com.findmycrew.repository.UserRepository;
import java.lang.reflect.Type;
import java.time.Instant;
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
class WhatsAppMessageInfoDeleteIntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private RoomMessageReceiptRepository receiptRepository;

    @Autowired
    private RoomMessageRepository messageRepository;

    @Autowired
    private RoomRepository roomRepository;

    @Autowired
    private UserRepository userRepository;

    private String wsUrl;

    @BeforeEach
    void setUp() {
        wsUrl = "ws://localhost:" + port + "/ws";
    }

    private record Session(String userId, String token, String fullName) {
    }

    private Session registerUser(String tag) {
        String unique = UUID.randomUUID().toString().substring(0, 8);
        Map<String, Object> body = Map.of(
            "fullName", "User " + tag,
            "username", tag.toLowerCase() + "_" + unique,
            "email", tag.toLowerCase() + "-" + unique + "@findmycrew.test",
            "password", "Password123!",
            "avatarColor", "#2B2D2F",
            "termsAccepted", true
        );
        ResponseEntity<JsonNode> res = restTemplate.postForEntity("/api/auth/register", body, JsonNode.class);
        assertEquals(HttpStatus.CREATED, res.getStatusCode());
        assertNotNull(res.getBody());
        return new Session(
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
            new HttpEntity<>(Map.of("roomName", name, "description", "Group chat room"), authHeaders(token)),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, res.getStatusCode());
        assertNotNull(res.getBody());
        return res.getBody();
    }

    private void joinRoom(String token, String inviteCode) {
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

    private StompSession connectStomp(String token) throws Exception {
        WebSocketStompClient client = createStompClient();
        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("Authorization", "Bearer " + token);
        CompletableFuture<String> errorFuture = new CompletableFuture<>();
        return client.connectAsync(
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
                    errorFuture.completeExceptionally(exception);
                }

                @Override
                public void handleTransportError(StompSession session, Throwable exception) {
                    errorFuture.completeExceptionally(exception);
                }
            }
        ).get(5, TimeUnit.SECONDS);
    }

    private BlockingQueue<RoomChatEventDto> subscribeRoom(StompSession session, String roomId) {
        BlockingQueue<RoomChatEventDto> queue = new LinkedBlockingQueue<>();
        session.subscribe("/topic/rooms/" + roomId + "/chat", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return RoomChatEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                if (payload instanceof RoomChatEventDto evt) {
                    queue.add(evt);
                }
            }
        });
        return queue;
    }

    private RoomChatEventDto awaitEvent(
        BlockingQueue<RoomChatEventDto> queue,
        String expectedType,
        long timeoutSeconds
    ) throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(timeoutSeconds);
        while (System.nanoTime() < deadline) {
            RoomChatEventDto evt = queue.poll(250, TimeUnit.MILLISECONDS);
            if (evt != null && expectedType.equals(evt.eventType())) {
                return evt;
            }
        }
        return null;
    }

    @Test
    void whatsappMessageInfoReceiptsDeliveredVsReadAndRealtimeUpdatesWork() throws Exception {
        Session userA = registerUser("Alice");
        Session userB = registerUser("Bob");
        Session userC = registerUser("Charlie");

        JsonNode room = createRoom(userA.token(), "Weekend Squad");
        String roomId = room.get("id").asText();
        String inviteCode = room.get("inviteCode").asText();
        joinRoom(userB.token(), inviteCode);
        joinRoom(userC.token(), inviteCode);

        // A & B connect live over STOMP; C stays disconnected initially
        StompSession sessionA = connectStomp(userA.token());
        StompSession sessionB = connectStomp(userB.token());
        BlockingQueue<RoomChatEventDto> eventsA = subscribeRoom(sessionA, roomId);
        BlockingQueue<RoomChatEventDto> eventsB = subscribeRoom(sessionB, roomId);
        Thread.sleep(250);

        // Scenario 1: User A sends a message to the group
        ResponseEntity<JsonNode> sendRes = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of(
                    "content", "Meet at Central Station at 6 PM",
                    "clientMessageId", "msg-1-" + UUID.randomUUID()
                ),
                authHeaders(userA.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, sendRes.getStatusCode());
        assertNotNull(sendRes.getBody());
        String msgId = sendRes.getBody().get("id").asText();
        long msgSeq = sendRes.getBody().get("messageSeq").asLong();

        // B receives MESSAGE_CREATED over STOMP
        RoomChatEventDto createdEvtB = awaitEvent(eventsB, "MESSAGE_CREATED", 5);
        assertNotNull(createdEvtB);
        assertEquals(msgId, createdEvtB.message().id());

        // C is offline -> Info shows B in deliveredTo, readBy empty, sender A excluded
        ResponseEntity<JsonNode> infoBeforeRead = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages/" + msgId + "/info",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(userA.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, infoBeforeRead.getStatusCode());
        assertEquals(0, infoBeforeRead.getBody().get("readBy").size());
        assertEquals(1, infoBeforeRead.getBody().get("deliveredTo").size());
        assertEquals(userB.userId(), infoBeforeRead.getBody().get("deliveredTo").get(0).get("userId").asText());
        assertEquals(2, infoBeforeRead.getBody().get("totalRecipients").asInt());

        // User C connects / opens app list (/api/chat/rooms) WITHOUT opening conversation -> Delivered ONLY, NOT Seen!
        ResponseEntity<JsonNode> cChatRooms = restTemplate.exchange(
            "/api/chat/rooms",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(userC.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, cChatRooms.getStatusCode());
        assertEquals(1L, cChatRooms.getBody().get(0).get("unreadCount").asLong());

        // A sees DELIVERY_RECEIPT over STOMP for C
        RoomChatEventDto deliveryEvtA = awaitEvent(eventsA, "DELIVERY_RECEIPT", 5);
        assertNotNull(deliveryEvtA);
        assertEquals(userC.userId(), deliveryEvtA.deliveryAck().userId());

        // Duplicate delivery ack does NOT create duplicate receipts
        restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages/delivered",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("upToSeq", msgSeq), authHeaders(userC.token())),
            JsonNode.class
        );
        assertEquals(2, receiptRepository.findAllByMessageIdWithRecipient(UUID.fromString(msgId)).size());

        // Scenario 2 & 3 & 4 & 5: User B actually opens/views conversation and marks read; C does not
        ResponseEntity<JsonNode> readResB = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages/read",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("upToSeq", msgSeq), authHeaders(userB.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, readResB.getStatusCode());

        RoomChatEventDto readEvtA = awaitEvent(eventsA, "READ_RECEIPT", 5);
        assertNotNull(readEvtA);
        assertEquals(userB.userId(), readEvtA.readAck().userId());
        assertTrue(readEvtA.readAck().readMessageIds().toString().contains(msgId));

        // Duplicate read ack keeps unique row count == 2
        restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages/read",
            HttpMethod.POST,
            new HttpEntity<>(Map.of("upToSeq", msgSeq), authHeaders(userB.token())),
            JsonNode.class
        );
        assertEquals(2, receiptRepository.findAllByMessageIdWithRecipient(UUID.fromString(msgId)).size());

        // A opens Message Info -> B ONLY in readBy, C ONLY in deliveredTo, A excluded
        ResponseEntity<JsonNode> infoAfterBRead = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages/" + msgId + "/info",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(userA.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, infoAfterBRead.getStatusCode());
        JsonNode infoJson = infoAfterBRead.getBody();
        assertEquals("READ", infoJson.get("deliveryStatus").asText());
        assertEquals(1, infoJson.get("readBy").size());
        assertEquals(userB.userId(), infoJson.get("readBy").get(0).get("userId").asText());
        assertNotNull(infoJson.get("readBy").get(0).get("readAt").asText());
        assertEquals(1, infoJson.get("deliveredTo").size());
        assertEquals(userC.userId(), infoJson.get("deliveredTo").get(0).get("userId").asText());
        assertNull(infoJson.get("deliveredTo").get(0).get("readAt").asText(null));
        assertEquals(2, infoJson.get("totalRecipients").asInt());

        // Non-sender B cannot inspect A's message info
        ResponseEntity<JsonNode> nonSenderInfo = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages/" + msgId + "/info",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(userB.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, nonSenderInfo.getStatusCode());

        // Persistence across reload (Scenario 10)
        ResponseEntity<JsonNode> reloadedA = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages?limit=30",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(userA.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, reloadedA.getStatusCode());
        assertEquals("READ", reloadedA.getBody().get("messages").get(0).get("deliveryStatus").asText());

        sessionA.disconnect();
        sessionB.disconnect();
    }

    @Test
    void deleteForMeAndDeleteForEveryoneEnforceAuthorizationAndPersist() throws Exception {
        Session userA = registerUser("SenderA");
        Session userB = registerUser("MemberB");
        Session userC = registerUser("MemberC");

        JsonNode room = createRoom(userA.token(), "Delete Test Room");
        String roomId = room.get("id").asText();
        String inviteCode = room.get("inviteCode").asText();
        joinRoom(userB.token(), inviteCode);
        joinRoom(userC.token(), inviteCode);

        StompSession sessionB = connectStomp(userB.token());
        StompSession sessionC = connectStomp(userC.token());
        BlockingQueue<RoomChatEventDto> eventsB = subscribeRoom(sessionB, roomId);
        BlockingQueue<RoomChatEventDto> eventsC = subscribeRoom(sessionC, roomId);
        Thread.sleep(200);

        ResponseEntity<JsonNode> sendRes = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of(
                    "content", "Secret meetup pin",
                    "messageType", "LOCATION_PIN",
                    "latitude", 17.44,
                    "longitude", 78.38,
                    "placeLabel", "Gate 3",
                    "clientMessageId", "del-1-" + UUID.randomUUID()
                ),
                authHeaders(userA.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, sendRes.getStatusCode());
        String msgId = sendRes.getBody().get("id").asText();

        // Scenario 8: User B cannot delete User A's message for everyone
        ResponseEntity<JsonNode> forbiddenDelete = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages/" + msgId + "?scope=EVERYONE",
            HttpMethod.DELETE,
            new HttpEntity<>(authHeaders(userB.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.FORBIDDEN, forbiddenDelete.getStatusCode());

        // Verify original message is untouched
        ResponseEntity<JsonNode> cHistoryBefore = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages?limit=20",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(userC.token())),
            JsonNode.class
        );
        assertEquals("Secret meetup pin", cHistoryBefore.getBody().get("messages").get(0).get("content").asText());

        // Scenario 9: User B deletes for me -> hidden ONLY for B, A and C still see original
        ResponseEntity<JsonNode> deleteForMeB = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages/" + msgId + "?scope=ME",
            HttpMethod.DELETE,
            new HttpEntity<>(authHeaders(userB.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, deleteForMeB.getStatusCode());
        assertEquals("ME", deleteForMeB.getBody().get("scope").asText());

        ResponseEntity<JsonNode> bHistoryAfterDeleteForMe = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages?limit=20",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(userB.token())),
            JsonNode.class
        );
        assertEquals(0, bHistoryAfterDeleteForMe.getBody().get("messages").size());

        ResponseEntity<JsonNode> cHistoryAfterDeleteForMe = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages?limit=20",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(userC.token())),
            JsonNode.class
        );
        assertEquals(1, cHistoryAfterDeleteForMe.getBody().get("messages").size());
        assertEquals("Secret meetup pin", cHistoryAfterDeleteForMe.getBody().get("messages").get(0).get("content").asText());

        // Send message 2 by A for Scenario 6 & 7: Delete for everyone
        ResponseEntity<JsonNode> sendRes2 = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages",
            HttpMethod.POST,
            new HttpEntity<>(
                Map.of(
                    "content", "Confidential location note",
                    "placeLabel", "Food Court",
                    "messageType", "LOCATION_PIN",
                    "latitude", 17.45,
                    "longitude", 78.39,
                    "clientMessageId", "del-2-" + UUID.randomUUID()
                ),
                authHeaders(userA.token())
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.CREATED, sendRes2.getStatusCode());
        String msg2Id = sendRes2.getBody().get("id").asText();

        ResponseEntity<JsonNode> deleteEveryoneRes = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages/" + msg2Id + "?scope=EVERYONE",
            HttpMethod.DELETE,
            new HttpEntity<>(authHeaders(userA.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, deleteEveryoneRes.getStatusCode());
        assertEquals("EVERYONE", deleteEveryoneRes.getBody().get("scope").asText());
        assertEquals(
            "This message was deleted",
            deleteEveryoneRes.getBody().get("updatedMessage").get("content").asText()
        );
        assertTrue(deleteEveryoneRes.getBody().get("updatedMessage").get("deletedForEveryone").asBoolean());

        // Connected members B & C receive MESSAGE_DELETED over STOMP
        RoomChatEventDto delEvtB = awaitEvent(eventsB, "MESSAGE_DELETED", 5);
        RoomChatEventDto delEvtC = awaitEvent(eventsC, "MESSAGE_DELETED", 5);
        assertNotNull(delEvtB);
        assertNotNull(delEvtC);
        assertEquals("This message was deleted", delEvtB.messageDeleted().updatedMessage().content());
        assertTrue(delEvtC.messageDeleted().updatedMessage().deletedForEveryone());
        assertNull(delEvtC.messageDeleted().updatedMessage().placeLabel());

        // Reload DB / History -> original content is scrubbed permanently across restart/refresh (Scenario 10)
        ResponseEntity<JsonNode> cHistoryAfterEveryone = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages?limit=20",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(userC.token())),
            JsonNode.class
        );
        List<String> contentsForC = cHistoryAfterEveryone.getBody().get("messages")
            .findValuesAsText("content");
        assertFalse(contentsForC.contains("Confidential location note"));
        assertTrue(contentsForC.contains("This message was deleted"));

        RoomMessage entityInDb = messageRepository.findById(UUID.fromString(msg2Id)).orElseThrow();
        assertTrue(entityInDb.isDeletedForEveryone());
        assertEquals("This message was deleted", entityInDb.getContent());
        assertNull(entityInDb.getPlaceLabel());
        assertNull(entityInDb.getLatitude());

        // System messages cannot be deleted for everyone (400 BAD_REQUEST)
        RoomMessage sysMsg = new RoomMessage();
        sysMsg.setRoom(roomRepository.findById(UUID.fromString(roomId)).orElseThrow());
        sysMsg.setSender(userRepository.findById(UUID.fromString(userA.userId())).orElseThrow());
        sysMsg.setMessageSeq(messageRepository.nextMessageSeq());
        sysMsg.setMessageType(RoomMessageType.SYSTEM);
        sysMsg.setContent("System event");
        sysMsg.setCreatedAt(Instant.now());
        sysMsg = messageRepository.saveAndFlush(sysMsg);

        ResponseEntity<JsonNode> sysDeleteRes = restTemplate.exchange(
            "/api/rooms/" + roomId + "/messages/" + sysMsg.getId() + "?scope=EVERYONE",
            HttpMethod.DELETE,
            new HttpEntity<>(authHeaders(userA.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.BAD_REQUEST, sysDeleteRes.getStatusCode());

        sessionB.disconnect();
        sessionC.disconnect();
    }
}
