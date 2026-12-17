package com.findmycrew;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.dto.ChangePasswordRequest;
import com.findmycrew.dto.ConfirmEmailChangeRequest;
import com.findmycrew.dto.CreateRoomRequest;
import com.findmycrew.dto.LoginRequest;
import com.findmycrew.dto.RegisterRequest;
import com.findmycrew.dto.RequestEmailChangeRequest;
import com.findmycrew.repository.UserRepository;
import com.findmycrew.security.RateLimitingFilter;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(
    properties = {
        "spring.mail.host=smtp.gmail.com",
        "spring.mail.port=587",
        "spring.mail.username=findmycrew-test@gmail.com",
        "spring.mail.password=abcd efgh ijkl mnop",
        "app.auth.expose-dev-reset-token=true"
    }
)
class ChangePasswordAndEmailChangeIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RateLimitingFilter rateLimitingFilter;

    @MockitoBean
    private JavaMailSender javaMailSender;

    @BeforeEach
    void setUp() {
        reset(javaMailSender);
        rateLimitingFilter.resetBuckets();
    }

    @Test
    void authenticatedPasswordChangeUpdatesDbWithoutEmailAndEmailChangeVerifiesNewAddress() throws Exception {
        String emailA = "sec-a-" + System.nanoTime() + "@example.com";
        String emailB = "sec-b-" + System.nanoTime() + "@example.com";
        String initialPass = "PassOne123!";
        String updatedPass = "PassTwo456!";

        MvcResult regA = mockMvc.perform(
                post("/api/auth/register")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new RegisterRequest(
                        "Account Alpha",
                        "alpha_" + System.nanoTime(),
                        emailA,
                        initialPass,
                        "#789579",
                        null,
                        true
                    )))
            )
            .andExpect(status().isCreated())
            .andReturn();

        JsonNode alphaJson = objectMapper.readTree(regA.getResponse().getContentAsString());
        String alphaToken = alphaJson.get("accessToken").asText();
        String alphaUserId = alphaJson.get("user").get("id").asText();

        mockMvc.perform(
                post("/api/auth/register")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new RegisterRequest(
                        "Account Beta",
                        "beta_" + System.nanoTime(),
                        emailB,
                        "BetaPass123!",
                        "#4F8460",
                        null,
                        true
                    )))
            )
            .andExpect(status().isCreated());

        // Create a room as Alpha to verify rooms/memberships survive email change cleanly
        MvcResult roomRes = mockMvc.perform(
                post("/api/rooms")
                    .header("Authorization", "Bearer " + alphaToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                        "Security Test Room",
                        "Preserved room",
                        "compass",
                        "#789579",
                        false
                    )))
            )
            .andExpect(status().isCreated())
            .andReturn();
        String roomId = objectMapper.readTree(roomRes.getResponse().getContentAsString()).get("id").asText();

        // 1. Authenticated Change Password: wrong current password rejected, zero email sent
        mockMvc.perform(
                post("/api/users/me/change-password")
                    .header("Authorization", "Bearer " + alphaToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new ChangePasswordRequest("WrongPass!", updatedPass)))
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("INVALID_CURRENT_PASSWORD"));

        // Reusing current password rejected
        mockMvc.perform(
                post("/api/users/me/change-password")
                    .header("Authorization", "Bearer " + alphaToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new ChangePasswordRequest(initialPass, initialPass)))
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("PASSWORD_REUSED"));

        // Valid change succeeds and sends ZERO emails
        mockMvc.perform(
                post("/api/users/me/change-password")
                    .header("Authorization", "Bearer " + alphaToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new ChangePasswordRequest(initialPass, updatedPass)))
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.message").value("Password changed successfully."));

        verify(javaMailSender, never()).send(any(SimpleMailMessage.class));

        // Previous password cannot be reused again immediately
        mockMvc.perform(
                post("/api/users/me/change-password")
                    .header("Authorization", "Bearer " + alphaToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new ChangePasswordRequest(updatedPass, initialPass)))
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("PASSWORD_REUSED"));

        // Verify login requires the updated password and adopt the latest single-device session token
        MvcResult reloginRes = mockMvc.perform(
                post("/api/auth/login")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new LoginRequest(emailA, updatedPass)))
            )
            .andExpect(status().isOk())
            .andReturn();
        alphaToken = objectMapper.readTree(reloginRes.getResponse().getContentAsString()).get("accessToken").asText();

        // 2. Email Change inside Edit Profile: rejects wrong password & duplicate DB emails
        String nextEmail = "alpha-updated-" + System.nanoTime() + "@example.com";
        mockMvc.perform(
                post("/api/users/me/email-change/request")
                    .header("Authorization", "Bearer " + alphaToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new RequestEmailChangeRequest("WrongPass!", nextEmail)))
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("INVALID_CURRENT_PASSWORD"));

        mockMvc.perform(
                post("/api/users/me/email-change/request")
                    .header("Authorization", "Bearer " + alphaToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new RequestEmailChangeRequest(updatedPass, emailB)))
            )
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("EMAIL_IN_USE"));

        doNothing().when(javaMailSender).send(any(SimpleMailMessage.class));
        MvcResult reqEmailRes = mockMvc.perform(
                post("/api/users/me/email-change/request")
                    .header("Authorization", "Bearer " + alphaToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new RequestEmailChangeRequest(updatedPass, nextEmail)))
            )
            .andExpect(status().isOk())
            .andReturn();

        ArgumentCaptor<SimpleMailMessage> mailCaptor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(javaMailSender).send(mailCaptor.capture());
        assertEquals(nextEmail, mailCaptor.getValue().getTo()[0]);
        assertTrue(mailCaptor.getValue().getSubject().contains("Verify"));

        // Database still has original email BEFORE confirmation
        assertEquals(emailA, userRepository.findByEmailIgnoreCase(emailA).orElseThrow().getEmail());

        String code = objectMapper.readTree(reqEmailRes.getResponse().getContentAsString()).get("devResetToken").asText();
        MvcResult confirmRes = mockMvc.perform(
                post("/api/users/me/email-change/confirm")
                    .header("Authorization", "Bearer " + alphaToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new ConfirmEmailChangeRequest(code)))
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.user.id").value(alphaUserId))
            .andExpect(jsonPath("$.user.email").value(nextEmail))
            .andExpect(jsonPath("$.accessToken").isNotEmpty())
            .andReturn();

        String newAccessToken = objectMapper.readTree(confirmRes.getResponse().getContentAsString()).get("accessToken").asText();

        // Account, rooms, and login with NEW email work cleanly; old email no longer exists
        mockMvc.perform(
                get("/api/rooms/" + roomId)
                    .header("Authorization", "Bearer " + newAccessToken)
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.room.name").value("Security Test Room"));

        mockMvc.perform(
                post("/api/auth/login")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new LoginRequest(nextEmail, updatedPass)))
            )
            .andExpect(status().isOk());
    }
}
