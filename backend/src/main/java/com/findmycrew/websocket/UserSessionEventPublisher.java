package com.findmycrew.websocket;

import com.findmycrew.dto.NotificationItemDto;
import java.time.Instant;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

/**
 * Broadcasts immediate single-device session replacement notifications over STOMP
 * and revokes active room access on all displaced WebSocket sessions for the user.
 */
@Component
public class UserSessionEventPublisher {

    public static final String SESSION_REPLACED_MESSAGE =
        "Your account was logged in on another device. You have been logged out.";

    private static final Logger log = LoggerFactory.getLogger(UserSessionEventPublisher.class);

    public record SessionReplacedEvent(
        String eventType,
        String userId,
        String activeSessionId,
        String previousSessionId,
        String message,
        Instant timestamp
    ) {
    }

    private final SimpMessagingTemplate messagingTemplate;
    private final WebSocketSessionRegistry sessionRegistry;

    public UserSessionEventPublisher(
        SimpMessagingTemplate messagingTemplate,
        WebSocketSessionRegistry sessionRegistry
    ) {
        this.messagingTemplate = messagingTemplate;
        this.sessionRegistry = sessionRegistry;
    }

    public void publishSessionReplaced(
        UUID userId,
        String activeSessionId,
        String previousSessionId
    ) {
        if (userId == null) {
            return;
        }
        SessionReplacedEvent payload = new SessionReplacedEvent(
            "SESSION_REPLACED",
            userId.toString(),
            activeSessionId,
            previousSessionId,
            SESSION_REPLACED_MESSAGE,
            Instant.now()
        );
        try {
            messagingTemplate.convertAndSend("/topic/users/" + userId + "/session", payload);
        } catch (Exception ex) {
            log.warn("Failed to deliver WS session-replaced notification userId={}: {}", userId, ex.getMessage());
        } finally {
            sessionRegistry.revokeStaleUserSessions(userId, activeSessionId);
        }
    }

    public void publishUserNotification(UUID recipientUserId, NotificationItemDto notification) {
        if (recipientUserId == null || notification == null) {
            return;
        }
        try {
            messagingTemplate.convertAndSend(
                "/topic/users/" + recipientUserId + "/notifications",
                notification
            );
        } catch (Exception ex) {
            log.debug("Failed to deliver WS notification userId={}: {}", recipientUserId, ex.getMessage());
        }
    }
}
