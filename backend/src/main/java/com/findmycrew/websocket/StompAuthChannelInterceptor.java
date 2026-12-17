package com.findmycrew.websocket;

import com.findmycrew.repository.UserRepository;
import com.findmycrew.security.CustomUserDetailsService;
import com.findmycrew.security.JwtService;
import com.findmycrew.security.TokenSessionService;
import com.findmycrew.security.UserPrincipal;
import com.findmycrew.service.RoomService;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.JwtException;
import java.security.Principal;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Component;

/**
 * Enforces JWT authentication during STOMP CONNECT and validates room membership
 * on every SUBSCRIBE and SEND frame so unauthorized clients cannot listen to or
 * inject private crew location messages.
 */
@Component
public class StompAuthChannelInterceptor implements ChannelInterceptor {

    private static final Logger log = LoggerFactory.getLogger(StompAuthChannelInterceptor.class);

    private static final Pattern ROOM_TOPIC_PATTERN = Pattern.compile(
        "^/topic/rooms/([0-9a-fA-F-]{36})/(locations|chat)$"
    );
    private static final Pattern USER_SESSION_TOPIC_PATTERN = Pattern.compile(
        "^/topic/users/([0-9a-fA-F-]{36})/(session|notifications)$"
    );
    private static final Pattern ROOM_APP_PATTERN = Pattern.compile(
        "^/app/rooms/([0-9a-fA-F-]{36})/(location/(update|start|stop)|chat/(send|read|delivered))$"
    );

    private final JwtService jwtService;
    private final CustomUserDetailsService userDetailsService;
    private final RoomService roomService;
    private final WebSocketSessionRegistry sessionRegistry;
    private final TokenSessionService tokenSessionService;
    private final UserRepository userRepository;

    public StompAuthChannelInterceptor(
        JwtService jwtService,
        CustomUserDetailsService userDetailsService,
        RoomService roomService,
        WebSocketSessionRegistry sessionRegistry,
        TokenSessionService tokenSessionService,
        UserRepository userRepository
    ) {
        this.jwtService = jwtService;
        this.userDetailsService = userDetailsService;
        this.roomService = roomService;
        this.sessionRegistry = sessionRegistry;
        this.tokenSessionService = tokenSessionService;
        this.userRepository = userRepository;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(
            message,
            StompHeaderAccessor.class
        );
        if (accessor == null || accessor.getCommand() == null) {
            return message;
        }

        StompCommand command = accessor.getCommand();
        if (StompCommand.CONNECT.equals(command)) {
            handleConnect(accessor);
        } else if (StompCommand.SUBSCRIBE.equals(command)) {
            handleSubscribe(accessor);
        } else if (StompCommand.SEND.equals(command)) {
            handleSend(accessor);
        } else if (StompCommand.UNSUBSCRIBE.equals(command)) {
            sessionRegistry.removeSubscription(
                accessor.getSessionId(),
                accessor.getSubscriptionId()
            );
        }

        return message;
    }

    private void handleConnect(StompHeaderAccessor accessor) {
        String token = extractBearerToken(accessor);
        if (token == null || token.isBlank()) {
            throw new AccessDeniedException("Authentication token is required for WebSocket access.");
        }

        try {
            Claims claims = jwtService.parseClaims(token);
            String jti = jwtService.extractJti(claims);
            if (jti != null && tokenSessionService.isAccessTokenRevoked(jti)) {
                throw new AccessDeniedException("TOKEN_REVOKED: Authentication token was revoked. Please sign in again.");
            }
            UUID userId = UUID.fromString(claims.getSubject());
            UserPrincipal principal = userDetailsService.loadUserById(userId);
            String activeSessionId = principal.getActiveSessionId();
            if (activeSessionId == null || activeSessionId.isBlank()) {
                throw new AccessDeniedException("TOKEN_REVOKED: Your session was signed out or revoked. Please sign in again.");
            }
            String tokenSessionId = jwtService.extractSessionId(claims);
            if (tokenSessionId == null || !activeSessionId.equals(tokenSessionId)) {
                throw new AccessDeniedException("SESSION_REPLACED: Your account was logged in on another device. You have been logged out.");
            }
            if (accessor.getSessionId() != null) {
                sessionRegistry.registerSessionWithTokenSid(accessor.getSessionId(), userId, tokenSessionId);
            }
            UsernamePasswordAuthenticationToken auth =
                new UsernamePasswordAuthenticationToken(
                    principal,
                    null,
                    principal.getAuthorities()
                );
            accessor.setUser(auth);
            log.debug("Authenticated STOMP CONNECT sessionId={} userId={}", accessor.getSessionId(), userId);
        } catch (ExpiredJwtException ex) {
            throw new AccessDeniedException("TOKEN_EXPIRED: WebSocket authentication token has expired.");
        } catch (AccessDeniedException ex) {
            throw ex;
        } catch (JwtException | IllegalArgumentException | UsernameNotFoundException ex) {
            throw new AccessDeniedException("INVALID_TOKEN: Invalid WebSocket authentication token.");
        }
    }

