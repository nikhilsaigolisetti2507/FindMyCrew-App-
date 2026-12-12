# FindMyCrew – Real-Time Location Synchronization Guide (Phase 5)

## 1. Privacy & Consent Model

- **Default State:** Location sharing is **OFF by default** (`sharing_enabled = FALSE`) for every user and account.
- **Explicit Separation:** Granting OS foreground location permission allows **only the local user** to view their own GPS position on Google Maps (`LiveMapScreen`). Coordinates are **never transmitted** to the backend or other crew members until the user explicitly triggers **Start Sharing** (in Settings or on the Live Map).
- **Room Prerequisite:** Users must belong to at least one active crew room to start location sharing (`400 NO_ACTIVE_ROOMS`).
- **Immediate Cleanup on Stop:** Stopping sharing (`POST /api/locations/share/stop` or `DELETE /api/locations/share` or logout) sets `sharing_enabled = FALSE` and wipes `latitude`, `longitude`, `accuracy`, `altitude`, `speed`, `heading`, and `device_timestamp` to `NULL` in `user_latest_locations`, then broadcasts `SHARING_STOPPED` to active rooms.

## 2. Database Schema (`V3__create_user_latest_locations.sql`)

FindMyCrew stores **at most one active row per user** in `user_latest_locations` (`uq_user_latest_locations_user` on `user_id`), avoiding continuous historical trail storage:

- `id` (`UUID`, primary key)
- `user_id` (`UUID`, unique FK -> `users(id)` `ON DELETE CASCADE`)
- `latitude`, `longitude`, `accuracy`, `altitude`, `speed`, `heading` (`DOUBLE PRECISION`, nullable)
- `device_timestamp`, `server_received_at` (`TIMESTAMP WITH TIME ZONE`)
- `update_sequence` (`BIGINT`, monotonic sequence per user)
- `sharing_enabled` (`BOOLEAN`, default `FALSE`)
- Constraints enforcing `latitude` in `[-90, 90]`, `longitude` in `[-180, 180]`, `accuracy >= 0`, `speed >= 0`.

## 3. Member Status State Machine

| Status | Meaning | Coordinates Exposed? |
|---|---|---|
| `LIVE` | `sharingEnabled = true`, recent fix within 45s (`staleThresholdSeconds`) | Yes (real device fix) |
| `STALE` | `sharingEnabled = true`, last server/device fix aged `45s..119s` | Last valid fix, clearly marked Stale |
| `OFFLINE` | WebSocket disconnected abruptly or fix aged `>= 120s` (`offlineThresholdSeconds`) | Last valid fix (if sharing still on), marked Offline |
| `LOCATION_UNAVAILABLE` | `sharingEnabled = true`, waiting for initial valid GPS fix | No (`null`) |
| `SHARING_DISABLED` | Default state or explicitly stopped | **Never** (`null`) |

## 4. Battery-Conscious Foreground GPS Strategy

Frontend movement evaluation (`src/services/location/locationSyncFilters.ts`):

- **Freshness Validation:** Rejects stale (`> 30s`), out-of-order (`timestamp < lastSent.timestamp`), or invalid coordinates via `validateDeviceLocation`.
- **Minimum Movement Threshold:** Transmits immediately when `calculateDistanceMeters(...) >= 5` meters (after a `1500 ms` rapid-jitter guard, or `>= 25` meters after `800 ms`).
- **Accuracy Upgrade:** Transmits if horizontal accuracy improves by `>= 15` meters after `5000 ms`.
- **Stationary Keepalive:** Avoids spamming unchanged stationary coordinates while sending a keepalive refresh after `25000 ms` only when GPS returns a newer timestamp, keeping active foreground members `LIVE` within the `45s` server threshold.
- **Foreground Scoping:** GPS watches run via `LocationContext.acquireForegroundWatch` only while `AppState === 'active'`; OS background location tracking is reserved for Phase 7.

## 5. Out-of-Order & Multi-Room Guarantees

- **Identity Derivation:** The backend strictly ignores any client user ID and derives the sender identity from the validated JWT `UserPrincipal`.
- **Multi-Room Isolation:** One location update updates the single atomic `user_latest_locations` row and broadcasts **once per active room membership** (`MembershipStatus.ACTIVE`), tagging each room payload with that member's room-specific `markerColor`.
- **Monotonic Protection:** Both backend (`LocationService.ensureMonotonicSequenceAndTimestamp`) and frontend (`LiveSyncContext.mergeMemberDto`) prevent older timestamps or lower `updateSequence` numbers from overwriting newer GPS positions.
- **Dynamic Membership Changes:** Joining a room via `POST /api/rooms/join-by-code` while sharing is ON pushes an immediate snapshot broadcast to the new room; leaving or being removed revokes room WebSocket access immediately.
