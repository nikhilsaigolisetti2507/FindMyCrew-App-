package com.findmycrew.websocket;

import java.time.Instant;
import java.util.Collections;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

/**
 * Tracks active WebSocket STOMP sessions, user connection state, and
 * per-session authorized room subscriptions so room removals and departures
 * revoke real-time location stream access immediately.
 */
@Component
public class WebSocketSessionRegistry {

    public record DisconnectResult(UUID userId, boolean wasLastSessionForUser) {
    }

    private final ConcurrentHashMap<String, UUID> sessionToUser = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<UUID, Set<String>> userToSessions = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, String> sessionToTokenSid = new ConcurrentHashMap<>();
    private final Set<String> evictedSessionIds = ConcurrentHashMap.newKeySet();
    private final ConcurrentHashMap<UUID, Instant> disconnectedAfterSession = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<UUID, Instant> backgroundHeartbeatAt = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Set<UUID>> sessionAuthorizedRooms = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, ConcurrentHashMap<String, UUID>> sessionSubscriptionRooms =
        new ConcurrentHashMap<>();

    public void registerSession(String sessionId, UUID userId) {
        if (sessionId == null || userId == null) {
            return;
        }
        sessionToUser.put(sessionId, userId);
        userToSessions.computeIfAbsent(userId, unused -> ConcurrentHashMap.newKeySet()).add(sessionId);
        disconnectedAfterSession.remove(userId);
    }

    public void registerSessionWithTokenSid(String sessionId, UUID userId, String tokenSessionId) {
        if (sessionId == null || userId == null) {
            return;
        }
        evictedSessionIds.remove(sessionId);
        if (tokenSessionId != null && !tokenSessionId.isBlank()) {
            sessionToTokenSid.put(sessionId, tokenSessionId);
        }
        registerSession(sessionId, userId);
    }

    public String getTokenSid(String sessionId) {
        return sessionId != null ? sessionToTokenSid.get(sessionId) : null;
    }

    public boolean isStompSessionEvicted(String sessionId) {
        return sessionId != null && evictedSessionIds.contains(sessionId);
    }

    public void evictStompSession(String sessionId) {
        if (sessionId == null) {
            return;
        }
        evictedSessionIds.add(sessionId);
        sessionAuthorizedRooms.remove(sessionId);
        sessionSubscriptionRooms.remove(sessionId);
    }

    public boolean isSessionOwnedByUser(String sessionId, UUID userId) {
        if (sessionId == null || userId == null) {
            return false;
        }
        return userId.equals(sessionToUser.get(sessionId));
    }

    public void revokeStaleUserSessions(UUID userId, String activeTokenSessionId) {
        if (userId == null) {
            return;
        }
        Set<String> sessions = userToSessions.getOrDefault(userId, Collections.emptySet());
        for (String stompSessionId : sessions) {
            String boundSid = sessionToTokenSid.get(stompSessionId);
            if (activeTokenSessionId == null || !activeTokenSessionId.equals(boundSid)) {
                evictStompSession(stompSessionId);
            }
        }
    }

    public DisconnectResult unregisterSession(String sessionId) {
        if (sessionId == null) {
            return new DisconnectResult(null, false);
        }
        sessionAuthorizedRooms.remove(sessionId);
        sessionSubscriptionRooms.remove(sessionId);
        sessionToTokenSid.remove(sessionId);
        evictedSessionIds.remove(sessionId);

        UUID userId = sessionToUser.remove(sessionId);
        if (userId == null) {
            return new DisconnectResult(null, false);
        }

        final boolean[] lastSession = {false};
        userToSessions.computeIfPresent(userId, (uid, sessions) -> {
            sessions.remove(sessionId);
            if (sessions.isEmpty()) {
                lastSession[0] = true;
                return null;
            }
            return sessions;
        });

        if (lastSession[0]) {
            disconnectedAfterSession.put(userId, Instant.now());
        }

        return new DisconnectResult(userId, lastSession[0]);
    }

