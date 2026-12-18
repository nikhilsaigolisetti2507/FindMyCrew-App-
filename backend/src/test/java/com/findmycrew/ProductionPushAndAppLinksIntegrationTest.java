package com.findmycrew;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.model.PushDeviceToken;
import com.findmycrew.model.RoomInvitation;
import com.findmycrew.model.User;
import com.findmycrew.repository.PushDeviceTokenRepository;
import com.findmycrew.repository.RoomInvitationRepository;
import com.findmycrew.repository.UserRepository;
import com.findmycrew.service.EmailService;
import com.findmycrew.service.FcmMessageSender;
import com.findmycrew.service.PushNotificationDispatcher;
import com.findmycrew.service.PushNotificationPayload;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {
    "app.notifications.push.enabled=true",
    "app.app-links.android-sha256-fingerprints=AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99"
})
class ProductionPushAndAppLinksIntegrationTest {

    @TestConfiguration
    static class MockFcmConfig {
        static final CopyOnWriteArrayList<Map.Entry<String, PushNotificationPayload>> SENT =
            new CopyOnWriteArrayList<>();

        @Bean
        @Primary
        FcmMessageSender recordingFcmSender() {
            return new FcmMessageSender() {
                @Override
                public boolean isReady() {
                    return true;
                }

                @Override
                public SendOutcome sendToToken(String fcmToken, PushNotificationPayload payload) {
                    if (fcmToken != null && fcmToken.contains("unregistered")) {
                        return SendOutcome.INVALID_TOKEN;
                    }
                    SENT.add(Map.entry(fcmToken, payload));
                    return SendOutcome.SENT;
                }
            };
        }
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private PushDeviceTokenRepository pushDeviceTokenRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RoomInvitationRepository invitationRepository;

    @Autowired
    private PushNotificationDispatcher pushNotificationDispatcher;

