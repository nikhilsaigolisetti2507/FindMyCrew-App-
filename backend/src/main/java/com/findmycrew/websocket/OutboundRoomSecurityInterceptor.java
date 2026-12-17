package com.findmycrew.websocket;

import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.stereotype.Component;

/**
 * Guards broker outbound dispatch on /topic/rooms/{roomId}/locations so that
 * once a member leaves or is removed from a room, no further location frames
 * can be delivered to any of their active WebSocket sessions.
 */
@Component
public class OutboundRoomSecurityInterceptor implements ChannelInterceptor {

    private static final Pattern ROOM_TOPIC_PATTERN = Pattern.compile(
        "^/topic/rooms/([0-9a-fA-F-]{36})/(locations|chat)$"
    );
    private static final Pattern USER_SESSION_TOPIC_PATTERN = Pattern.compile(
        "^/topic/users/([0-9a-fA-F-]{36})/(session|notifications)$"
    );

    private final WebSocketSessionRegistry sessionRegistry;

    public OutboundRoomSecurityInterceptor(WebSocketSessionRegistry sessionRegistry) {
        this.sessionRegistry = sessionRegistry;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        SimpMessageHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(
            message,
            SimpMessageHeaderAccessor.class
        );
        if (accessor == null) {
            accessor = SimpMessageHeaderAccessor.wrap(message);
        }
        if (accessor.getMessageType() != SimpMessageType.MESSAGE) {
            return message;
        }

        String destination = accessor.getDestination();
        if (destination == null) {
            return message;
        }

        Matcher userMatcher = USER_SESSION_TOPIC_PATTERN.matcher(destination);
        if (userMatcher.matches()) {
            try {
                UUID targetUserId = UUID.fromString(userMatcher.group(1));
                if (!sessionRegistry.isSessionOwnedByUser(accessor.getSessionId(), targetUserId)) {
                    return null;
                }
            } catch (IllegalArgumentException ex) {
                return null;
            }
            return message;
        }

        Matcher matcher = ROOM_TOPIC_PATTERN.matcher(destination);
        if (!matcher.matches()) {
            return message;
        }

        try {
            UUID roomId = UUID.fromString(matcher.group(1));
            String sessionId = accessor.getSessionId();
            if (!sessionRegistry.isSessionAuthorizedForRoom(sessionId, roomId)) {
                return null;
            }
        } catch (IllegalArgumentException ex) {
            return null;
        }

        return message;
    }
}