    public boolean isUserConnected(UUID userId) {
        if (userId == null) {
            return false;
        }
        Set<String> sessions = userToSessions.get(userId);
        return sessions != null && !sessions.isEmpty();
    }

    public Instant getDisconnectedAt(UUID userId) {
        return userId != null ? disconnectedAfterSession.get(userId) : null;
    }

    public boolean wasDisconnectedAfterSession(UUID userId) {
        return getDisconnectedAt(userId) != null;
    }

    public void markUserActiveViaUpdate(UUID userId) {
        if (userId != null) {
            disconnectedAfterSession.remove(userId);
        }
    }

    public void recordBackgroundHeartbeat(UUID userId) {
        if (userId != null) {
            backgroundHeartbeatAt.put(userId, Instant.now());
            disconnectedAfterSession.remove(userId);
        }
    }

    public void clearBackgroundHeartbeat(UUID userId) {
        if (userId != null) {
            backgroundHeartbeatAt.remove(userId);
        }
    }

    public boolean hasRecentBackgroundHeartbeat(UUID userId, Instant now, long maxAgeSeconds) {
        if (userId == null || now == null) {
            return false;
        }
        Instant lastBeat = backgroundHeartbeatAt.get(userId);
        if (lastBeat == null) {
            return false;
        }
        long ageSec = Math.max(0L, java.time.Duration.between(lastBeat, now).getSeconds());
        return ageSec < Math.max(15L, maxAgeSeconds);
    }

    public void registerRoomSubscription(
        String sessionId,
        String subscriptionId,
        UUID roomId,
        UUID userId
    ) {
        if (sessionId == null || roomId == null) {
            return;
        }
        if (userId != null) {
            registerSession(sessionId, userId);
        }
        sessionAuthorizedRooms
            .computeIfAbsent(sessionId, unused -> ConcurrentHashMap.newKeySet())
            .add(roomId);

        if (subscriptionId != null && !subscriptionId.isBlank()) {
            sessionSubscriptionRooms
                .computeIfAbsent(sessionId, unused -> new ConcurrentHashMap<>())
                .put(subscriptionId, roomId);
        }
    }

    public void removeSubscription(String sessionId, String subscriptionId) {
        if (sessionId == null || subscriptionId == null) {
            return;
        }
        Map<String, UUID> subMap = sessionSubscriptionRooms.get(sessionId);
        if (subMap == null) {
            return;
        }
        UUID removedRoomId = subMap.remove(subscriptionId);
        if (removedRoomId != null && !subMap.containsValue(removedRoomId)) {
            Set<UUID> rooms = sessionAuthorizedRooms.get(sessionId);
            if (rooms != null) {
                rooms.remove(removedRoomId);
            }
        }
    }

    public void revokeUserFromRoom(UUID userId, UUID roomId) {
        if (userId == null || roomId == null) {
            return;
        }
        Set<String> sessions = userToSessions.getOrDefault(userId, Collections.emptySet());
        for (String sessionId : sessions) {
            Set<UUID> rooms = sessionAuthorizedRooms.get(sessionId);
            if (rooms != null) {
                rooms.remove(roomId);
            }
            Map<String, UUID> subMap = sessionSubscriptionRooms.get(sessionId);
            if (subMap != null) {
                subMap.entrySet().removeIf(entry -> roomId.equals(entry.getValue()));
            }
        }
    }

    public void revokeAllSubscribersFromRoom(UUID roomId) {
        if (roomId == null) {
            return;
        }
        sessionAuthorizedRooms.values().forEach(rooms -> rooms.remove(roomId));
        sessionSubscriptionRooms.values().forEach(
            subMap -> subMap.entrySet().removeIf(entry -> roomId.equals(entry.getValue()))
        );
    }

    public boolean isSessionAuthorizedForRoom(String sessionId, UUID roomId) {
        if (sessionId == null || roomId == null || evictedSessionIds.contains(sessionId)) {
            return false;
        }
        Set<UUID> rooms = sessionAuthorizedRooms.get(sessionId);
        return rooms != null && rooms.contains(roomId);
    }
}
