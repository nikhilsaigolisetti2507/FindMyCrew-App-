package com.findmycrew;

import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.dto.CreateRoomRequest;
import com.findmycrew.dto.JoinRoomRequest;
import com.findmycrew.dto.RegisterRequest;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ChatMediaReplyAndClearIntegrationTest {

    // Minimal valid 1x1 PNG bytes (magic signature + IHDR + IDAT + IEND)
    private static final byte[] MINIMAL_PNG = new byte[] {
        (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
        0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
        0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
        0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, (byte) 0xC4, (byte) 0x89,
        0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44,
        (byte) 0xAE, 0x42, 0x60, (byte) 0x82
    };

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private String registerUser(String name, String prefix) throws Exception {
        long ts = System.nanoTime();
        MvcResult res = mockMvc.perform(
                post("/api/auth/register")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        objectMapper.writeValueAsString(
                            new RegisterRequest(
                                name,
                                prefix + "_" + ts,
                                prefix + ts + "@findmycrew.test",
                                "CrewPass123!",
                                "#4F8460",
                                null,
                                true
                            )
                        )
                    )
            )
            .andExpect(status().isCreated())
            .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString()).get("accessToken").asText();
    }

    @Test
    void supportsMediaUploadChatReplyAndPerUserClearChat() throws Exception {
        String tokenA = registerUser("Alice Rivera", "alice");
        String tokenB = registerUser("Bob Chen", "bob");

        MvcResult room1Res = mockMvc.perform(
                post("/api/rooms")
                    .header("Authorization", "Bearer " + tokenA)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(
                        new CreateRoomRequest("Summit Crew", "Room 1", "compass", "#789579", false)
                    ))
            )
            .andExpect(status().isCreated())
            .andReturn();
        JsonNode room1Json = objectMapper.readTree(room1Res.getResponse().getContentAsString());
        String room1Id = room1Json.get("id").asText();
        String room1Code = room1Json.get("inviteCode").asText();

        MvcResult room2Res = mockMvc.perform(
                post("/api/rooms")
                    .header("Authorization", "Bearer " + tokenA)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(
                        new CreateRoomRequest("Other Crew", "Room 2", "map", "#4F8460", false)
                    ))
            )
            .andExpect(status().isCreated())
            .andReturn();
        String room2Id = objectMapper.readTree(room2Res.getResponse().getContentAsString()).get("id").asText();

        mockMvc.perform(
                post("/api/rooms/join-by-code")
                    .header("Authorization", "Bearer " + tokenB)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new JoinRoomRequest(room1Code)))
            )
            .andExpect(status().isOk());

        // 1. Reject non-image spoofed MIME payload
        MockMultipartFile badFile = new MockMultipartFile(
            "file",
            "script.png",
            "image/png",
            "<script>alert(1)</script>".getBytes(StandardCharsets.UTF_8)
        );
        mockMvc.perform(
                multipart("/api/media/upload")
                    .file(badFile)
                    .param("category", "CHAT_PHOTO")
                    .header("Authorization", "Bearer " + tokenA)
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("UNSUPPORTED_MEDIA_TYPE"));

        // 2. Upload valid PNG image and verify GET bytes
        MockMultipartFile goodFile = new MockMultipartFile(
            "file",
            "trail.png",
            "image/png",
            MINIMAL_PNG
        );
        MvcResult uploadRes = mockMvc.perform(
                multipart("/api/media/upload")
                    .file(goodFile)
                    .param("category", "CHAT_PHOTO")
                    .header("Authorization", "Bearer " + tokenA)
            )
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.contentType").value("image/png"))
            .andReturn();
        String mediaUrl = objectMapper.readTree(uploadRes.getResponse().getContentAsString()).get("url").asText();

        mockMvc.perform(get(mediaUrl))
            .andExpect(status().isOk())
            .andExpect(header().string("Content-Type", "image/png"))
            .andExpect(content().bytes(MINIMAL_PNG));

        // 3. Send IMAGE message and capture its ID
        MvcResult imgMsgRes = mockMvc.perform(
                post("/api/rooms/" + room1Id + "/messages")
                    .header("Authorization", "Bearer " + tokenA)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(Map.of(
                        "messageType", "IMAGE",
                        "mediaUrl", mediaUrl,
                        "content", "View from ridge",
                        "clientMessageId", "img-" + UUID.randomUUID()
                    )))
            )
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.mediaUrl").value(mediaUrl))
            .andReturn();
        String imgMsgId = objectMapper.readTree(imgMsgRes.getResponse().getContentAsString()).get("id").asText();

        // 4. Reject cross-room reply targeting Room 1's message inside Room 2
        mockMvc.perform(
                post("/api/rooms/" + room2Id + "/messages")
                    .header("Authorization", "Bearer " + tokenA)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(Map.of(
                        "content", "Cross room leak test",
                        "replyToMessageId", imgMsgId,
                        "clientMessageId", "cross-" + UUID.randomUUID()
                    )))
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("INVALID_REPLY_TARGET"));

        // 5. Bob replies to Alice's image message inside Room 1
        mockMvc.perform(
                post("/api/rooms/" + room1Id + "/messages")
                    .header("Authorization", "Bearer " + tokenB)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(Map.of(
                        "content", "Awesome view!",
                        "replyToMessageId", imgMsgId,
                        "clientMessageId", "rep-" + UUID.randomUUID()
                    )))
            )
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.replyTo.messageId").value(imgMsgId))
            .andExpect(jsonPath("$.replyTo.senderName").value("Alice Rivera"))
            .andExpect(jsonPath("$.replyTo.messageType").value("IMAGE"))
            .andExpect(jsonPath("$.replyTo.preview").value("Photo: View from ridge"));

        // 6. Alice clears Room 1 chat for herself; Alice sees 0 messages, Bob still sees both messages
        mockMvc.perform(
                delete("/api/rooms/" + room1Id + "/messages")
                    .header("Authorization", "Bearer " + tokenA)
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.roomId").value(room1Id));

        mockMvc.perform(
                get("/api/rooms/" + room1Id + "/messages?limit=20")
                    .header("Authorization", "Bearer " + tokenA)
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.messages", hasSize(0)));

        mockMvc.perform(
                get("/api/chat/rooms")
                    .header("Authorization", "Bearer " + tokenA)
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[?(@.roomId=='" + room1Id + "')].lastMessage").value(hasSize(1)))
            .andExpect(jsonPath("$[0].roomId").exists());

        mockMvc.perform(
                get("/api/rooms/" + room1Id + "/messages?limit=20")
                    .header("Authorization", "Bearer " + tokenB)
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.messages", hasSize(2)));

        // 7. New message from Bob after Alice cleared chat appears cleanly for Alice
        mockMvc.perform(
                post("/api/rooms/" + room1Id + "/messages")
                    .header("Authorization", "Bearer " + tokenB)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(Map.of(
                        "content", "Are we heading down soon?",
                        "clientMessageId", "after-" + UUID.randomUUID()
                    )))
            )
            .andExpect(status().isCreated());

        mockMvc.perform(
                get("/api/rooms/" + room1Id + "/messages?limit=20")
                    .header("Authorization", "Bearer " + tokenA)
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.messages", hasSize(1)))
            .andExpect(jsonPath("$.messages[0].content").value("Are we heading down soon?"));

        // Confirm Alice's cleared summary before vs after
        mockMvc.perform(
                delete("/api/rooms/" + room1Id + "/messages")
                    .header("Authorization", "Bearer " + tokenA)
            )
            .andExpect(status().isOk());

        mockMvc.perform(
                get("/api/chat/rooms")
                    .header("Authorization", "Bearer " + tokenA)
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[?(@.roomId=='" + room1Id + "')].lastMessage").value(org.hamcrest.Matchers.contains(nullValue())));
    }

    @Test
    void validatesCompressedJpegWebpRejectsHeicAndOversizedPayloads() throws Exception {
        String token = registerUser("Nina Compressed", "ninacomp");

        // 1. Compressed ~380 KB JPEG stored cleanly with normalized .jpg name and cache headers
        byte[] jpegPayload = new byte[380 * 1024];
        jpegPayload[0] = (byte) 0xFF;
        jpegPayload[1] = (byte) 0xD8;
        jpegPayload[2] = (byte) 0xFF;
        jpegPayload[3] = (byte) 0xE0;
        MockMultipartFile jpegFile = new MockMultipartFile(
            "file",
            "IMG_HIGHRES.HEIC",
            "image/jpeg",
            jpegPayload
        );
        MvcResult jpegRes = mockMvc.perform(
                multipart("/api/media/upload")
                    .file(jpegFile)
                    .param("category", "CHAT_PHOTO")
                    .header("Authorization", "Bearer " + token)
            )
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.contentType").value("image/jpeg"))
            .andExpect(jsonPath("$.sizeBytes").value(380 * 1024))
            .andExpect(jsonPath("$.fileName").value("IMG_HIGHRES.jpg"))
            .andReturn();
        String jpegUrl = objectMapper.readTree(jpegRes.getResponse().getContentAsString()).get("url").asText();

        mockMvc.perform(get(jpegUrl))
            .andExpect(status().isOk())
            .andExpect(header().string("Content-Type", "image/jpeg"))
            .andExpect(header().string("X-Content-Type-Options", "nosniff"));

        // 2. Valid compressed WEBP (with VP8 chunk) accepted for transparent PNG compression
        byte[] webpPayload = new byte[] {
            'R', 'I', 'F', 'F',
            0x20, 0x00, 0x00, 0x00,
            'W', 'E', 'B', 'P',
            'V', 'P', '8', 'L',
            0x00, 0x00, 0x00, 0x00
        };
        MockMultipartFile webpFile = new MockMultipartFile(
            "file",
            "sticker.png",
            "image/webp",
            webpPayload
        );
        mockMvc.perform(
                multipart("/api/media/upload")
                    .file(webpFile)
                    .param("category", "CHAT_PHOTO")
                    .header("Authorization", "Bearer " + token)
            )
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.contentType").value("image/webp"))
            .andExpect(jsonPath("$.fileName").value("sticker.webp"));

        // 3. Spoofed WEBP header missing VP8 chunk rejected cleanly
        byte[] badWebp = new byte[] {
            'R', 'I', 'F', 'F', 0, 0, 0, 0, 'W', 'E', 'B', 'P', 'X', 'Y', 'Z', '0'
        };
        mockMvc.perform(
                multipart("/api/media/upload")
                    .file(new MockMultipartFile("file", "bad.webp", "image/webp", badWebp))
                    .header("Authorization", "Bearer " + token)
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("UNSUPPORTED_MEDIA_TYPE"));

        // 4. Unconverted raw HEIC box rejected with clear conversion message
        byte[] rawHeic = new byte[] {
            0x00, 0x00, 0x00, 0x18,
            'f', 't', 'y', 'p',
            'h', 'e', 'i', 'c',
            0x00, 0x00, 0x00, 0x00
        };
        mockMvc.perform(
                multipart("/api/media/upload")
                    .file(new MockMultipartFile("file", "cam.heic", "image/heic", rawHeic))
                    .header("Authorization", "Bearer " + token)
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("UNSUPPORTED_MEDIA_TYPE"));

        // 5. High-resolution > 5 MB upload (6 MB) accepted while > 12 MB upload rejected with MEDIA_TOO_LARGE
        byte[] highResJpeg = new byte[(6 * 1024 * 1024)];
        highResJpeg[0] = (byte) 0xFF;
        highResJpeg[1] = (byte) 0xD8;
        highResJpeg[2] = (byte) 0xFF;
        mockMvc.perform(
                multipart("/api/media/upload")
                    .file(new MockMultipartFile("file", "highres.jpg", "image/jpeg", highResJpeg))
                    .header("Authorization", "Bearer " + token)
            )
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.sizeBytes").value(highResJpeg.length));

        byte[] oversizedJpeg = new byte[(12 * 1024 * 1024) + 128];
        oversizedJpeg[0] = (byte) 0xFF;
        oversizedJpeg[1] = (byte) 0xD8;
        oversizedJpeg[2] = (byte) 0xFF;
        mockMvc.perform(
                multipart("/api/media/upload")
                    .file(new MockMultipartFile("file", "huge.jpg", "image/jpeg", oversizedJpeg))
                    .header("Authorization", "Bearer " + token)
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("MEDIA_TOO_LARGE"));
    }
}
