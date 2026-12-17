# FindMyCrew — Production-Quality Implementation Plan

Date: 2026-12-17
Workspace: `D:\FindMyCrew`

## 1. Existing Architecture Summary

- **Frontend (`src/`):** React Native `0.88.2` + Expo `~58.1.2` + TypeScript (`src/navigation/RootNavigator.tsx`, `MainTabsNavigator.tsx`), themed via `ThemeContext` (`LIGHT_COLORS` warm alabaster/sage + `DARK_COLORS` `#161719` charcoal / `#F0784B` coral / `#6FC289` mint).
- **Backend (`backend/`):** Spring Boot `3.5.0` (Java), Flyway migrations (`V1`–`V13`), H2 PostgreSQL-mode (`./data/findmycrew`) for dev and PostgreSQL for prod, JWT + STOMP WebSocket + REST APIs (`/api/**`), OSRM & Google Directions routing proxy (`DirectionsService.java`).
- **Android Native (`android/`):** Kotlin `LocationTrackingForegroundService`, WorkManager offline sync, SQLite GPS queue (`LocationOfflineSqliteStore`), custom `FindMyCrewTileMapViewManager` rendering `assets/map/index.html` (`leaflet.js`), plus `react-native-maps` (`MapView` `PROVIDER_GOOGLE` when `GOOGLE_MAPS_ANDROID_API_KEY` is configured).
- **Web (`Platform.OS === 'web'`):** Metro/Expo web build using Leaflet & Google Maps JS (`InteractiveMap.tsx`) and responsive navigation UI.

---

## 2. Root Causes Identified & Proposed Changes

### Requirement 1 & 2 — Profile Tab Photo Avatar & Consistent Vector Icons
- **Root cause:** `src/navigation/MainTabsNavigator.tsx` renders static `Ionicons` `person`/`person-outline` for `ProfileTab` and `people`/`people-outline` (2-person icon) for `RoomsTab`.
- **Changes:**
  - `src/navigation/MainTabsNavigator.tsx`: Render circular `Avatar` component for `ProfileTab` bound to `useAuth().user` (`profileImageUrl`, `avatarInitials`, `avatarColor`, active border ring when focused, automatic initials fallback on missing/broken images, identical alignment across Android & Web).
  - Create reusable `src/components/common/GroupThreeIcon.tsx` (`react-native-svg` 3-member group icon matching `@expo/vector-icons` proportions, focused filled vs unfocused outline) and wire into `RoomsTab`. Export from `src/components/common/index.ts`.
  - Verify `Home` (`home`/`home-outline`), `Chat` (`chatbubble`/`chatbubble-outline` + unread badge), `Map` (`map`/`map-outline`), and screen headers/cards across `src/` use consistent vector icons with zero emojis.

### Requirement 3 — Web App Android Installation Banner
- **Root cause:** No web-only Android install banner exists.
- **Changes:**
  - Create `src/components/common/WebAppInstallBanner.tsx` (rendered inside `RootNavigator.tsx` ONLY when `Platform.OS === 'web'`).
  - Actions: `"Install Android App"`, `"Maybe Later"` (session dismiss), Close (`X`, persistent dismiss via `localStorage` key `'findmycrew_web_install_banner_dismissed'`).
  - Download URL resolution: uses `EXPO_PUBLIC_ANDROID_APK_URL` or `EXPO_PUBLIC_PLAY_STORE_URL` (exposed via `app.config.ts` / `process.env`); never fabricates fake URLs—if unconfigured, shows crisp `"Android build link not configured yet"` guidance cleanly.
  - Responsive dark/light theme support matching `useTheme()`, top non-blocking layout, documented in `.env.example` & `app.config.ts`.

### Requirement 4 — Genuine Users Only & Simplified Invitation UI
- **Root cause:**
  1. `D:\FindMyCrew\backend\data\findmycrew.mv.db` contains 26 leftover automated E2E/test accounts (`@findmycrew.test`, `@example.com`, `e2e_*@findmycrew.app`) and 7 test rooms created alongside the 4 real user accounts and `Trail` room. Additionally, `UserService.searchUsers` returns unfiltered database users matching query/empty query.
  2. `src/screens/Rooms/InviteFriendsScreen.tsx` & `src/screens/Rooms/RoomDetailsScreen.tsx` expose `"Generate New Code"`, `"Max uses for new code:"` (`Unlimited`, `5 uses`, `1 use`), `"Regenerate Invite Code"`, and duplicate `"Active Invitation"` list rows.
