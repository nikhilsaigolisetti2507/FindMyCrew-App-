# FindMyCrew — Final Physical Device Bug Fix & Validation Report

**Date:** December 17, 2026  
**Project Root:** `D:\FindMyCrew`  
**Artifact Scope:** Surgical root-cause fixes, regression test suites, release APK build (`app-release.apk`), live backend restart (`0.0.0.0:8080`), and physical Android deployment (`CPH2707` / `3C15AW004BP00000`) while preserving the Warm Light / Dark & Sage Green theme and Google Maps Satellite View default.

---

## 1. Issue-by-Issue Root Causes & Implemented Fixes

### Issue 1 — Display Current User Profile on Map
- **Root Causes:**
  1. `AndroidTileMapView.tsx` serialized `m.member.user.profileImageUrl ?? null` without normalizing relative paths through `resolveMediaUrl(...)`, causing `/api/media/...` avatars to break inside the local WebView (`file:///android_asset/map/index.html`).
  2. `LiveMapScreen.tsx` computed `liveMembers` with `m.user.profileImageUrl ?? dto?.profileImageUrl`, which could ignore freshly updated `activeUser.profileImageUrl` and lacked `activeUser.fullName`, `activeUser.avatarInitials`, and `activeUser.profileImageUrl` in `useMemo` dependencies.
  3. `android/app/src/main/assets/map/index.html` lacked an `onerror` fallback on marker `<img>` tags to fall back cleanly to `data-initials`.
- **Fixes:**
  - `D:\FindMyCrew\src\components\map\AndroidTileMapView.tsx`: applied `resolveMediaUrl(m.member.user.profileImageUrl) ?? null` when building `mapStateJson` marker payloads.
  - `D:\FindMyCrew\src\screens\Map\LiveMapScreen.tsx`: preferred `activeUser.profileImageUrl ?? m.user.profileImageUrl ?? dto?.profileImageUrl`, updated `liveMembers` dependencies (`activeUser.avatarInitials`, `activeUser.fullName`, `activeUser.profileImageUrl`), and enforced strict `seenUserIds` deduplication in `markers`.
  - `D:\FindMyCrew\android\app\src\main\assets\map\index.html`: added `onerror` handler on marker `<img>` elements to remove failed images and display `data-initials`.

### Issue 2 — Fix Location Search Service Error
- **Root Causes:**
  1. `placesAndDirectionsService.ts` queried `nominatim.openstreetmap.org/search` directly from Android without `User-Agent` or `Accept-Language` headers and collapsed all failures into `"Location search service returned an error."`.
  2. There was no authenticated backend proxy endpoint or Photon fallback or Retry action inside `DestinationPickerModal.tsx`.
- **Fixes:**
  - Backend: created `D:\FindMyCrew\backend\src\main\java\com\findmycrew\controller\PlacesController.java`, `PlacesService.java`, `PlaceSearchResponseDto.java`, and `PlaceSearchSuggestionDto.java` exposing authenticated `GET /api/places/search` (supports Google Places Text Search when server key configured, Nominatim with `FindMyCrew/1.0` `User-Agent`, Photon Komoot fallback, and explicit error codes `INVALID_QUERY`, `PLACE_SEARCH_RATE_LIMITED`, `PLACE_SEARCH_TIMEOUT`, `PLACE_SEARCH_KEY_ERROR`, `PLACE_SEARCH_UNAVAILABLE`).
  - Frontend: updated `D:\FindMyCrew\src\services\map\placesAndDirectionsService.ts` (`searchDestinationPlaces`) to query `/places/search` first, then native Google Places, Nominatim with compliant headers + 7s timeout, and Photon Komoot (`https://photon.komoot.io/api/`), propagating specific rate-limit / timeout / key errors.
  - Added `testID="dest-search-retry-btn"` (`Retry`) inside `D:\FindMyCrew\src\components\chat\DestinationPickerModal.tsx` while keeping the `Current GPS Pin` mode independent.

### Issue 3 — GPS Accuracy & Crew Location Mismatch
- **Root Causes:**
  1. `LocationTrackingForegroundService.kt` requested location updates without explicit `Granularity.GRANULARITY_FINE` and permitted sub-`3s` `minUpdateIntervalMillis`.
  2. When two nearby devices indoors/outdoors reported coordinates separated by less than their combined GPS uncertainty (`distance <= accA + accB`), the UI did not explain GPS uncertainty overlap alongside real coordinates.
