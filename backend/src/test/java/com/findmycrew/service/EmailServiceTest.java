package com.findmycrew.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.findmycrew.exception.EmailDeliveryException;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mock.env.MockEnvironment;

class EmailServiceTest {

    @Test
    void normalizesGmailAppPasswordSpacesWithoutTouchingOtherHosts() {
        assertEquals("abcdefghijklmnop", EmailService.normalizeAppPassword("smtp.gmail.com", " abcd efgh ijkl mnop "));
        assertEquals("secret with space", EmailService.normalizeAppPassword("smtp.custom-relay.org", "secret with space"));
        assertEquals("", EmailService.normalizeAppPassword("smtp.gmail.com", "   "));
    }

    @Test
    void skipsCleanlyInDevWhenCredentialsAreMissingAndFailsInProd() {
        ObjectProvider<org.springframework.mail.javamail.JavaMailSender> emptyProvider =
            new StaticListableBeanFactory().getBeanProvider(org.springframework.mail.javamail.JavaMailSender.class);

        MockEnvironment devEnv = new MockEnvironment().withProperty("spring.profiles.active", "dev");
        devEnv.setActiveProfiles("dev");
        EmailService devService = new EmailService(emptyProvider, devEnv, "smtp.gmail.com", "", "", "");
        assertFalse(devService.isConfigured());
        assertEquals(
            EmailService.DeliveryOutcome.SKIPPED_UNCONFIGURED,
            devService.sendPasswordResetEmail("user@findmycrew.test", "Maya", "ABCD1234")
        );

        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");
        EmailService prodService = new EmailService(emptyProvider, prodEnv, "smtp.gmail.com", "", "", "");
        assertThrows(
            EmailDeliveryException.class,
            () -> prodService.sendPasswordResetEmail("user@findmycrew.test", "Maya", "ABCD1234")
        );
    }