- **Changes:**
  - Backup `findmycrew.mv.db` and run FK-safe SQL cleanup on the 26 synthetic test accounts & 7 synthetic rooms while keeping the 4 genuine users and real room data intact.
  - `backend/src/main/java/com/findmycrew/service/UserService.java` & `DevDataSeeder`: exclude automated test account patterns (`@findmycrew.test`, `@example.com`, `e2e_*@findmycrew.app`, and disabled demo email) from friend search discovery; verify `demo.enabled: false` in `application-prod.yml`.
  - `src/screens/Rooms/InviteFriendsScreen.tsx` & `src/screens/Rooms/RoomDetailsScreen.tsx`: remove `"Generate New Code"`, `"Max uses for new code:"` (`Unlimited`, `5 uses`, `1 use`), `"Regenerate Invite Code"`, and redundant open-invite list. Keep single active room code card (`Copy Code`, `Copy QR Link`, `Share QR & Invite`), QR preview, expiry info, clear expired/invalid feedback, and registered user invite search. Update affected unit tests (`appFlows.test.tsx`, `singleDeviceInviteAndRoutes.test.tsx`, `securityNotificationsPhase8.test.tsx`) to verify the simplified UI without weakening backend invite-rotation security tests.

### Requirement 5 — Fix Group Chat Getting Stuck While Scrolling / Loading History
- **Root cause:**
  1. `RoomChatScreen.tsx` assigns index-based keys (`date-${dateKey}-${index}`) to date separators; prepending older messages shifts indices, remounting items and breaking `maintainVisibleContentPosition`.
  2. `pendingRestorePosRef` in `RoomChatScreen.tsx` is not cancelled when the user begins scrolling (`onScrollBeginDrag`) and remains stuck active when `saved.scrollOffset > contentHeightRef.current`, causing sudden snap-back / locked scrolling when images or messages settle.
  3. On Android, non-inverted `FlatList` lacks safe prepend scroll compensation fallback and `handleLoadOlder` near `contentOffset.y <= 36` can re-trigger repeatedly during layout adjustments.
- **Changes:**
  - `src/screens/Chat/RoomChatScreen.tsx`:
    - Use stable key `date-${dateKey}` for date headers.
    - Cancel `pendingRestorePosRef` immediately inside `onScrollBeginDrag` and via safe bounds guard when restore offset exceeds layout height.
    - Improve pagination trigger hysteresis, prevent duplicate concurrent prepend fetches, preserve reading position without locking touch scroll, and keep latest messages + keyboard visibility smooth.

### Requirement 6 — Expandable Quick-Actions Control Before Set Target
- **Root cause:** `LiveMapScreen.tsx` renders a `grid-outline` toggle (`Show Crew Canvas`) after `Set Target` instead of a sleek expandable Quick Actions control before `Set Target`.
- **Changes:**
  - `src/screens/Map/LiveMapScreen.tsx`: add animated expandable/collapsible Quick Actions toggle (`quickActionsExpanded`, crisp `apps-outline` / `chevron-back-outline` / `close` state) directly before `Set Target`, toggling access to `Sharing Live`, `Crew Chat`, and `Set Target` cleanly in the top row without duplicate buttons or resetting map camera/zoom. Move fallback canvas toggle cleanly out of that primary strip (accessible only when needed/in map options or tests via non-cluttering affordance).

### Requirement 7 — Smooth Google Maps-Like Gestures & Compass
- **Root cause:**
  1. `InteractiveMap.native.tsx`: native `<MapView>` omits explicit `rotateEnabled`/`pitchEnabled`/`scrollEnabled`/`zoomEnabled` camera bearing reporting, hides compass (`showsCompass={false}`), and `mapPadding` / `fitAllMembers` re-triggers on sheet or state updates.
  2. `assets/map/index.html` (Android tile WebView fallback when `GOOGLE_MAPS_ANDROID_API_KEY` is unset) uses Leaflet 1.9.4 with zero rotation or tilt support, and `FindMyCrewTileMapViewManager.kt` needs clean multi-touch handling (`ACTION_POINTER_DOWN`/`ACTION_MOVE`).
  3. No interactive Compass button exists in `LiveMapScreen.tsx` / `MapControls.tsx`.