- **Fixes:**
  - `D:\FindMyCrew\android\app\src\main\java\com\findmycrew\app\location\LocationTrackingForegroundService.kt`: configured `Granularity.GRANULARITY_FINE` and `setMinUpdateIntervalMillis(intervalMs.coerceAtLeast(3_000L))`.
  - `D:\FindMyCrew\src\components\map\MapMemberSheet.tsx`: kept authentic raw GPS coordinates untouched and added Haversine combined-uncertainty check (`distanceMeters <= myAcc + memberAcc`) rendering `testID="map-gps-overlap-uncertainty-note"` (`Within combined GPS uncertainty (±XXm / ±YYm) — may be together`).

### Issue 4 — Background Live Location Tracking & Recent Apps Behavior
- **Root Causes:**
  1. `LocationService.computeMemberStatus` and `handleUserWebSocketDisconnected` treated React Native UI WebSocket closure (such as swiping the app from Recent Apps) as an immediate offline event (`MEMBER_OFFLINE` / `OFFLINE`), even when the Android native `LocationTrackingForegroundService` continued uploading fixes via HTTP (`PUT /api/locations/update` / `POST /api/locations/sync-batch`).
  2. `LocationTrackingForegroundService.kt` used `HEARTBEAT_CHECK_MS = 45_000L`, matching `staleThresholdSeconds = 45L` on the backend and causing periodic `STALE` transitions while stationary.
  3. Users on Android were not surfaced an inline alert on `LiveMapScreen` when sharing was ON while background `"All the time"` location permission or unrestricted battery optimization was disabled.
- **Fixes:**
  - `D:\FindMyCrew\android\app\src\main\java\com\findmycrew\app\location\LocationTrackingForegroundService.kt`: lowered `HEARTBEAT_CHECK_MS` from `45_000L` to `25_000L`.
  - `D:\FindMyCrew\android\app\src\main\java\com\findmycrew\app\location\OfflineLocationSyncHelper.kt`: attached header `X-FindMyCrew-Tracking-Mode: background-service` to native background HTTP `/locations/update` and `/locations/sync-batch` requests.
  - Backend (`WebSocketSessionRegistry.java`, `LocationController.java`, `LocationService.java`): tracked active native background service heartbeats (`backgroundHeartbeatAt`), preventing premature `MEMBER_OFFLINE` broadcasts and keeping `status = LIVE` while native background heartbeats remain within `staleThresholdSeconds` (45s), while still immediately marking STOMP-only / WebSocket-only disconnects offline and honoring explicit `stopSharing()`.
  - `D:\FindMyCrew\src\screens\Map\LiveMapScreen.tsx`: added `"Background Tracking Restricted"` status alert card in `statusCardInfo` when sharing is active on Android without background `"All the time"` permission or unrestricted battery optimization (`backgroundLocationCoordinator.openBatteryOptimizationSettings()` / `handleOpenSettings(false)`).

### Issue 5 — Remove Redundant & Duplicate UI Buttons
- **Pre-Removal Screen Button Inventory:**
  - **LiveMapScreen & MapControls:** Room selector (`map-room-switcher-pill`), Share Location toggle, Map Type segmented toggle (`Satellite` / `Normal`), Zoom In/Out, Recenter to current GPS, Refresh GPS, Fit all markers, Set Target (`map-set-destination-btn`), Crew Canvas fallback toggle (`Show Crew Canvas` / `Show Google Map`), Destination banner controls (`map-destination-fit-btn`, `map-start-directions-btn`, `map-chat-target-dismiss-btn`, `map-destination-clear-btn`, `map-travel-mode-*`, `map-route-retry-btn`, `map-route-enable-gps-btn`, `map-self-route-gps-prompt`, `map-alt-route-*`), Cluster close (`map-cluster-close-btn`), Crew sheet handle/inspect/quick actions.
  - **RoomChatScreen:** Selection toolbar actions (`chat-selection-clear-btn`, `chat-selection-reply-btn`, `chat-selection-copy-btn`, `chat-selection-delete-btn`, `chat-selection-menu-btn`), Top header (`Back to chats`, `chat-toolbar-room-info` `"Tap for members"`, `chat-open-map-btn`, `chat-members-info-btn`, `chat-clear-chat-btn`), Message composer (`chat-attach-photo-btn`, `chat-share-pin-btn`, `chat-message-input`, `chat-send-btn`, `chat-scroll-bottom-btn`, `chat-reply-cancel-btn`), Overflow & Delete dialogs.
