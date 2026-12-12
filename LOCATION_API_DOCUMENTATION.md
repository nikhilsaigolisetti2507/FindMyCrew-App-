# FindMyCrew – Location & WebSocket API Reference (Phase 5)

All `/api/locations/**` and `/api/rooms/*/locations/**` REST endpoints require a valid `Authorization: Bearer <jwt>` header. Never supply client `userId` values; user identity is extracted from the JWT security context.

## 1. REST Endpoints (`LocationController.java`)

### Start Location Sharing
- **Endpoint:** `POST /api/locations/share/start` (alias: `POST /api/locations/share`)
- **Request Body (optional JSON):**
  ```json
  {
    "latitude": 37.7749,
    "longitude": -122.4194,
    "accuracy": 7.2,
    "altitude": 14.0,
    "speed": 1.4,
    "heading": 120.0,
    "deviceTimestamp": 1765440000000,
    "updateSequence": 1
  }
  ```
- **Responses:**
  - `200 OK`: `SharingStatusDto` (`sharingEnabled: true`, `activeRoomCount`, `activeRoomIds`, `status`, `lastUpdated`, `latestLocation`)
  - `400 BAD_REQUEST` (`NO_ACTIVE_ROOMS` if user belongs to zero active rooms, or invalid coordinates)

### Stop Location Sharing
- **Endpoint:** `POST /api/locations/share/stop` (alias: `DELETE /api/locations/share`)
- **Responses:**
  - `200 OK`: `SharingStatusDto` (`sharingEnabled: false`, `status: "SHARING_DISABLED"`, `latestLocation: null`)
- **Side Effects:** Clears all stored GPS columns in `user_latest_locations` to `NULL` and broadcasts `SHARING_STOPPED` to active rooms.

### Get Current Sharing Status
- **Endpoint:** `GET /api/locations/share/status`
- **Responses:**
  - `200 OK`: `SharingStatusDto`

### Submit Live GPS Update
- **Endpoint:** `PUT /api/locations/update`
- **Request Body (`LocationUpdateRequest`):**
  ```json
  {
    "latitude": 37.7751,
    "longitude": -122.4190,
    "accuracy": 6.5,
    "altitude": 14.2,
    "speed": 1.9,
    "heading": 92.0,
    "deviceTimestamp": 1765440004000,
    "updateSequence": 2
  }
  ```
- **Validation & Responses:**
  - `200 OK`: `MemberLocationDto`
  - `400 BAD_REQUEST`: Out-of-bounds latitude/longitude, negative accuracy/speed, stale timestamp (`> 10 min` old), future timestamp (`> 60s` ahead), or `OUT_OF_ORDER_LOCATION` / `STALE_SEQUENCE`
  - `403 FORBIDDEN` (`SHARING_NOT_ENABLED` if location sharing is currently OFF)

### Get Room Live Locations Snapshot
- **Endpoint:** `GET /api/rooms/{roomId}/locations/latest` (alias: `GET /api/rooms/{roomId}/locations`)
- **Responses:**
  - `200 OK`: `RoomLocationSnapshotDto` (`roomId`, `roomName`, `totalMembers`, `sharingMemberCount`, `liveMemberCount`, `serverTime`, `members`)
  - `403 FORBIDDEN` (`ROOM_ACCESS_DENIED` if requester is not an `ACTIVE` member of `{roomId}`)
  - `404 NOT_FOUND` (`ROOM_NOT_FOUND` / `ROOM_INACTIVE`)

## 2. STOMP WebSocket Destinations (`LocationWebSocketController.java`)

- **Connect URL:** `ws://<host>:8080/ws` (or `ws://localhost:8082/ws` / `wss://<tunnel>/ws` via Expo Metro proxy)
- **Connect Header:** `Authorization: Bearer <jwt>`
- **Subscribe Topic:** `/topic/rooms/{roomId}/locations` (active room members only)
- **Error Queue:** `/user/queue/errors` (`ApiErrorResponse`)
- **Publish Destinations (via `/app` only; direct publishes to `/topic/**` are denied):**
  - `/app/rooms/{roomId}/location/update` -> validates `LocationUpdateRequest` & broadcasts `LOCATION_UPDATED` across user's active rooms
  - `/app/rooms/{roomId}/location/start` -> enables sharing & broadcasts `SHARING_STARTED` / `LOCATION_UPDATED`
  - `/app/rooms/{roomId}/location/stop` -> disables sharing, clears coordinates, & broadcasts `SHARING_STOPPED`
