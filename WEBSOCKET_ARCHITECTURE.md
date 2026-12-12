# FindMyCrew – WebSocket & Real-Time Security Architecture (Phase 5)

## 1. Overview

FindMyCrew uses **STOMP over WebSocket** backed by Spring Boot WebSocket (`spring-boot-starter-websocket`) on the backend and `@stomp/stompjs` (`7.5.0`) on the React Native / Expo frontend.

- **WebSocket Endpoint:** `/ws`
- **Simple Broker Destinations:** `/topic` (room broadcasts), `/queue` (user error notifications)
- **Application Destination Prefix:** `/app`
- **User Error Queue:** `/user/queue/errors`
- **Room Location Stream Topic:** `/topic/rooms/{roomId}/locations`
- **Heartbeats:** 10,000 ms incoming / 10,000 ms outgoing (`ThreadPoolTaskScheduler` `fmc-ws-heartbeat-`)

Because browsers cannot attach custom HTTP `Authorization` headers onto standard `new WebSocket(url)` upgrade requests, HTTP `/ws` handshake is permitted in `SecurityConfig` while **strict JWT authentication and room authorization are enforced inside STOMP channel interceptors**.

## 2. Backend Security & Enforcement Layers

1. **`StompAuthChannelInterceptor`** (`backend/src/main/java/com/findmycrew/websocket/StompAuthChannelInterceptor.java`)
   - **`CONNECT`:** Extracts `Authorization: Bearer <jwt>` (or `token`) from STOMP native headers, validates signature and expiration via `JwtService.parseClaims()`, resolves `UserPrincipal` via `CustomUserDetailsService.loadUserById()`, and binds the authenticated `Authentication` to the STOMP session. Unauthenticated or invalid JWT connections are rejected immediately.
   - **`SUBSCRIBE`:** Allows `/user/queue/errors` and strictly validates `/topic/rooms/{roomId}/locations` by calling `roomService.requireActiveRoom(roomId)` and `roomService.requireActiveMembership(roomId, principal.getId())`. Non-members receive `AccessDeniedException` and a STOMP `ERROR` frame. Records `(sessionId, subscriptionId, roomId)` in `WebSocketSessionRegistry`.
   - **`SEND`:** Rejects ANY direct client publish to `/topic/**` or `/queue/**`. Only `/app/rooms/{roomId}/location/(update|start|stop)` destinations are permitted, and each checks active room membership before routing to `LocationWebSocketController`.

2. **`OutboundRoomSecurityInterceptor`** (`backend/src/main/java/com/findmycrew/websocket/OutboundRoomSecurityInterceptor.java`)
   - Intercepts every broker `SimpMessageType.MESSAGE` frame targeting `/topic/rooms/{roomId}/locations` using `SimpMessageHeaderAccessor`.
   - Verifies `WebSocketSessionRegistry.isSessionAuthorizedForRoom(sessionId, roomId)`.
   - When a member leaves (`DELETE /api/rooms/{roomId}/leave`), is removed (`DELETE /api/rooms/{roomId}/members/{userId}`), or a room is deleted (`DELETE /api/rooms/{roomId}`), their session access to that `roomId` is revoked immediately so no further coordinate frames can reach their socket even before `UNSUBSCRIBE`.

3. **`WebSocketEventListener`** (`backend/src/main/java/com/findmycrew/websocket/WebSocketEventListener.java`)
   - Registers connected sessions on `SessionConnectedEvent`.
   - Unregisters sessions on `SessionDisconnectEvent`. When a user's final WebSocket session closes while `sharingEnabled == true`, marks them offline in `WebSocketSessionRegistry` and broadcasts `MEMBER_OFFLINE` across their active rooms.

## 3. Broadcast Events (`/topic/rooms/{roomId}/locations`)

Payload DTO (`LocationBroadcastEventDto`):
```json
{
  "eventType": "LOCATION_UPDATED | SHARING_STARTED | SHARING_STOPPED | MEMBER_OFFLINE | MEMBER_LEFT_ROOM | MEMBER_REMOVED | ROOM_DELETED",
  "roomId": "<uuid>",
  "userId": "<uuid or null>",
  "memberLocation": {
    "userId": "<uuid>",
    "fullName": "User Name",
    "username": "handle",
    "avatarColor": "#789579",
    "avatarInitials": "UN",
    "profileImageUrl": null,
    "markerColor": "#789579",
    "sharingEnabled": true,
    "status": "LIVE | STALE | OFFLINE | SHARING_DISABLED | LOCATION_UNAVAILABLE",
    "online": true,
    "latitude": 37.7749,
    "longitude": -122.4194,
    "accuracy": 7.2,
    "quality": "HIGH | MODERATE | LOW | UNAVAILABLE",
    "altitude": 14.0,
    "speed": 1.8,
    "heading": 125.0,
    "deviceTimestamp": "2026-12-11T08:00:00Z",
    "serverReceivedAt": "2026-12-11T08:00:00.120Z",
    "updateSequence": 5
  },
  "eventTimestamp": "2026-12-11T08:00:00.120Z"
}
```

## 4. Development Networking & Expo Metro WebSocket Proxy

- `src/services/api/httpClient.ts` exports `resolveWsBaseUrl()`:
  - Web relative `/api` -> resolves dynamically via `window.location.protocol` (`ws:` / `wss:`) + `window.location.host` + `/ws`.
  - Direct native LAN / emulator (`http://10.0.2.2:8080/api` or `http://<LAN_IP>:8080/api`) -> converts to `ws://<host>:8080/ws` (or `wss://` for `https://`).
  - Optional explicit override via `EXPO_PUBLIC_WS_URL`.
- `metro.config.js` attaches `attachWsUpgradeProxy` to Metro's Node HTTP server `upgrade` event so `/ws` WebSocket upgrades proxy cleanly to `127.0.0.1:8080` while preserving Metro HMR (`/hot`, `/message`).

## 5. Reconnection & Snapshot Recovery

- `LocationWebSocketClient` (`src/services/websocket/locationWebSocketClient.ts`) uses `ReconnectionTimeMode.EXPONENTIAL` (`reconnectDelay: 1500 ms` up to `maxReconnectDelay: 30000 ms`), injects the latest JWT inside `beforeConnect`, and automatically re-subscribes all registered room topics on `onConnect`.
- `LiveSyncContext` (`src/context/LiveSyncContext.tsx`) watches connection state transitions back to `CONNECTED` and calls `resyncAllSubscribedRooms()` (`GET /api/rooms/{roomId}/locations/latest`) to reconcile any missed updates cleanly, while falling back to REST `PUT /api/locations/update` if the WebSocket is temporarily reconnecting.