    @Test
    void sendsFormattedResetCodeEmailViaJavaMailSenderAndWrapsErrors() {
        JavaMailSenderImpl sender = mock(JavaMailSenderImpl.class);
        StaticListableBeanFactory factory = new StaticListableBeanFactory();
        factory.addBean("javaMailSender", sender);
        ObjectProvider<org.springframework.mail.javamail.JavaMailSender> provider =
            factory.getBeanProvider(org.springframework.mail.javamail.JavaMailSender.class);

        MockEnvironment devEnv = new MockEnvironment();
        devEnv.setActiveProfiles("dev");

        EmailService service = new EmailService(
            provider,
            devEnv,
            "smtp.gmail.com",
            "crew-mailer@gmail.com",
            "abcd efgh ijkl mnop",
            ""
        );

        assertTrue(service.isConfigured());
        verify(sender).setUsername("crew-mailer@gmail.com");
        verify(sender).setPassword("abcdefghijklmnop");

        EmailService.DeliveryOutcome outcome =
            service.sendPasswordResetEmail("Member@Example.com", "Alex Mercer", "RST89XYZ");
        assertEquals(EmailService.DeliveryOutcome.SENT, outcome);

        ArgumentCaptor<SimpleMailMessage> captor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(sender).send(captor.capture());
        SimpleMailMessage sent = captor.getValue();
        assertEquals("crew-mailer@gmail.com", sent.getFrom());
        assertEquals("member@example.com", sent.getTo()[0]);
        assertTrue(sent.getSubject().contains("Password Reset"));
        assertTrue(sent.getText().contains("RST89XYZ"));
        assertTrue(sent.getText().contains("Alex Mercer"));

        doThrow(new MailSendException("SMTP timeout")).when(sender).send(any(SimpleMailMessage.class));
        assertThrows(
            EmailDeliveryException.class,
            () -> service.sendPasswordResetEmail("member@example.com", "Alex Mercer", "RST99XYZ")
        );

        // Blank credentials should never call JavaMailSender.send
        JavaMailSenderImpl unconfiguredSender = mock(JavaMailSenderImpl.class);
        StaticListableBeanFactory factory2 = new StaticListableBeanFactory();
        factory2.addBean("javaMailSender", unconfiguredSender);
        EmailService unconfigured = new EmailService(
            factory2.getBeanProvider(org.springframework.mail.javamail.JavaMailSender.class),
            devEnv,
            "smtp.gmail.com",
            "",
            "",
            ""
        );
        unconfigured.sendPasswordResetEmail("member@example.com", "Alex", "CODE1234");
        verify(unconfiguredSender, never()).send(any(SimpleMailMessage.class));

        // Explicit 30-minute expiry formats clean 8-character OTP plain-text email
        JavaMailSenderImpl otpSender = mock(JavaMailSenderImpl.class);
        StaticListableBeanFactory factory3 = new StaticListableBeanFactory();
        factory3.addBean("javaMailSender", otpSender);
        EmailService otpService = new EmailService(
            factory3.getBeanProvider(org.springframework.mail.javamail.JavaMailSender.class),
            devEnv,
            "smtp.gmail.com",
            "crew-mailer@gmail.com",
            "abcd efgh ijkl mnop",
            ""
        );
        EmailService.DeliveryOutcome otpOutcome = otpService.sendPasswordResetEmail(
            "member@example.com",
            "Alex",
            "ZCLHKDS6",
            30
        );
        assertEquals(EmailService.DeliveryOutcome.SENT, otpOutcome);

        ArgumentCaptor<SimpleMailMessage> otpCaptor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(otpSender).send(otpCaptor.capture());
        String otpBody = otpCaptor.getValue().getText();
        assertTrue(otpBody.contains("Hi Alex,"));
        assertTrue(otpBody.contains("Your 8-character password reset code is:\nZCLHKDS6"));
        assertTrue(otpBody.contains("http://localhost:8081/reset-password?token=ZCLHKDS6"));
        assertTrue(otpBody.contains("within 30 minutes"));
        assertTrue(otpBody.contains("FindMyCrew Security"));

        // Sender on Gmail SMTP must match authenticated MAIL_USERNAME even if MAIL_FROM differs
        JavaMailSenderImpl mismatchedFromSender = mock(JavaMailSenderImpl.class);
        StaticListableBeanFactory factory4 = new StaticListableBeanFactory();
        factory4.addBean("javaMailSender", mismatchedFromSender);
        EmailService gmailFromEnforced = new EmailService(
            factory4.getBeanProvider(org.springframework.mail.javamail.JavaMailSender.class),
            devEnv,
            "smtp.gmail.com",
            "crew-mailer@gmail.com",
            "\"abcd efgh ijkl mnop\"",
            "different-sender@other.com",
            "https://findmycrew.app/reset-password"
        );
        verify(mismatchedFromSender).setPassword("abcdefghijklmnop");
        gmailFromEnforced.sendPasswordResetEmail("member@example.com", "Alex", "LNK12345", 30);
        ArgumentCaptor<SimpleMailMessage> enforcedCaptor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mismatchedFromSender).send(enforcedCaptor.capture());
        assertEquals("crew-mailer@gmail.com", enforcedCaptor.getValue().getFrom());
        assertTrue(enforcedCaptor.getValue().getText().contains("https://findmycrew.app/reset-password?token=LNK12345"));

        // Email-change verification formats clean 8-character OTP to the NEW address
        otpService.sendEmailChangeVerificationEmail("new-address@example.com", "Alex", "EML98XYZ", 30);
        ArgumentCaptor<SimpleMailMessage> emailChangeCaptor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(otpSender, org.mockito.Mockito.times(2)).send(emailChangeCaptor.capture());
        SimpleMailMessage emailChangeMsg = emailChangeCaptor.getValue();
        assertEquals("new-address@example.com", emailChangeMsg.getTo()[0]);
        assertTrue(emailChangeMsg.getSubject().contains("Verify Your New Email"));
        assertTrue(emailChangeMsg.getText().contains("EML98XYZ"));
    }
}
