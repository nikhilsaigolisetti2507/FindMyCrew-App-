package com.findmycrew;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.dto.CreateRoomRequest;
import com.findmycrew.dto.JoinRoomRequest;
import com.findmycrew.dto.LocationBroadcastEventDto;
import com.findmycrew.dto.LocationUpdateRequest;
import com.findmycrew.dto.RegisterRequest;
import com.findmycrew.model.MemberLocationStatus;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.lang.reflect.Type;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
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
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
@ActiveProfiles("test")
class FinalDeviceFixesIntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private MockMvc mockMvc;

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

    private AuthSession registerUser(String tag) throws Exception {
        String unique = UUID.randomUUID().toString().substring(0, 8);
        String email = tag + "-" + unique + "@findmycrew.test";
        RegisterRequest req = new RegisterRequest(
            "User " + tag,
            tag.toLowerCase() + "_" + unique,
            email,
            "CrewPass123!",
            "#789579",
            null,
            true
        );
        MvcResult res = mockMvc.perform(
                post("/api/auth/register")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(req))
            )
            .andExpect(status().isCreated())
            .andReturn();
        JsonNode root = objectMapper.readTree(res.getResponse().getContentAsString());
        return new AuthSession(
            root.get("user").get("id").asText(),
            root.get("accessToken").asText(),
            email
        );
    }

    private HttpHeaders authHeaders(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.APPLICATION_JSON);
        return headers;
    }

    @Test
    void storesOriginalHighResImageWithoutLossyDestructionAndServesThumbnailPlusMetadata()
        throws Exception {
        AuthSession alice = registerUser("img_orig");
        AuthSession bob = registerUser("img_peer");

        MvcResult roomRes = mockMvc.perform(
                post("/api/rooms")
                    .header("Authorization", "Bearer " + alice.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        objectMapper.writeValueAsString(
                            new CreateRoomRequest("Photo Quality Room", "Original + Thumb", "compass", "#789579")
                        )
                    )
            )
            .andExpect(status().isCreated())
            .andReturn();
        JsonNode room = objectMapper.readTree(roomRes.getResponse().getContentAsString());
        String roomId = room.get("id").asText();
        String inviteCode = room.get("inviteCode").asText();

        mockMvc.perform(
                post("/api/rooms/join-by-code")
                    .header("Authorization", "Bearer " + bob.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new JoinRoomRequest(inviteCode)))
            )
            .andExpect(status().isOk());

        // Generate a real 1200x800 PNG (aspect ratio 3:2) so ImageIO measures dimensions & builds thumbnail
        BufferedImage img = new BufferedImage(1200, 800, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        try {
            g.setColor(new Color(45, 110, 75));
            g.fillRect(0, 0, 1200, 800);
            g.setColor(Color.WHITE);
            g.fillOval(250, 150, 700, 500);
        } finally {
            g.dispose();
        }
        ByteArrayOutputStream pngOut = new ByteArrayOutputStream();
        ImageIO.write(img, "png", pngOut);
        byte[] originalPngBytes = pngOut.toByteArray();

        MvcResult uploadRes = mockMvc.perform(
                multipart("/api/media/upload")
                    .file(new MockMultipartFile("file", "crew-fullres.png", "image/png", originalPngBytes))
                    .param("category", "CHAT_PHOTO")
                    .header("Authorization", "Bearer " + alice.token())
            )
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.width").value(1200))
            .andExpect(jsonPath("$.height").value(800))
            .andExpect(jsonPath("$.sizeBytes").value(originalPngBytes.length))
            .andReturn();

        JsonNode uploadJson = objectMapper.readTree(uploadRes.getResponse().getContentAsString());
        String mediaUrl = uploadJson.get("url").asText();
        String thumbnailUrl = uploadJson.get("thumbnailUrl").asText();
        assertTrue(thumbnailUrl.endsWith("/thumbnail"));

        // Original URL must return the EXACT byte-for-byte un-squashed file
        MvcResult origDownload = mockMvc.perform(get(mediaUrl))
            .andExpect(status().isOk())
            .andReturn();
        assertArrayEquals(originalPngBytes, origDownload.getResponse().getContentAsByteArray());

        // Thumbnail URL must return an aspect-ratio-preserving image scaled down to <= 480px
        MvcResult thumbDownload = mockMvc.perform(get(thumbnailUrl))
            .andExpect(status().isOk())
            .andReturn();
        byte[] thumbBytes = thumbDownload.getResponse().getContentAsByteArray();
        BufferedImage thumbImg = ImageIO.read(new ByteArrayInputStream(thumbBytes));
        assertNotNull(thumbImg);
        assertEquals(480, thumbImg.getWidth());
        assertEquals(320, thumbImg.getHeight());

        // Persist message in room chat & confirm receiver history retains full metadata
        mockMvc.perform(
                post("/api/rooms/" + roomId + "/messages")
                    .header("Authorization", "Bearer " + alice.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        objectMapper.writeValueAsString(
                            Map.of(
                                "content", "Trail lookout",
                                "messageType", "IMAGE",
                                "mediaUrl", mediaUrl,
                                "thumbnailUrl", thumbnailUrl,
                                "mediaWidth", 1200,
                                "mediaHeight", 800,
                                "mediaSizeBytes", originalPngBytes.length
                            )
                        )
                    )
            )
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.mediaUrl").value(mediaUrl))
            .andExpect(jsonPath("$.thumbnailUrl").value(thumbnailUrl))
            .andExpect(jsonPath("$.mediaWidth").value(1200))
            .andExpect(jsonPath("$.mediaHeight").value(800));

        mockMvc.perform(
                get("/api/rooms/" + roomId + "/messages")
                    .header("Authorization", "Bearer " + bob.token())
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.messages[0].mediaUrl").value(mediaUrl))
            .andExpect(jsonPath("$.messages[0].thumbnailUrl").value(thumbnailUrl))
            .andExpect(jsonPath("$.messages[0].mediaWidth").value(1200))
            .andExpect(jsonPath("$.messages[0].mediaHeight").value(800));
    }

    @Test
    void nativeBackgroundServiceHeartbeatPreventsFalseOfflineWhenUiWebSocketCloses()
        throws Exception {
        AuthSession alice = registerUser("bg_alice");
        AuthSession bob = registerUser("bg_bob");

        MvcResult roomRes = mockMvc.perform(
                post("/api/rooms")
                    .header("Authorization", "Bearer " + alice.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        objectMapper.writeValueAsString(
                            new CreateRoomRequest("Background Sync Room", "Resilience", "compass", "#789579")
                        )
                    )
            )
            .andExpect(status().isCreated())
            .andReturn();
        JsonNode room = objectMapper.readTree(roomRes.getResponse().getContentAsString());
        String roomId = room.get("id").asText();
        String inviteCode = room.get("inviteCode").asText();

        mockMvc.perform(
                post("/api/rooms/join-by-code")
                    .header("Authorization", "Bearer " + bob.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new JoinRoomRequest(inviteCode)))
            )
            .andExpect(status().isOk());

        WebSocketStompClient clientA = createStompClient();
        WebSocketStompClient clientB = createStompClient();
        BlockingQueue<LocationBroadcastEventDto> bobEvents = new LinkedBlockingQueue<>();

        StompSession sessionA = connectStomp(clientA, alice.token());
        StompSession sessionB = connectStomp(clientB, bob.token());
        sessionB.subscribe("/topic/rooms/" + roomId + "/locations", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return LocationBroadcastEventDto.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                bobEvents.offer((LocationBroadcastEventDto) payload);
            }
        });
        Thread.sleep(250);

        restTemplate.exchange(
            "/api/locations/share/start",
            HttpMethod.POST,
            new HttpEntity<>(Map.of(), authHeaders(alice.token())),
            JsonNode.class
        );
        bobEvents.poll(2, TimeUnit.SECONDS);

        // Native ForegroundService sends background GPS update with X-FindMyCrew-Tracking-Mode: background-service
        HttpHeaders bgHeaders = authHeaders(alice.token());
        bgHeaders.set("X-FindMyCrew-Tracking-Mode", "background-service");
        ResponseEntity<JsonNode> updateRes = restTemplate.exchange(
            "/api/locations/update",
            HttpMethod.PUT,
            new HttpEntity<>(
                new LocationUpdateRequest(17.3850, 78.4867, 6.5, 510.0, 0.2, 45.0, System.currentTimeMillis(), 1L),
                bgHeaders
            ),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, updateRes.getStatusCode());
        LocationBroadcastEventDto liveUpdateEvt = bobEvents.poll(3, TimeUnit.SECONDS);
        assertNotNull(liveUpdateEvt);
        assertEquals("LOCATION_UPDATED", liveUpdateEvt.eventType());
        assertEquals(MemberLocationStatus.LIVE, liveUpdateEvt.memberLocation().status());
        bobEvents.clear();

        // Simulate user swiping FindMyCrew UI away from Recent Apps -> JS STOMP closes
        sessionA.disconnect();

        // Must NOT broadcast premature MEMBER_OFFLINE while background ForegroundService heartbeat is active
        LocationBroadcastEventDto falseOffline = bobEvents.poll(700, TimeUnit.MILLISECONDS);
        assertNull(falseOffline);

        ResponseEntity<JsonNode> snapshot = restTemplate.exchange(
            "/api/rooms/" + roomId + "/locations",
            HttpMethod.GET,
            new HttpEntity<>(authHeaders(bob.token())),
            JsonNode.class
        );
        assertEquals(HttpStatus.OK, snapshot.getStatusCode());
        boolean foundAliceLive = false;
        for (JsonNode member : snapshot.getBody().get("members")) {
            if (alice.userId().equals(member.get("userId").asText())) {
                foundAliceLive = MemberLocationStatus.LIVE.name().equals(member.get("status").asText())
                    && member.get("online").asBoolean();
            }
        }
        assertTrue(foundAliceLive, "Member with active background service heartbeat must remain LIVE after UI WS close");

        // Explicit stop sharing immediately marks SHARING_DISABLED
        restTemplate.exchange(
            "/api/locations/share/stop",
            HttpMethod.POST,
            new HttpEntity<>(Map.of(), authHeaders(alice.token())),
            JsonNode.class
        );
        LocationBroadcastEventDto stoppedEvt = bobEvents.poll(3, TimeUnit.SECONDS);
        assertNotNull(stoppedEvt);
        assertEquals("SHARING_STOPPED", stoppedEvt.eventType());
        assertFalse(stoppedEvt.memberLocation().sharingEnabled());

        if (sessionB.isConnected()) sessionB.disconnect();
    }

    @Test
    void enforcesAuthAndQueryValidationOnPlacesProxyEndpoint() throws Exception {
        mockMvc.perform(get("/api/places/search").param("q", "Charminar"))
            .andExpect(status().isUnauthorized());

        AuthSession user = registerUser("places_auth");
        mockMvc.perform(
                get("/api/places/search")
                    .param("q", "a")
                    .header("Authorization", "Bearer " + user.token())
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("INVALID_QUERY"));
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
        CompletableFuture<StompSession> future = new CompletableFuture<>();
        client.connectAsync(
            wsUrl,
            new WebSocketHttpHeaders(),
            headers,
            new StompSessionHandlerAdapter() {
                @Override
                public void afterConnected(StompSession session, StompHeaders connectedHeaders) {
                    future.complete(session);
                }

                @Override
                public void handleTransportError(StompSession session, Throwable exception) {
                    if (!future.isDone()) {
                        future.completeExceptionally(exception);
                    }
                }
            }
        );
        return future.get(8, TimeUnit.SECONDS);
    }
}