    private void handleSubscribe(StompHeaderAccessor accessor) {
        UserPrincipal principal = requirePrincipal(accessor.getUser());
        assertSessionStillActive(accessor.getSessionId(), principal);
        String destination = accessor.getDestination();
        if (destination == null || destination.isBlank()) {
            throw new AccessDeniedException("Subscription destination is required.");
        }

        if ("/user/queue/errors".equals(destination)) {
            return;
        }

        Matcher userSessionMatcher = USER_SESSION_TOPIC_PATTERN.matcher(destination);
        if (userSessionMatcher.matches()) {
            UUID targetUserId = parseRoomUuid(userSessionMatcher.group(1));
            if (!targetUserId.equals(principal.getId())) {
                throw new AccessDeniedException("Unauthorized subscription destination.");
            }
            return;
        }

        Matcher matcher = ROOM_TOPIC_PATTERN.matcher(destination);
        if (!matcher.matches()) {
            throw new AccessDeniedException("Unauthorized subscription destination.");
        }

        UUID roomId = parseRoomUuid(matcher.group(1));
        roomService.requireActiveRoom(roomId);
        roomService.requireActiveMembership(roomId, principal.getId());

        sessionRegistry.registerRoomSubscription(
            accessor.getSessionId(),
            accessor.getSubscriptionId(),
            roomId,
            principal.getId()
        );
    }

    private void handleSend(StompHeaderAccessor accessor) {
        UserPrincipal principal = requirePrincipal(accessor.getUser());
        assertSessionStillActive(accessor.getSessionId(), principal);
        String destination = accessor.getDestination();
        if (destination == null || !destination.startsWith("/app/")) {
            throw new AccessDeniedException(
                "Direct client publishing to broker topics is not allowed."
            );
        }

        Matcher roomAppMatcher = ROOM_APP_PATTERN.matcher(destination);
        if (roomAppMatcher.matches()) {
            UUID roomId = parseRoomUuid(roomAppMatcher.group(1));
            roomService.requireActiveRoom(roomId);
            roomService.requireActiveMembership(roomId, principal.getId());
            return;
        }

        throw new AccessDeniedException("Unsupported WebSocket application destination.");
    }

    private void assertSessionStillActive(String stompSessionId, UserPrincipal principal) {
        if (sessionRegistry.isStompSessionEvicted(stompSessionId)) {
            throw new AccessDeniedException(
                "SESSION_REPLACED: Your account was logged in on another device. You have been logged out."
            );
        }
        String activeSessionId = userRepository.findActiveSessionIdById(principal.getId()).orElse(null);
        if (activeSessionId == null || activeSessionId.isBlank()) {
            sessionRegistry.evictStompSession(stompSessionId);
            throw new AccessDeniedException(
                "TOKEN_REVOKED: Your session has been signed out or revoked. Please sign in again."
            );
        }
        String boundSid = sessionRegistry.getTokenSid(stompSessionId);
        if (boundSid != null && !activeSessionId.equals(boundSid)) {
            sessionRegistry.evictStompSession(stompSessionId);
            throw new AccessDeniedException(
                "SESSION_REPLACED: Your account was logged in on another device. You have been logged out."
            );
        }
    }

    private UserPrincipal requirePrincipal(Principal rawPrincipal) {
        if (rawPrincipal instanceof Authentication auth
            && auth.getPrincipal() instanceof UserPrincipal userPrincipal) {
            return userPrincipal;
        }
        throw new AccessDeniedException("WebSocket session is not authenticated.");
    }

    private UUID parseRoomUuid(String rawRoomId) {
        try {
            return UUID.fromString(rawRoomId);
        } catch (IllegalArgumentException ex) {
            throw new AccessDeniedException("Invalid room identifier in WebSocket destination.");
        }
    }

    private String extractBearerToken(StompHeaderAccessor accessor) {
        String header = accessor.getFirstNativeHeader("Authorization");
        if (header == null) {
            header = accessor.getFirstNativeHeader("authorization");
        }
        if (header != null) {
            String trimmed = header.trim();
            if (trimmed.regionMatches(true, 0, "Bearer ", 0, 7)) {
                return trimmed.substring(7).trim();
            }
            return trimmed;
        }

        String altToken = accessor.getFirstNativeHeader("token");
        return altToken != null ? altToken.trim() : null;
    }
}