    @Test
    void fcmTokenRegistrationReclaimMuteDispatchAndInvalidCleanupWorkEndToEnd() throws Exception {
        MockFcmConfig.SENT.clear();

        String aliceEmail = "fcm-alice-" + UUID.randomUUID() + "@findmycrew.test";
        String bobEmail = "fcm-bob-" + UUID.randomUUID() + "@findmycrew.test";
        String carolEmail = "fcm-carol-" + UUID.randomUUID() + "@findmycrew.test";

        String aliceToken = registerAndGetJwt("Alice Fcm", aliceEmail, "Password123!");
        String bobToken = registerAndGetJwt("Bob Fcm", bobEmail, "Password123!");
        String carolToken = registerAndGetJwt("Carol Fcm", carolEmail, "Password123!");

        // Shared physical phone: Alice registers device token first, then Bob signs in on same phone
        String sharedPhoneToken = "fcm-phone-shared-" + UUID.randomUUID();
        registerPushToken(aliceToken, sharedPhoneToken, "ANDROID", "FCM", "device-shared-1", "Pixel 8");
        registerPushToken(bobToken, sharedPhoneToken, "ANDROID", "FCM", "device-shared-1", "Pixel 8");

        User aliceUser = userRepository.findByEmailIgnoreCase(aliceEmail).orElseThrow();
        User bobUser = userRepository.findByEmailIgnoreCase(bobEmail).orElseThrow();
        User carolUser = userRepository.findByEmailIgnoreCase(carolEmail).orElseThrow();

        assertTrue(pushDeviceTokenRepository.findAllByUserId(aliceUser.getId()).isEmpty(),
            "Token previously registered on Alice's device must be reclaimed when Bob logs in on that token");
        assertEquals(1, pushDeviceTokenRepository.findAllByUserId(bobUser.getId()).size());

        // Carol registers TWO devices (phone + tablet)
        String carolPhoneToken = "fcm-carol-phone-" + UUID.randomUUID();
        String carolTabletToken = "fcm-carol-tablet-" + UUID.randomUUID();
        registerPushToken(carolToken, carolPhoneToken, "ANDROID", "FCM", "carol-phone", "Galaxy S24");
        registerPushToken(carolToken, carolTabletToken, "ANDROID", "FCM", "carol-tablet", "Galaxy Tab");

        // Token rotation on Carol's phone replaces old token on that deviceId without wiping tablet
        String carolPhoneRotated = "fcm-carol-rotated-" + UUID.randomUUID();
        registerPushToken(carolToken, carolPhoneRotated, "ANDROID", "FCM", "carol-phone", "Galaxy S24");
        List<PushDeviceToken> carolDevices = pushDeviceTokenRepository.findAllByUserId(carolUser.getId());
        assertEquals(2, carolDevices.size());
        assertTrue(carolDevices.stream().anyMatch(d -> carolPhoneRotated.equals(d.getPushToken())));
        assertTrue(carolDevices.stream().anyMatch(d -> carolTabletToken.equals(d.getPushToken())));
        assertFalse(carolDevices.stream().anyMatch(d -> carolPhoneToken.equals(d.getPushToken())));

        // Create room -> invite Bob & Carol -> Alice sends group message
        MvcResult roomRes = mockMvc.perform(
                post("/api/rooms")
                    .header("Authorization", "Bearer " + aliceToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"roomName\":\"FCM Group Trip\",\"description\":\"Push check\"}")
            )
            .andExpect(status().isCreated())
            .andReturn();
        JsonNode roomJson = objectMapper.readTree(roomRes.getResponse().getContentAsString());
        String roomId = roomJson.get("id").asText();
        String inviteCode = roomJson.get("inviteCode").asText();

        joinRoom(bobToken, inviteCode);
        joinRoom(carolToken, inviteCode);

        MockFcmConfig.SENT.clear();
        mockMvc.perform(
                post("/api/rooms/" + roomId + "/messages")
                    .header("Authorization", "Bearer " + aliceToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"content\":\"Meet at Gate 4!\",\"messageType\":\"TEXT\"}")
            )
            .andExpect(status().isCreated());

        // Sender Alice does NOT receive FCM; Bob (1 device) + Carol (2 devices) receive privacy-safe payload
        assertEquals(3, MockFcmConfig.SENT.size());
        assertTrue(MockFcmConfig.SENT.stream().allMatch(e -> aliceUser.getId().toString().equals(e.getValue().senderId())));
        assertFalse(MockFcmConfig.SENT.stream().anyMatch(e -> "alice-token".equals(e.getKey())));
        PushNotificationPayload bobPayload = MockFcmConfig.SENT.stream()
            .filter(e -> sharedPhoneToken.equals(e.getKey()))
            .findFirst()
            .orElseThrow()
            .getValue();
        assertEquals("GROUP", bobPayload.conversationType());
        assertEquals(roomId, bobPayload.roomId());
        assertEquals("FCM Group Trip", bobPayload.roomName());
        assertEquals("Alice Fcm", bobPayload.senderName());
        Map<String, String> dataMap = bobPayload.toDataMap();
        assertEquals("RoomChat", dataMap.get("screen"));
        assertFalse(dataMap.containsKey("latitude"));
        assertFalse(dataMap.containsKey("longitude"));
        assertFalse(dataMap.containsKey("address"));

        // Bob mutes this room -> next message skips Bob's FCM token while Carol still receives
        mockMvc.perform(
                put("/api/rooms/" + roomId + "/notifications/mute")
                    .header("Authorization", "Bearer " + bobToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"muted\":true}")
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.muted").value(true));

        MockFcmConfig.SENT.clear();
        mockMvc.perform(
                post("/api/rooms/" + roomId + "/messages")
                    .header("Authorization", "Bearer " + aliceToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"content\":\"Muted Bob test\",\"messageType\":\"TEXT\"}")
            )
            .andExpect(status().isCreated());
        assertEquals(2, MockFcmConfig.SENT.size());
        assertFalse(MockFcmConfig.SENT.stream().anyMatch(e -> sharedPhoneToken.equals(e.getKey())));

        // Invalid / unregistered token cleanup removes dead token row from repository
        String badToken = "fcm-unregistered-" + UUID.randomUUID();
        registerPushToken(bobToken, badToken, "ANDROID", "FCM", "bob-old-phone", "Old");
        PushDeviceToken badEntity = pushDeviceTokenRepository.findByUserIdAndPushToken(bobUser.getId(), badToken).orElseThrow();
        pushNotificationDispatcher.dispatch(bobPayload, List.of(badEntity));
        assertTrue(pushDeviceTokenRepository.findByUserIdAndPushToken(bobUser.getId(), badToken).isEmpty());
    }

    @Test
    void assetLinksPreviewAndApkDownloadEndpointsWorkWithoutAuthentication() throws Exception {
        // Digital Asset Links returns configured SHA-256 certificate fingerprints for com.findmycrew.app
        mockMvc.perform(get("/.well-known/assetlinks.json"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[0].target.namespace").value("android_app"))
            .andExpect(jsonPath("$[0].target.package_name").value("com.findmycrew.app"))
            .andExpect(jsonPath("$[0].target.sha256_cert_fingerprints[0]").value(
                "AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99"
            ));

        // Create room & verify public invite preview works unauthenticated without PII
        String creatorEmail = "preview-host-" + UUID.randomUUID() + "@findmycrew.test";
        String hostToken = registerAndGetJwt("Host Preview", creatorEmail, "Password123!");
        MvcResult roomRes = mockMvc.perform(
                post("/api/rooms")
                    .header("Authorization", "Bearer " + hostToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"roomName\":\"Alpine Route\",\"description\":\"Day hike\"}")
            )
            .andExpect(status().isCreated())
            .andReturn();
        JsonNode roomJson = objectMapper.readTree(roomRes.getResponse().getContentAsString());
        String code = roomJson.get("inviteCode").asText();

        MvcResult previewRes = mockMvc.perform(get("/api/invitations/preview/" + code))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.valid").value(true))
            .andExpect(jsonPath("$.status").value("ACTIVE"))
            .andExpect(jsonPath("$.roomName").value("Alpine Route"))
            .andReturn();
        String previewBody = previewRes.getResponse().getContentAsString();
        assertFalse(previewBody.contains(creatorEmail), "Public invite preview must never leak creator email");

        // Expired invitation reports EXPIRED cleanly
        RoomInvitation inv = invitationRepository.findAll().stream()
            .filter(i -> code.equalsIgnoreCase(i.getInvitationCode()))
            .findFirst()
            .orElseThrow();
        inv.setExpiresAt(Instant.now().minus(2, ChronoUnit.HOURS));
        invitationRepository.saveAndFlush(inv);

        mockMvc.perform(get("/api/invitations/preview/" + code))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.valid").value(false))
            .andExpect(jsonPath("$.status").value("EXPIRED"));

        // Unknown invite code reports INVALID
        mockMvc.perform(get("/api/invitations/preview/NONE-9999"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.valid").value(false))
            .andExpect(jsonPath("$.status").value("INVALID"));

        // Unconfigured APK returns clean 404 JSON on /downloads/FindMyCrew.apk alias too
        mockMvc.perform(get("/downloads/FindMyCrew.apk"))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("APK_UNAVAILABLE"));
    }

    @Test
    void emailServiceConfiguresPort465SslAndNonGmailRelaysProperly() {
        JavaMailSenderImpl sender465 = new JavaMailSenderImpl();
        StaticListableBeanFactory factory = new StaticListableBeanFactory();
        factory.addBean("javaMailSender", sender465);

        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");

        EmailService smtp465 = new EmailService(
            factory.getBeanProvider(org.springframework.mail.javamail.JavaMailSender.class),
            prodEnv,
            "smtp.gmail.com",
            465,
            "mailer@gmail.com",
            "abcd efgh ijkl mnop",
            "",
            "https://findmycrew.app/reset-password",
            ""
        );
        assertTrue(smtp465.isSmtpConfigured());
        assertEquals("true", sender465.getJavaMailProperties().getProperty("mail.smtp.ssl.enable"));
        assertEquals("false", sender465.getJavaMailProperties().getProperty("mail.smtp.starttls.required"));

        JavaMailSenderImpl resendSmtp = mock(JavaMailSenderImpl.class);
        when(resendSmtp.getJavaMailProperties()).thenReturn(new java.util.Properties());
        when(resendSmtp.getPort()).thenReturn(587);
        StaticListableBeanFactory factory2 = new StaticListableBeanFactory();
        factory2.addBean("javaMailSender", resendSmtp);

        EmailService apiKeyRelay = new EmailService(
            factory2.getBeanProvider(org.springframework.mail.javamail.JavaMailSender.class),
            prodEnv,
            "smtp.resend.com",
            587,
            "resend",
            "re_test_key_123",
            "noreply@findmycrew.app",
            "https://findmycrew.app/reset-password",
            ""
        );
        assertEquals(
            EmailService.DeliveryOutcome.SENT,
            apiKeyRelay.sendPasswordResetEmail("member@findmycrew.test", "Maya", "CODE1234")
        );
    }

    private String registerAndGetJwt(String fullName, String email, String password) throws Exception {
        String rawPrefix = email.substring(0, email.indexOf('@')).replaceAll("[^a-zA-Z0-9._-]", "");
        String username = rawPrefix.substring(0, Math.min(20, rawPrefix.length()))
            + "_" + UUID.randomUUID().toString().substring(0, 6);
        MvcResult res = mockMvc.perform(
                post("/api/auth/register")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(Map.of(
                        "fullName", fullName,
                        "username", username,
                        "email", email,
                        "password", password
                    )))
            )
            .andExpect(status().isCreated())
            .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString()).get("accessToken").asText();
    }

    private void registerPushToken(
        String jwt,
        String pushToken,
        String platform,
        String provider,
        String deviceId,
        String deviceName
    ) throws Exception {
        mockMvc.perform(
                post("/api/push-tokens")
                    .header("Authorization", "Bearer " + jwt)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(Map.of(
                        "pushToken", pushToken,
                        "platform", platform,
                        "provider", provider,
                        "deviceId", deviceId,
                        "deviceName", deviceName
                    )))
            )
            .andExpect(status().isOk());
    }

    private void joinRoom(String jwt, String invitationCode) throws Exception {
        mockMvc.perform(
                post("/api/rooms/join-by-code")
                    .header("Authorization", "Bearer " + jwt)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(Map.of("invitationCode", invitationCode)))
            )
            .andExpect(status().isOk());
    }
}
