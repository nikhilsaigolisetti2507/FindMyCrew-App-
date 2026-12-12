package com.findmycrew.websocket;

import com.findmycrew.security.UserPrincipal;
import com.findmycrew.service.LocationService;
import com.findmycrew.websocket.WebSocketSessionRegistry.DisconnectResult;
import java.security.Principal;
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

    public WebSocketEventListener(
        WebSocketSessionRegistry sessionRegistry,
        LocationService locationService
    ) {
        this.sessionRegistry = sessionRegistry;
        this.locationService = locationService;
    }

    @EventListener
    public void handleSessionConnected(SessionConnectedEvent event) {
        StompHeaderAccessor accessor = StompHeaderAccessor.wrap(event.getMessage());
        Principal rawUser = accessor.getUser();
        if (rawUser instanceof Authentication auth
            && auth.getPrincipal() instanceof UserPrincipal principal) {
            sessionRegistry.registerSession(accessor.getSessionId(), principal.getId());
            locationService.handleUserWebSocketConnected(principal.getId());
            log.debug("WebSocket session connected userId={}", principal.getId());
        }
    }

    @EventListener
    public void handleSessionDisconnect(SessionDisconnectEvent event) {
        String sessionId = event.getSessionId();
        DisconnectResult result = sessionRegistry.unregisterSession(sessionId);
        if (result.userId() != null && result.wasLastSessionForUser()) {
            log.debug("Last WebSocket session disconnected userId={}", result.userId());
            locationService.handleUserWebSocketDisconnected(result.userId());
        }
    }
}
