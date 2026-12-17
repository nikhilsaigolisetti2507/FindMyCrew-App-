package com.findmycrew;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.findmycrew.dto.ForgotPasswordRequest;
import com.findmycrew.dto.LoginRequest;
import com.findmycrew.dto.RegisterRequest;
import com.findmycrew.dto.ResetPasswordRequest;
import com.findmycrew.model.PasswordResetToken;
import com.findmycrew.model.User;
import com.findmycrew.repository.PasswordResetTokenRepository;
import com.findmycrew.repository.UserRepository;
import com.findmycrew.security.RateLimitingFilter;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.Locale;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mail.MailSendException;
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
        "app.auth.reset-token-expiry-minutes=30",
        "app.auth.expose-dev-reset-token=true"
    }
)
class ForgotPasswordMailIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private PasswordResetTokenRepository resetTokenRepository;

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

    private String sha256(String value) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        return HexFormat.of().formatHex(digest.digest(value.getBytes(StandardCharsets.UTF_8)));
    }

    @Test
    void completeForgotPasswordOtpValidationHistoryAndAuthorizationFlow() throws Exception {
        String email = "mail-reset-" + System.nanoTime() + "@findmycrew.test";
        String initialPass = "InitialPass123";

        mockMvc.perform(
                post("/api/auth/register")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        objectMapper.writeValueAsString(
                            new RegisterRequest(
                                "Mail Tester",
                                "mailtester_" + System.nanoTime(),
                                email,
                                initialPass,
                                "#789579",
                                null,
                                true
                            )
                        )
                    )
            )
            .andExpect(status().isCreated());

        // Register a second bystander user to prove reset tokens only belong to and affect their target user
        String bystanderEmail = "bystander-" + System.nanoTime() + "@findmycrew.test";
        String bystanderPass = "BystanderPass123";
        mockMvc.perform(
                post("/api/auth/register")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(
                        objectMapper.writeValueAsString(
                            new RegisterRequest(
                                "Bystander User",
                                "bystander_" + System.nanoTime(),
                                bystanderEmail,
                                bystanderPass,
                                "#4F8460",
                                null,
                                true
                            )
                        )
                    )
            )
            .andExpect(status().isCreated());

        // 1. Unregistered email returns generic 200 OK non-enumerating response,
        //    creates NO temporary user, creates NO reset token, and NEVER sends email
        long userCountBeforeUnknown = userRepository.count();
        long countBeforeUnknown = resetTokenRepository.count();
        mockMvc.perform(
                post("/api/auth/forgot-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"email\":\"nobody-exists@findmycrew.test\"}")
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.message").value("If an account exists for that email address, we have sent a password reset code."))
            .andExpect(jsonPath("$.devResetToken").doesNotExist());

        mockMvc.perform(
                post("/api/auth/forgot-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"email\":\"  UNREGISTERED-CAPS@FindMyCrew.Test  \"}")
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.message").value("If an account exists for that email address, we have sent a password reset code."))
            .andExpect(jsonPath("$.devResetToken").doesNotExist());

        assertEquals(userCountBeforeUnknown, userRepository.count(), "No temporary user may be created");
        assertEquals(countBeforeUnknown, resetTokenRepository.count(), "No reset token may be created for unknown email");
        verify(javaMailSender, never()).send(any(SimpleMailMessage.class));

        // 2. Registered email with uppercase + surrounding spaces matches case-insensitively,
        //    binds reset token strictly to registered user, and sends OTP email via SimpleMailMessage
        doNothing().when(javaMailSender).send(any(SimpleMailMessage.class));

        String noisyEmail = "  " + email.toUpperCase(Locale.ROOT) + "  ";
        MvcResult okResult = mockMvc.perform(
                post("/api/auth/forgot-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"email\":\"" + noisyEmail + "\"}")
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.message").value("If an account exists for that email address, we have sent a password reset code."))
            .andReturn();

        String token1 = objectMapper
            .readTree(okResult.getResponse().getContentAsString())
            .get("devResetToken")
            .asText();
        assertEquals(8, token1.length(), "Reset token must be an 8-character code");
        assertTrue(token1.matches("[A-Z0-9]{8}"), "Reset token should contain uppercase alphanumeric characters");

        User targetUser = userRepository.findByEmailIgnoreCase(email).orElseThrow();
        PasswordResetToken savedToken = resetTokenRepository.findByTokenHash(sha256(token1)).orElseThrow();
        assertEquals(targetUser.getId(), savedToken.getUser().getId(), "Token must belong strictly to target user");

        ArgumentCaptor<SimpleMailMessage> mailCaptor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(javaMailSender).send(mailCaptor.capture());
        assertEquals(email, mailCaptor.getValue().getTo()[0]);
        String emailBody = mailCaptor.getValue().getText();
        assertTrue(emailBody.contains("Your 8-character password reset code is:\n" + token1));
        assertTrue(emailBody.contains("reset-password?token=" + token1));
        assertTrue(emailBody.contains("within 30 minutes"));
        assertTrue(emailBody.contains("FindMyCrew Security"));
        assertFalse(emailBody.contains(sha256(token1)), "Email must never leak the stored token hash");

        // Issue a second code before resetting; completing one must invalidate all active codes for that user
        MvcResult secondResult = mockMvc.perform(
                post("/api/auth/forgot-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new ForgotPasswordRequest(email)))
            )
            .andExpect(status().isOk())
            .andReturn();
        String token2 = objectMapper
            .readTree(secondResult.getResponse().getContentAsString())
            .get("devResetToken")
            .asText();

        // Validate endpoint accepts valid code (case-insensitive) and rejects random invalid code
        mockMvc.perform(get("/api/auth/reset-password/validate").param("token", token1.toLowerCase()))
            .andExpect(status().isOk());
        mockMvc.perform(get("/api/auth/reset-password/validate").param("token", "bogus-invalid-token"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("RESET_TOKEN_INVALID"));

        // 3. Reject current password reuse on reset
        mockMvc.perform(
                post("/api/auth/reset-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new ResetPasswordRequest(token1, initialPass)))
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("PASSWORD_REUSED"));

        // 4. Complete password reset with a valid new password -> token1 & token2 both marked used
        String pass2 = "UpdatedPass2026!";
        mockMvc.perform(
                post("/api/auth/reset-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new ResetPasswordRequest(token1, pass2)))
            )
            .andExpect(status().isOk());

        mockMvc.perform(get("/api/auth/reset-password/validate").param("token", token1))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("RESET_TOKEN_USED"));
        mockMvc.perform(get("/api/auth/reset-password/validate").param("token", token2))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("RESET_TOKEN_USED"));

        // 5. Old password no longer works; new password succeeds
        mockMvc.perform(
                post("/api/auth/login")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new LoginRequest(email, initialPass)))
            )
            .andExpect(status().isUnauthorized());

        mockMvc.perform(
                post("/api/auth/login")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new LoginRequest(email, pass2)))
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.accessToken").isNotEmpty());

        // Bystander account password remains completely unaffected
        mockMvc.perform(
                post("/api/auth/login")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new LoginRequest(bystanderEmail, bystanderPass)))
            )
            .andExpect(status().isOk());

        // 6. Password history retains last 5 previous passwords (+ current password)
        rateLimitingFilter.resetBuckets();
        String[] sequence = {
            "RotationPass3!",
            "RotationPass4!",
            "RotationPass5!",
            "RotationPass6!",
            "RotationPass7!"
        };
        for (String nextPass : sequence) {
            MvcResult nextReq = mockMvc.perform(
                    post("/api/auth/forgot-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new ForgotPasswordRequest(email)))
                )
                .andExpect(status().isOk())
                .andReturn();
            String tok = objectMapper
                .readTree(nextReq.getResponse().getContentAsString())
                .get("devResetToken")
                .asText();

            mockMvc.perform(
                    post("/api/auth/reset-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new ResetPasswordRequest(tok, nextPass)))
                )
                .andExpect(status().isOk());
        }

        // Now current = RotationPass7!, history = [RotationPass6!, RotationPass5!, RotationPass4!, RotationPass3!, pass2]
        // initialPass (6th oldest) was pruned while pass2..RotationPass6! and current RotationPass7! remain rejected!
        rateLimitingFilter.resetBuckets();
        MvcResult checkHistReq = mockMvc.perform(
                post("/api/auth/forgot-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new ForgotPasswordRequest(email)))
            )
            .andExpect(status().isOk())
            .andReturn();
        String histTok = objectMapper
            .readTree(checkHistReq.getResponse().getContentAsString())
            .get("devResetToken")
            .asText();

        mockMvc.perform(
                post("/api/auth/reset-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new ResetPasswordRequest(histTok, pass2)))
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("PASSWORD_REUSED"));

        mockMvc.perform(
                post("/api/auth/reset-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new ResetPasswordRequest(histTok, initialPass)))
            )
            .andExpect(status().isOk());

        // 7. Expired token is rejected cleanly with RESET_TOKEN_EXPIRED
        rateLimitingFilter.resetBuckets();
        MvcResult expReq = mockMvc.perform(
                post("/api/auth/forgot-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new ForgotPasswordRequest(email)))
            )
            .andExpect(status().isOk())
            .andReturn();
        String expTok = objectMapper
            .readTree(expReq.getResponse().getContentAsString())
            .get("devResetToken")
            .asText();

        PasswordResetToken expEntity = resetTokenRepository.findByTokenHash(sha256(expTok)).orElseThrow();
        expEntity.setExpiresAt(Instant.now().minus(5, ChronoUnit.MINUTES));
        resetTokenRepository.saveAndFlush(expEntity);

        mockMvc.perform(get("/api/auth/reset-password/validate").param("token", expTok))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("RESET_TOKEN_EXPIRED"));

        mockMvc.perform(
                post("/api/auth/reset-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new ResetPasswordRequest(expTok, "BrandNewPass99!")))
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("RESET_TOKEN_EXPIRED"));

        // 8. When SMTP fails, endpoint returns 503 EMAIL_DELIVERY_FAILED and rolls back newly issued token
        long countBeforeFailure = resetTokenRepository.count();
        doThrow(new MailSendException("Simulated Gmail auth failure"))
            .when(javaMailSender)
            .send(any(SimpleMailMessage.class));

        mockMvc.perform(
                post("/api/auth/forgot-password")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(objectMapper.writeValueAsString(new ForgotPasswordRequest(email)))
            )
            .andExpect(status().isServiceUnavailable())
            .andExpect(jsonPath("$.code").value("EMAIL_DELIVERY_FAILED"));

        assertEquals(countBeforeFailure, resetTokenRepository.count());
    }
}