- **Changes:**
  - `assets/map/index.html` & `FindMyCrewTileMapViewManager.kt` & `AndroidTileMapView.tsx`: add multi-touch pan (bearing-aware drag vector!), pinch zoom, 2-finger continuous map rotation (`bearing`), and 2-finger vertical tilt (`pitch` up to `55°`) inside an oversized tile stage (`#map-stage`) with upright counter-rotated crew pins/labels and `mapBearing` event emissions + `resetNorth` command.
  - `InteractiveMap.native.tsx` & `InteractiveMap.tsx` & `InteractiveMap.types.ts`: enable full pan/pinch/rotate/pitch, read/preserve bearing/pitch across `zoomIn`/`zoomOut`/`recenterToUser`, avoid overwriting camera zoom/position when panel opens/closes or GPS updates arrive unless explicitly centered, and emit `onCompassChange({ bearing, pitch })`.
  - `MapControls.tsx` & `LiveMapScreen.tsx`: add animated Compass button (`testID="map-compass-btn"`) rotating to `-bearing` when rotated and tapping resets bearing `0` & pitch `0` smoothly while keeping zoom and position.

### Requirement 8 — Real Full-Screen Turn-by-Turn Navigation
- **Root cause:** `DirectionsService.java` (OSRM) and `placesAndDirectionsService.ts` do not request or parse `steps=true` maneuver instructions/geometry; `LiveMapScreen.tsx` only shows a static destination banner and alternative route chips without a full-screen turn-by-turn navigation mode.
- **Changes:**
  - `backend/.../dto/NavigationStepDto.java` & `DirectionsRouteDto.java` & `DirectionsService.java`: add `steps` (`instruction`, `maneuverType`, `maneuverModifier`, `streetName`, `distanceMeters`, `durationSeconds`, `startLat`, `startLng`, `endLat`, `endLng`) parsed from OSRM (`&steps=true`) and Google Directions `legs[].steps[]`.
  - `src/types/location.ts` & `src/services/map/placesAndDirectionsService.ts`: parse & cache `NavigationStep[]` cleanly on `RoadRouteOption`.
  - `src/utils/navigationEngine.ts`: pure tested navigation state engine computing step index, distance to maneuver, humanized instruction strings, remaining distance & dynamic ETA, off-route distance vs polyline with accuracy/debounce guard + cooldown to prevent GPS-jitter recalculation loops, and arrival state.
  - `src/components/map/TurnByTurnNavigationOverlay.tsx` & `LiveMapScreen.tsx`: add `"Start"` (`Start Navigation`) button in the destination route banner launching full-screen turn-by-turn HUD (next turn vector icon, distance, street/instruction, remaining distance & ETA, alt route selector, follow/recenter GPS toggle, off-route recalculating state, arrival state, and `Exit`). Document OSRM vs Google Navigation SDK limitation transparently.

### Requirement 9 — User-Controlled Background Live Tracking
- **Root cause:** `LiveMapScreen.tsx` permanently shows `"Background Tracking Restricted"` whenever Android users share location without `"Allow all the time"` or unrestricted battery, because no explicit user preference exists separating Foreground-Only sharing from Background Live Tracking.
- **Changes:**
  - Create `src/services/storage/backgroundTrackingStorage.ts` storing `backgroundTrackingEnabled` (`boolean`, default `false`).
  - `LocationContext.tsx` & `LiveSyncContext.tsx`: bind native ForegroundService lifecycle strictly to `isSharingEnabled && backgroundTrackingEnabled`. When `DISABLED`, stop any active native ForegroundService immediately and keep sharing foreground-only while app is active; when `ENABLED`, run permission/battery flow and start ForegroundService cleanly.
  - `SettingsScreen.tsx` & `ProfileScreen.tsx` & `BackgroundOfflineStatusRows.tsx`: add crisp `"Background Live Tracking"` (`ENABLED` / `DISABLED`) toggle with clear rationale before requesting background location & optional battery optimization.
  - `LiveMapScreen.tsx`: suppress `"Background Tracking Restricted"` whenever `backgroundTrackingEnabled === false`; only surface helpful action prompt when user explicitly chose `ENABLED` and system prerequisites remain incomplete.

### Requirement 10 & 11 — UI Polish, Automated Verification & Production Report
- Audit all screens for small-screen spacing (`360dp`), keyboard handling, dark/light contrast, dev/prod API/URL separation, and zero test/demo leaks.
- Update & expand automated test suites (`npx tsc --noEmit`, `npm test -- --watchAll=false`, `mvn clean test -B`, Gradle `:app:testDebugUnitTest :app:assembleRelease --no-daemon`, `npx expo export --platform web`).
- Write `D:\FindMyCrew\FINDMYCREW_PRODUCTION_READINESS_AND_IMPLEMENTATION_REPORT.md` with exact verification outputs and status per requirement.
