package com.findmycrew.websocket;

import com.findmycrew.repository.UserRepository;
import com.findmycrew.security.UserPrincipal;
import com.findmycrew.service.LocationService;
import com.findmycrew.service.RoomChatService;
import com.findmycrew.websocket.WebSocketSessionRegistry.DisconnectResult;
import java.security.Principal;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.messaging.SessionConnectedEvent;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

@Component
public class WebSocketEventListener {

    private static final Logger log = LoggerFactory.getLogger(WebSocketEventListener.class);

    private final WebSocketSessionRegistry sessionRegistry;
    private final LocationService locationService;
    private final RoomChatService roomChatService;
    private final UserRepository userRepository;

    public WebSocketEventListener(
        WebSocketSessionRegistry sessionRegistry,
        LocationService locationService,
        RoomChatService roomChatService,
        UserRepository userRepository
    ) {
        this.sessionRegistry = sessionRegistry;
        this.locationService = locationService;
        this.roomChatService = roomChatService;
        this.userRepository = userRepository;
    }

    @EventListener
    public void handleSessionConnected(SessionConnectedEvent event) {
        StompHeaderAccessor accessor = StompHeaderAccessor.wrap(event.getMessage());
        Principal rawUser = accessor.getUser();
        if (rawUser instanceof Authentication auth
            && auth.getPrincipal() instanceof UserPrincipal principal) {
            sessionRegistry.registerSession(accessor.getSessionId(), principal.getId());
            Instant now = Instant.now();
            try {
                userRepository.touchLastActiveAt(principal.getId(), now);
            } catch (Exception ex) {
                log.warn("Failed to touch lastActiveAt on connect userId={}: {}", principal.getId(), ex.getMessage());
            }
            try {
                locationService.handleUserWebSocketConnected(principal.getId());
            } catch (Exception ex) {
                log.warn("Failed to broadcast WS connected presence userId={}: {}", principal.getId(), ex.getMessage());
            }
            try {
                roomChatService.broadcastMemberPresence(principal.getId(), true, now);
            } catch (Exception ex) {
                log.warn("Failed to broadcast chat online presence userId={}: {}", principal.getId(), ex.getMessage());
            }
            try {
                roomChatService.markAllRoomsDeliveredForUser(principal.getId());
            } catch (Exception ex) {
                log.warn("Failed to update pending chat delivery receipts on WS connect userId={}: {}", principal.getId(), ex.getMessage());
            }
            log.debug("WebSocket session connected userId={}", principal.getId());
        }
    }

    @EventListener
    public void handleSessionDisconnect(SessionDisconnectEvent event) {
        String sessionId = event.getSessionId();
        DisconnectResult result = sessionRegistry.unregisterSession(sessionId);
        if (result.userId() != null && result.wasLastSessionForUser()) {
            log.debug("Last WebSocket session disconnected userId={}", result.userId());
            Instant now = Instant.now();
            try {
                userRepository.touchLastActiveAt(result.userId(), now);
            } catch (Exception ex) {
                log.warn("Failed to touch lastActiveAt on disconnect userId={}: {}", result.userId(), ex.getMessage());
            }
            try {
                locationService.handleUserWebSocketDisconnected(result.userId());
            } catch (Exception ex) {
                log.warn("Failed to broadcast WS offline presence userId={}: {}", result.userId(), ex.getMessage());
            }
            try {
                roomChatService.broadcastMemberPresence(result.userId(), false, now);
            } catch (Exception ex) {
                log.warn("Failed to broadcast chat offline presence userId={}: {}", result.userId(), ex.getMessage());
            }
        }
    }
}
