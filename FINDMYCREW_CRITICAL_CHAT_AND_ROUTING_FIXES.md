# FindMyCrew — Critical Per-Member Destination Routing & WhatsApp Chat Persistence Fixes

## Executive Summary

This report documents the root causes, production fixes, automated test coverage, live API verification, and Android Release APK build for the two recurring critical bugs in **FindMyCrew**, while preserving the finalized Warm Light & Sage Green theme, Google Maps Satellite default, and `MapMemberSheet` UI:

1. **Bug 1 — Shared Destination Routing (`Chat -> Map` & Multi-Member Navigation):** Every authenticated crew member who opens a shared destination or location pin (including older destination messages in chat history) now calculates and renders **only their own** road-following navigation route from their **own current device GPS** (`origin`) to that exact destination (`destination`), even when the background "Share Live" toggle is OFF.
2. **Bug 2 — WhatsApp-Style Chat Persistence, Latest-Bottom Anchor & Progressive Loading:** Chats open directly on the latest messages (`newest at bottom`), preserve and restore per-room reading positions (`lastVisibleMessageId`, `lastVisibleMessageSeq`, `scrollOffset`, `atBottom`) across Back navigation, room switching, and full app restarts, prevent cold-start focus cleanups from overwriting persisted scroll offsets, load older history upward via `beforeSeq`, and prioritize text rendering (`Frame 0`) before aspect-ratio-safe, viewport-prioritized media loading.

---

## Bug 1 — Per-Member Road Routing to Shared Chat Destinations

### Root Causes Fixed
- **Tapped chat item vs. room-wide overwrite:** Previously, `LiveMapScreen` keyed routing mainly off room-level active `pinnedTarget`, and chat navigation carried partial fields, so opening an older `DESTINATION` or `LOCATION_PIN` message could fail to route to the tapped item or fall back elsewhere.
- **Sharing-OFF GPS suppression:** Crew members who had not switched live room broadcasting ON could fail to resolve their own current device coordinates before routing.
- **Map camera readiness & fit:** `InteractiveMap.native.tsx` needed own-GPS presence included in `destFitSig` and an `onMapReady` camera fit callback so initial camera framing reliably shows `[ownGPS, destination, roadPolyline]`.
- **Resilience & stale response protection:** Rapid mode switches (`driving` / `walking` / `bicycling`) or GPS updates could race if earlier HTTP requests settled out of order, and a single OSRM public endpoint timeout caused unnecessary errors instead of checking fallback mirrors while still refusing fake straight-line routes.