- **Confirmed Duplicate Buttons Fixed:**
  1. `RoomChatScreen.tsx`: removed redundant toolbar button `chat-members-info-btn` (`people-outline`), because `chat-toolbar-room-info` (`Tap for members`) right beside it performs the identical `openMembersScreen()` navigation.
  2. `LiveMapScreen.tsx`: converted duplicate interactive button `map-self-route-gps-prompt` (`<TouchableOpacity>`) directly under `map-route-enable-gps-btn` into a non-interactive `<View>` informational hint, leaving `map-route-enable-gps-btn` as the single interactive Enable GPS CTA button.

### Issue 6 — Preserve Original Chat Image Quality & Split Thumbnail / Full-Resolution Storage
- **Root Causes:**
  1. `ChatMediaPickerModal.tsx` forced standard selected photos through `compressImageForUpload` (`TARGET_COMPRESSED_MAX_BYTES = 500 KB`, downscaling and lossy JPEG re-encoding).
  2. `MediaService.java` enforced `5 MB` max upload instead of matching `application.yml` (`12MB`), stored only one byte array with no thumbnail, and `RoomMessage` / `RoomChatMessage` lacked `thumbnailUrl`, `mediaWidth`, `mediaHeight`, and `mediaSizeBytes`.
- **Fixes:**
  - Backend: created `V13__media_thumbnails_and_dimensions.sql`, updated `postgresql-schema.sql`, `UploadedMedia.java`, `MediaUploadResponseDto.java`, `RoomMessage.java`, `SendRoomMessageRequest.java`, `RoomChatMessageDto.java`, `RoomChatService.java`, `MediaController.java` (`GET /api/media/{mediaId}/thumbnail`), and `MediaService.java` (raised `MAX_IMAGE_BYTES` to `12 MB`, stores exact original bytes untouched, measures dimensions, generates `<=480px` aspect-ratio-preserving thumbnail).
  - Frontend: updated `models.ts`, `mediaApi.ts` (90s default / 180s max XHR timeout), `chatApi.ts`, `ChatContext.tsx`, `ChatMediaPickerModal.tsx` (skips lossy compression for normal JPEG/PNG/WebP under `11.5 MB`, only converting HEIC/HEIF or >11.5 MB files; exposes `onUploadedMediaAndSend`), `ChatAttachmentImage.tsx` (preset `initialWidth`/`initialHeight` aspect ratio + `thumbnailUrl` + automatic `fallbackUri`), `ChatImageViewerModal.tsx` (progressive `previewUri` under full-resolution `uri` + original full-res gallery download), and `RoomChatScreen.tsx`.

### Issue 7 — Open Chat Locations Quickly With Route & Session Caching
- **Root Causes:**
  1. `LiveMapScreen.tsx` triggered `refreshLocation({ highAccuracy: true, refinePoorAccuracy: true })` on focus/target entry when `currentLocation` was not yet set, stalling 2.8s in `refineLocationFix` before providing initial origin coordinates for road routing.
  2. Route cache (`routeCacheRef`) lived inside `LiveMapScreen` only, rather than per-session inside `LiveSyncContext`.
- **Fixes:**
  - `D:\FindMyCrew\src\screens\Map\LiveMapScreen.tsx`: set `refinePoorAccuracy: false` whenever `activeDestination` / `chatTargetDestination` / `route.params?.targetLatitude` is present so GPS fixes immediately unblock route requests while `acquireForegroundWatch` refines GNSS coordinates continuously.
  - `D:\FindMyCrew\src\context\LiveSyncContext.tsx`: added per-session `sessionRouteCacheRef` (`3 min` TTL) with `getCachedRoadRoutes`, `setCachedRoadRoutes`, and `clearCachedRoadRoutes`, cleared cleanly on logout, `clearRoomDestination`, `DESTINATION_CLEARED` WebSocket events, and user Retry.
  - Verified existing `index.html` `lastAutoFitSig` & `InteractiveMap.native.tsx` `autoFitStateRef` do not reset user zoom when `MapMemberSheet` (`bottomPadding`) opens or closes.