### Implemented Architecture & Files Modified
- [src/types/navigation.ts](file:///D:/FindMyCrew/src/types/navigation.ts): Extended `MainTabParamList['MapTab']` with `targetMessageId`, `targetMessageType`, `targetLatitude`, `targetLongitude`, `targetLabel`, `targetAddress`, `targetSharedByName`, `targetCreatedAt`, and `targetSelectionNonce`.
- [src/screens/Chat/RoomChatScreen.tsx](file:///D:/FindMyCrew/src/screens/Chat/RoomChatScreen.tsx): Updated `openRoomMap` so tapping any `DESTINATION` or `LOCATION_PIN` message passes the complete coordinate/label/message metadata and a unique `targetSelectionNonce` to `MapTab`.
- [src/screens/Map/LiveMapScreen.tsx](file:///D:/FindMyCrew/src/screens/Map/LiveMapScreen.tsx):
  - Tracks `chatTargetDestination` explicitly from route params alongside room-level destination updates, with a dismiss control (`map-chat-target-dismiss-btn`) to return to any room target and cleanup on room switches or setting a new target.
  - Resolves **the current user's own GPS** (`currentUserMapLocation`) even when location sharing is OFF, surfacing `map-self-route-gps-prompt` with retry when permission or GPS is unavailable — **never** substituting another member's coordinates.
  - Computes **only** `activeUser.id`'s personal route (`routes.map` contains solely the local member's road route; removed `map-crew-routes-strip` peer route computation/rendering).
  - Protects route fetches with `AbortController` + `routeReqSeqRef` sequence guard, live GPS drift recalculation (`>25m` or `>8m` after `10s`), travel mode selection, alternative route selection, and explicit category handling for GPS denied/disabled, routing service outage (with Retry), and unreachable road geometry.
- [src/services/map/placesAndDirectionsService.ts](file:///D:/FindMyCrew/src/services/map/placesAndDirectionsService.ts): Added `assertValidCoordinatePoint`, `AbortSignal` propagation across `fetchRoadRoutesToDestination`, redundant OSRM fallback mirrors (`buildOsrmFallbackUrls`) before surfacing errors, and clean `AbortError` rethrow without straight-line fallback.
- [src/components/map/InteractiveMap.native.tsx](file:///D:/FindMyCrew/src/components/map/InteractiveMap.native.tsx) & [src/components/map/InteractiveMap.tsx](file:///D:/FindMyCrew/src/components/map/InteractiveMap.tsx): Included `self=${currentUserLocation ? '1' : '0'}` in destination fit signatures (`destFitSig` / `destSig`) and invoked `fitAllMembersRef.current()` inside native `onMapReady`.
- [backend/src/test/java/com/findmycrew/service/DirectionsServiceTest.java](file:///D:/FindMyCrew/backend/src/test/java/com/findmycrew/service/DirectionsServiceTest.java): Verified invalid coordinates (`400`) vs routing provider outages (`503`) cleanly.

---

## Bug 2 — WhatsApp-Style Chat Persistence, Latest-Bottom Anchor & Priority Loading

### Root Causes Fixed
- **Cold-start overwrite race:** In `ChatContext.tsx`, `enterChatScreen` depended on `[isAuthenticated]`. When a restarted session hydrated (`isAuthenticated: false -> true`) before `chatStateStorage.loadUserChatState()` resolved, `RoomChatScreen`'s `useFocusEffect` cleanup fired and executed `flushSaveReadingPosition()`, writing `{ atBottom: true, scrollOffset: 0 }` over persisted scrolled-up state (`atBottom: false`, `scrollOffset > 0`).
- **Missing per-room persistence & unmeasured scroll events:** Needed durable per-user/per-room storage (`readingPositions` + lightweight capped `cachedThreads`) and guards so unmeasured `FlatList` events (`contentSize.height <= 0 || layoutMeasurement.height <= 0`) do not mark spurious `scrollOffset: 0`.
- **Media vs text frame-0 priority:** Image attachments needed viewport-prioritized gating (`shouldLoadMedia`) after frame-0 text readiness, maintaining aspect-ratio boxes without layout jump while deferring far-offscreen image fetches until scrolled nearby.

### Implemented Architecture & Files Modified
- [src/services/storage/chatStateStorage.ts](file:///D:/FindMyCrew/src/services/storage/chatStateStorage.ts) & [src/services/index.ts](file:///D:/FindMyCrew/src/services/index.ts): Created cross-platform `chatStateStorage` persisting `userId`-scoped per-room `readingPositions` and capped (60 lightweight messages) `cachedThreads`.
- [src/context/ChatContext.tsx](file:///D:/FindMyCrew/src/context/ChatContext.tsx):
  - Hydrates persisted `readingPositions` and cached threads on authentication via `loadUserChatState`.
  - Exposes `readingPositionByRoomId` and `saveRoomReadingPosition`, debounces lightweight thread snapshots (`schedulePersistThread`), silently refreshes when cached messages are present, and clears user caches cleanly on logout/clear.
  - Added `isAuthenticatedRef` so `enterChatScreen` and `retryWebSocketConnection` retain stable `[]` identities across auth transitions without triggering premature `useFocusEffect` unmounts.
- [src/screens/Chat/RoomChatScreen.tsx](file:///D:/FindMyCrew/src/screens/Chat/RoomChatScreen.tsx):
  - Anchors fresh chats to the latest message at the bottom (`initialNumToRender={40}`, `maxToRenderPerBatch={16}`, `windowSize={11}`) and restores saved `scrollOffset` / `lastVisibleMessageId` / `lastVisibleMessageSeq` across Back navigation, room switches, and app restarts.
  - Guards `flushSaveReadingPosition` with `if (!hasUserInteractedScrollRef.current) return;` and keeps `enterChatScreenRef`/`leaveChatScreenRef` in refs inside `useFocusEffect` so untouched opens/focus transitions never overwrite stored reading positions, while explicit user actions (`handleScroll`, `chat-scroll-bottom-btn`, `handleSend`, `handleUploadedPhotoSend`, `handleConfirmDestination`, `handleSendCurrentGpsPin`) set `hasUserInteractedScrollRef.current = true`.
  - Detects incoming WebSocket tail messages via `previousTailMessageIdRef` / `previousTailSeqRef` even during pagination cooldown: scrolls only when near bottom or own message; otherwise stays put and shows `chat-scroll-bottom-btn`.
  - Applies staged loading Priority `1 -> 2 -> 3 -> 4`: metadata first -> text at frame 0 (`mediaGateReady`) -> fixed aspect-ratio placeholders + viewport-prioritized `visibleRange` image loading -> full-resolution viewer on tap.
- [src/components/chat/ChatAttachmentImage.tsx](file:///D:/FindMyCrew/src/components/chat/ChatAttachmentImage.tsx): Added `shouldLoadMedia = true` prop so offscreen media renders a fixed aspect-ratio placeholder frame without invoking `Image.getSize` or mounting `<Image>` until within viewport priority range, while preserving retry controls on failures.
- [backend/src/test/java/com/findmycrew/RoomChatIntegrationTest.java](file:///D:/FindMyCrew/backend/src/test/java/com/findmycrew/RoomChatIntegrationTest.java): Added JUnit coverage verifying `35`-item latest chronological page, lightweight `IMAGE` metadata (`mediaUrl`), and non-overlapping `beforeSeq` backward pagination.

---

## Automated Regression Tests Added / Updated
- [src/__tests__/criticalRoutingAndChatPersistence.test.tsx](file:///D:/FindMyCrew/src/__tests__/criticalRoutingAndChatPersistence.test.tsx): End-to-end UI/context regression suite covering:
  - Bug 1 Scenarios 1–9 (separate road routes for User B vs User C even with sharing OFF, routing older tapped chat messages, dismiss back to room target, GPS drift recalculation, GPS denied without peer fallback, routing outage + retry recovery, walking mode switch, `AbortController` cancellation).
  - Bug 2 Scenarios A–E (latest messages at bottom, persistence across Back/reopen & cold provider restart without loading-skeleton flash, scrolled-up position stability on WebSocket arrivals, multi-room isolation, Priority 1->2->3->4 viewport image gating + retry).
- Updated test suites aligned with single-user route contract & updated `MapTab` payload:
  - [src/__tests__/phase3DestinationAndMarkers.test.tsx](file:///D:/FindMyCrew/src/__tests__/phase3DestinationAndMarkers.test.tsx)
  - [src/__tests__/singleDeviceInviteAndRoutes.test.tsx](file:///D:/FindMyCrew/src/__tests__/singleDeviceInviteAndRoutes.test.tsx)
  - [src/__tests__/stitchFeaturesRedesign.test.tsx](file:///D:/FindMyCrew/src/__tests__/stitchFeaturesRedesign.test.tsx)
  - [src/__tests__/phase9ChatThemeNav.test.tsx](file:///D:/FindMyCrew/src/__tests__/phase9ChatThemeNav.test.tsx)

---

## Verification Results (Post-Final-Edit)

| Check | Command | Observed Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | Exit code `0` (0 errors) |
| Full Jest Suite | `npm test -- --watchAll=false` | **24 / 24 suites passed**, **124 / 124 tests passed** (`criticalRoutingAndChatPersistence.test.tsx`: **6 / 6 passed**) |
| Backend Maven Tests | `mvn clean test -B` | **44 / 44 tests passed** (0 failures, 0 errors, 0 skipped) |
| Backend JAR Package | `mvn package -DskipTests -B` | `BUILD SUCCESS` (`D:\FindMyCrew\backend\target\findmycrew-backend-0.2.0-SNAPSHOT.jar`) |
| Live API E2E (`localhost:8080/api`) | Live REST Node script against running Spring Boot (`H2`) + OSRM | `HEALTH: UP H2`; 3 registered users; room created + joined; `SHARED_DEST: Hussain Sagar Meetup`; `ROUTE_B` (`10205.6m`, `778.3s`, `405` points from `17.361358, 78.474735`) vs `ROUTE_C` (`13873.7m`, `1064.5s`, `413` points, `2` routes from `17.4435, 78.377204`); `PAGE1: 35` sorted seq `208..242`, `hasMore: true`, lightweight `IMAGE` `/api/media/...`; `PAGE2: 8`, `0` overlap, `maxSeq: 207`, older destination found |
| Android Unit Tests | `.\gradlew.bat :app:testDebugUnitTest --no-daemon` | `BUILD SUCCESSFUL` in `1m 17s` (`> Task :app:testDebugUnitTest UP-TO-DATE`) |
| Android Release APK | `.\gradlew.bat :app:assembleRelease --no-daemon` | `BUILD SUCCESSFUL` in `2m 1s`; bundled `1302` JS modules; artifact at [app-release.apk](file:///D:/FindMyCrew/android/app/build/outputs/apk/release/app-release.apk) (`111,741,292` bytes) |
| Physical Device Verification | `adb devices` | **BLOCKED** — `List of devices attached` is empty (no physical Android phone or emulator attached during verification) |

---

## Remaining Manual Hardware Check Required
Because no Android phone or emulator was connected via ADB (`List of devices attached` empty), physical-device UI touch verification (pinching Satellite/Map, real cellular/GPS outdoor movement across two phones, and Android touch scroll physics inside `RoomChatScreen`) should be smoke-tested after installing [app-release.apk](file:///D:/FindMyCrew/android/app/build/outputs/apk/release/app-release.apk).