---

## 2. Automated Verification Results (Observed After Final Edits)

| Check | Command | Observed Result |
| --- | --- | --- |
| **TypeScript Check** | `npx tsc --noEmit` | Exited `0` (`FINAL_TSC=0`) |
| **Frontend Jest Suite** | `npm test -- --watchAll=false` | `27` passed, `27` total suites; `138` passed, `138` total tests (`0` failed, `0` skipped, including 5 new tests in `finalPhysicalDeviceFixes.test.tsx`) |
| **Backend Maven Suite** | `mvn clean test -B` (`D:\FindMyCrew\backend`) | `50` tests run, `0` failures, `0` errors, `0` skipped (`BUILD SUCCESS`, including `PlacesServiceTest` & `FinalDeviceFixesIntegrationTest`) |
| **Android Gradle Tests & Release Build** | `.\gradlew.bat :app:testDebugUnitTest :app:assembleRelease --no-daemon` | `BUILD SUCCESSFUL in 5m 31s` (`GRADLE_EXIT=0`, `673` tasks: `44` executed, `629` up-to-date) |

---

## 3. APK Bundle, Live Server & Physical Device Verification

### Release APK Artifact
- **Path:** `D:\FindMyCrew\android\app\build\outputs\apk\release\app-release.apk`
- **Size & Timestamp:** `111,832,030` bytes (`2026-12-17T15:31:38.9904809+05:30`)
- **Verified Embedded Assets Inside ZIP:**
  - `assets/index.android.bundle` (`3,312,076` bytes) containing `http://192.168.55.105:8080/api` and `https://photon.komoot.io/api`
  - `assets/map/index.html` (`22,249` bytes)

### Live Spring Boot Dev Server (`dev` Profile, Port `8080`)
- Restarted Spring Boot (`PID 25188`) cleanly with `mvn spring-boot:run -B` (`Started FindMyCrewApplication in 7.984 seconds`).
- Verified live LAN calls to `http://192.168.55.105:8080/api`:
  - `GET /api/health` -> `status=UP`, `database.connected=True` (`H2 2.3.232`), `message=FindMyCrew Backend is Running!`
  - Authenticated `GET /api/places/search?q=Charminar&lat=17.385&lng=78.4867` -> `source=nominatim`, `2` results, first entry `"Charminar"` (`17.3616024`, `78.4746421`).

### Physical Android Device (`CPH2707`, Serial `3C15AW004BP00000`)
- **USB / Reverse State:** Device connected (`adb devices` -> `device`), `adb reverse --list` empty.
- **APK Installation:** `adb -s 3C15AW004BP00000 install -r D:\FindMyCrew\android\app\build\outputs\apk\release\app-release.apk` -> `Performing Streamed Install` -> `Success` (`exit 0`).
- **Launch & Process Stability:** Launched `com.findmycrew.app` (`RUNNING_PID=5592`), stayed running continuously across process checks with zero `FATAL EXCEPTION`, `WorkDatabase`, or `InitializationProvider` crashes in `logcat`.

---

## 4. Known Boundaries & Manual On-Device QA Remaining

1. **Automated vs Interactive Two-Device Physical QA:** All code, automated unit/integration tests, release APK packaging, APK install, clean launch, and LAN API checks completed. Live multi-device interactive scenarios requiring human movement and two phones side by side were **not executed automatically** and should be sanity-checked interactively on two phones:
   - Two physical phones standing together outdoors & indoors comparing real raw GPS uncertainty notes (`MapMemberSheet`).
   - Camera / gallery multi-megabyte photo upload & pinch-zoom download to `Pictures/FindMyCrew` on the physical UI.
   - Multi-minute screen-off and swipe-from-Recent-Apps tracking behavior under ColorOS battery controls, and behavior after Android Settings **Force Stop** or full device **Reboot** (which strictly depends on OEM Android battery exemptions / "Auto-launch" settings and cannot be guaranteed when an OS/user explicitly force-stops the app).
