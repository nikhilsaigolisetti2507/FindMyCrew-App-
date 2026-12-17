# FindMyCrew — Production Readiness and Implementation Report

Date: 2026-12-17
Workspace: `D:\FindMyCrew`
Plan Document: [FINDMYCREW_IMPLEMENTATION_PLAN.md](file:///d:/FindMyCrew/FINDMYCREW_IMPLEMENTATION_PLAN.md)

---

## 1. Executive Summary & Per-Requirement Status

This pass upgraded **FindMyCrew** across UI consistency, user discovery hygiene, chat scroll stability, map interaction, real turn-by-turn navigation, and user-controlled background location tracking while preserving the existing dark & warm-light themes, authentication, room workflows, and REST/WebSocket contracts.

| # | Requirement | Status | Summary |
| :--- | :--- | :--- | :--- |
| 1 | Profile Tab User Avatar | `IMPLEMENTED AND VERIFIED` | Circular `Avatar` bound to `useAuth().user` with active border ring, broken-image initials fallback, and Jest verification. |
| 2 | Professional Vector Icons & Bottom Nav | `IMPLEMENTED AND VERIFIED` | Standardized bottom navigation (`home`, 3-person `account-group`, `chatbubble` with unread badge, `map`, circular Profile avatar) and zero emojis across `src/**/*.tsx`. |
| 3 | Web App Android Installation Banner | `IMPLEMENTED AND VERIFIED` | Responsive web-only top banner (`WebAppInstallBanner`) with configured download URL resolution, unconfigured fallback message, session dismiss, and persistent dismiss; live-verified in Chromium at `http://localhost:8085`. |
| 4 | Genuine Accounts Only & Simplified Invite UI | `IMPLEMENTED AND VERIFIED` | Removed 26 leftover synthetic test users and 7 test rooms from dev H2 DB (`4` genuine users & room `Trail` preserved), filtered test/disabled-demo domains in `UserService`, removed `Generate New Code`, `Max uses`, `Regenerate Invite Code`, and duplicate invite cards. |
| 5 | Fix Group Chat Getting Stuck | `IMPLEMENTED AND VERIFIED` | Fixed shifting index-based date separator keys, stuck `pendingRestorePosRef` on scroll/drag, restore timeout bounds, and Android `RefreshControl` blocking touch scroll during pagination. |
| 6 | Expandable Quick Actions Before Set Target | `IMPLEMENTED AND VERIFIED` | Replaced top-bar fallback toggle with `map-quick-actions-toggle` before `Set Target`, toggling quick actions cleanly without duplicating buttons or resetting camera. |
| 7 | Google Maps-Like Gestures & Compass | `IMPLEMENTED, DEVICE VERIFICATION PENDING` | Enabled full native Google Maps pan/pinch/rotate/pitch with camera-preserving zoom/recenter and dynamic Compass + north reset; added 2-finger pinch/rotate/tilt + rotated 1-finger pan + counter-rotated pins in Android `assets/map/index.html` and wired Web camera fixes. Automated checks & APK build succeeded; physical two-finger multitouch requires a connected phone. |
| 8 | Real Full-Screen Turn-by-Turn Navigation | `IMPLEMENTED, DEVICE VERIFICATION PENDING` | Added OSRM (`&steps=true`) and Google `legs[].steps[]` maneuver extraction across backend and frontend, pure step/ETA/reroute/arrival engine (`navigationEngine.ts`), and full-screen HUD (`TurnByTurnNavigationOverlay.tsx`). Unit/UI tests pass; live GPS driving field test awaits a connected phone. |
| 9 | User-Controlled Background Live Tracking | `IMPLEMENTED, DEVICE VERIFICATION PENDING` | Added persisted `backgroundTrackingEnabled` preference (`DISABLED` by default -> foreground-only sharing without `"Background Tracking Restricted"` nag; `ENABLED` runs Android ForegroundService + rationale/battery setup). Unit/UI tests and Kotlin compilation verified; OEM background kill behavior requires physical Android verification. |
| 10 | UI Polish, Security Hygiene & Release Build | `IMPLEMENTED AND VERIFIED` | `tsc --noEmit` (`0` errors), Jest (`28/28` suites, `143/143` tests), Maven (`52/52` tests), Gradle `SyncConfigPreferencesTest` (`4/4` tests), Android release APK (`111.86 MB`), and Expo Web export (`1,002` modules) all succeeded after the last code edit. |

---

## 2. Environment & Architecture Audit Findings

- **Frontend Stack:** React Native `0.88.2`, Expo `~58.1.2`, `@expo/vector-icons ^15.0.2`, `react-native-maps 1.29.11`, `leaflet ^1.9.4`, `react-native-web ^0.21.4`.
- **Backend Stack:** Spring Boot `3.5.0` (Java 21 compile target), Flyway `V1`–`V13`, H2 PostgreSQL-mode (`jdbc:h2:file:./data/findmycrew` in `dev`, PostgreSQL in `prod`), JWT + STOMP WebSocket + REST (`/api/**`).
- **Environment Variable Hygiene:**
  - `.env` sets `EXPO_PUBLIC_ANDROID_EMULATOR_API_BASE_URL` and `EXPO_PUBLIC_ANDROID_PHYSICAL_API_BASE_URL` (no `GOOGLE_MAPS_ANDROID_API_KEY` set -> Android builds use `AndroidTileMapView` / `FindMyCrewTileMapViewManager` with bundled Leaflet HiDPI tiles, while native `MapView` path remains ready whenever `GOOGLE_MAPS_ANDROID_API_KEY` is configured).
  - `application-dev.yml` sets `app.demo.enabled: ${DEMO_AUTH_ENABLED:false}`; live health check confirmed `"demoEnabled": false`.
  - `.env.example` & `app.config.ts` now document optional `EXPO_PUBLIC_ANDROID_APK_URL` and `EXPO_PUBLIC_PLAY_STORE_URL` for the Web Android installation prompt.

---

## 3. Profile Tab Photo Avatar

- **Implementation:** Updated [MainTabsNavigator.tsx](file:///d:/FindMyCrew/src/navigation/MainTabsNavigator.tsx) to read `useAuth().user` and render `<Avatar testID="profile-tab-avatar" size={25} ... />` inside `ProfileTab`'s `tabBarIcon`.
- **Behavior:**
  - Uses `user?.profileImageUrl` resolved through `resolveMediaUrl`.
  - Displays circular border ring (`focused ? colors.accentPrimary : colors.borderStrong`) consistent with Instagram-style bottom bar affordances.
  - Updated [Avatar.tsx](file:///d:/FindMyCrew/src/components/common/Avatar.tsx) with `resizeMode="cover"`, `innerSize = Math.max(12, size - borderWidth * 2)`, scaled small-circle initials font sizing, image error fallback back to initials + color, and `testID` passthrough.

---

## 4. App Icons & Bottom Navigation Consistency

- Replaced the generic `Ionicons` `people` icon on `RoomsTab` in [MainTabsNavigator.tsx](file:///d:/FindMyCrew/src/navigation/MainTabsNavigator.tsx) with `MaterialCommunityIcons` `account-group` / `account-group-outline` (3-member group silhouette matching outline/filled tab stroke weight).
- Confirmed consistent `Ionicons` vector tabs across `HomeTab` (`home` / `home-outline`), `ChatTab` (`chatbubble` / `chatbubble-outline` preserving `bottom-nav-chat-badge`), `MapTab` (`map` / `map-outline`), and `ProfileTab` circular `Avatar`.
- Verified zero Unicode surrogate-pair emojis across `src/**/*.tsx`.

---

## 5. Web App Android Installation Banner

- **Created:** [WebAppInstallBanner.tsx](file:///d:/FindMyCrew/src/components/common/WebAppInstallBanner.tsx) and exported via [src/components/common/index.ts](file:///d:/FindMyCrew/src/components/common/index.ts).
- **Mounted:** Inside `webPhoneShell` above `{navigatorContent}` in [RootNavigator.tsx](file:///d:/FindMyCrew/src/navigation/RootNavigator.tsx) strictly when `Platform.OS === 'web'`, inside a flex column so it never overlays headers or action buttons.
- **Configuration & Honesty:** Resolves `EXPO_PUBLIC_ANDROID_APK_URL` / `EXPO_PUBLIC_PLAY_STORE_URL` from env or `Constants.expoConfig?.extra?.androidDownload`. Never fabricates a Google Play URL when unset; tapping `"Install Android App"` without a configured URL displays `"Android APK download URL is not configured for this environment yet."` inline.
- **Dismissal:** `"Maybe Later"` hides for the current session; `"X"` persists dismissal under `localStorage` key `'findmycrew_web_install_banner_dismissed'`.
- **Live Browser Check:** Verified via Playwright/browser subagent on `http://localhost:8085` (`390x844`) — banner rendered above headers (`y=10..99.2`), inline unconfigured message appeared on CTA click, and `"Maybe Later"` hid cleanly.

---

## 6. Genuine Accounts Only & Simplified Invitation UI

- **Database Cleanup (`D:\FindMyCrew\backend\data\findmycrew.mv.db`):**
  - Created backup (archived in conversation scratch `findmycrew.backup.mv.db`).
  - Executed transactional FK-ordered cleanup removing **26 automated test users** (`@findmycrew.test`, `@example.com`, `e2e_*@findmycrew.app`) and **7 test rooms** created by those accounts (`Target Sync Verify`, `Image Compression Crew`, `E2E Visual Crew`, `Live Img Room ...`, `Live Verify Crew ...`, `E2E Verify Crew ...`).
  - Verified **4 genuine accounts** (`Anil Kumar`, `Nikhil Sai` x2, `Deepika`) and **1 genuine room** (`Trail`, code `756X-GRA4`) remain intact.
- **Backend Discovery Safeguard:** Updated [UserService.java](file:///d:/FindMyCrew/backend/src/main/java/com/findmycrew/service/UserService.java#L60-L95) (`isDiscoverableRealAccount`) so non-test runtimes (`!test` profile) exclude `@findmycrew.test`, `@example.com`, `e2e_*@findmycrew.app`, and `demoProperties.getEmail()` whenever `!demoProperties.isEnabled()`.
- **Simplified Invitation UI:**
  - Updated [InviteFriendsScreen.tsx](file:///d:/FindMyCrew/src/screens/Rooms/InviteFriendsScreen.tsx): removed `"Generate New Code"`, `"Max uses for new code:"` (`Unlimited`, `5 uses`, `1 use`), redundant `"Active Invitation"` list rows, and QR modal duplication. Kept 1 clean `ACTIVE ROOM INVITE` card (`room.inviteCode`), expiry line, `Copy Code`, `Share Link`, `InviteQrCodeCard`, and registered-friend search/direct invite.
  - Updated [RoomDetailsScreen.tsx](file:///d:/FindMyCrew/src/screens/Rooms/RoomDetailsScreen.tsx): removed `"Regenerate Invite Code"` action and confirmation modal from the Room Settings sheet while retaining `Share Invitation Link`, `Leave Room`, and `Delete Room (Admin)`.

---

## 7. Group Chat Scroll Stability & Persistence Fix

- **Root Causes in [RoomChatScreen.tsx](file:///d:/FindMyCrew/src/screens/Chat/RoomChatScreen.tsx):**
  1. Date separator keys used `date-${dateKey}-${index}` — prepending older history shifted every date row's index and remounted rows under `maintainVisibleContentPosition`.
  2. `pendingRestorePosRef` was not cancelled on `onScrollBeginDrag`, and `restoreSavedReadingOffset()` returned early forever when `saved.scrollOffset > contentHeightRef.current`, allowing async `onContentSizeChange` events to snap user scrolling backward.
  3. `RefreshControl` used `refreshing={topRefreshing || isLoadingMore}`, activating the blocking Android pull-to-refresh spinner during automatic scroll-to-top pagination, while `handleScroll` could re-trigger `handleLoadOlder()` without a cooldown.
- **Fixes Applied:**
  - Switched date separators to deterministic `seenDateKeys`-guarded keys (`date-${dateKey}`).
  - Added `restoreDeadlineAtRef` (`1400ms`), clamped target offset bounds, prioritized stable message ID/seq anchors, and cancelled `pendingRestorePosRef` + `programmaticRestoreUntilRef` immediately inside `onScrollBeginDrag`.
  - Changed `RefreshControl` to `refreshing={topRefreshing}` and added `hasUserInteractedScrollRef` + `topAutoLoadCooldownUntilRef` (`1200ms`) guards on auto-load-older.
  - Increased `visibleRange` throttle step from `1` to `3` to cut unnecessary cell re-renders during fast scrolling.

---

## 8. Expandable Map Quick Actions Before Set Target

- Updated [LiveMapScreen.tsx](file:///d:/FindMyCrew/src/screens/Map/LiveMapScreen.tsx):
  - Replaced the standalone `grid-outline` canvas fallback toggle after `Set Target` with `testID="map-quick-actions-toggle"` positioned cleanly **before** `Set Target`.
  - Tapping expands/collapses secondary quick actions (`Sharing Live • Stop` / `Start Sharing`, `Crew Chat`, or `Create Room` / `Join Room`) with `LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut)` while leaving `Set Target` (`map-set-destination-btn`) non-duplicated and map camera state untouched.

---

## 9. Google Maps-Like Gestures & Compass

- **[InteractiveMap.native.tsx](file:///d:/FindMyCrew/src/components/map/InteractiveMap.native.tsx):**
  - Enabled explicit `scrollEnabled`, `zoomEnabled`, `rotateEnabled`, `pitchEnabled`, `moveOnMarkerPress={false}` on `MapView`.
  - Kept `mapPadding` constant (`{ top: 108, right: 12, bottom: 112, left: 12 }`) instead of shifting camera on bottom-sheet resize.
  - Preserved heading/bearing & pitch during `zoomIn`, `zoomOut`, `recenterToUser`, and `focusOnLocation` via `getCamera()` / `animateCamera()`.
  - Added `onCompassChange` updates and `resetNorth()` / `followLocation()`.
- **[FindMyCrewTileMapViewManager.kt](file:///d:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/map/FindMyCrewTileMapViewManager.kt), [AndroidTileMapView.tsx](file:///d:/FindMyCrew/src/components/map/AndroidTileMapView.tsx) & [index.html](file:///d:/FindMyCrew/android/app/src/main/assets/map/index.html):**
  - Intercepted `ACTION_POINTER_DOWN` so Android WebView never loses two-finger gestures to parent responders.
  - Implemented `#map-viewport` + `220vmax` centered `#map-stage` supporting smooth 2-finger pinch zoom (`zoomSnap: 0.1`), 2-finger rotation (`bearing`), 2-finger vertical tilt (`0°`–`55°` pitch), bearing-compensated single-finger panning, CSS counter-rotation (`--fmc-counter-rot`) keeping crew markers & labels upright, viewport-aware `fitPoints` bounds math, `compassChange` native bridge events, `resetNorth`, and `followLocation`.
- **[InteractiveMap.tsx](file:///d:/FindMyCrew/src/components/map/InteractiveMap.tsx) & [InteractiveMapCanvas.tsx](file:///d:/FindMyCrew/src/components/map/InteractiveMapCanvas.tsx):**
  - Normalized Web `autoFit` signature to `${roomKey}:${destSig}` so member count/GPS ticks never reset zoom/pan, and added `resetNorth` / `followLocation`.
- **[MapControls.tsx](file:///d:/FindMyCrew/src/components/map/MapControls.tsx) & [LiveMapScreen.tsx](file:///d:/FindMyCrew/src/screens/Map/LiveMapScreen.tsx):**
  - Added dynamic Compass button (`testID="map-compass-btn"`) visible whenever rotated (`|bearing| > 1.5°`) or tilted (`|pitch| > 2°`), rotating dynamically with `-bearingDegrees` and resetting north/pitch on tap.

---

## 10. Full-Screen Real Turn-by-Turn Navigation

- **Backend Routing Steps:**
  - Created [NavigationStepDto.java](file:///d:/FindMyCrew/backend/src/main/java/com/findmycrew/dto/NavigationStepDto.java) and updated [DirectionsRouteDto.java](file:///d:/FindMyCrew/backend/src/main/java/com/findmycrew/dto/DirectionsRouteDto.java) (preserving 10-arg constructor compatibility).
  - Updated [DirectionsService.java](file:///d:/FindMyCrew/backend/src/main/java/com/findmycrew/service/DirectionsService.java) to request `&steps=true` on OSRM and parse both OSRM `legs[].steps[]` and Google Directions `legs[].steps[]` into humanized `NavigationStepDto` records.
- **Frontend Routing & Navigation Engine:**
  - Updated [location.ts](file:///d:/FindMyCrew/src/types/location.ts) (`NavigationStep`) and [placesAndDirectionsService.ts](file:///d:/FindMyCrew/src/services/map/placesAndDirectionsService.ts) to request `&steps=true` and normalize backend/Google/OSRM step arrays.
  - Created [navigationEngine.ts](file:///d:/FindMyCrew/src/utils/navigationEngine.ts) computing polyline projection distance, step progression, humanized distance prompts (`"In 120 m, turn right onto ..."`), remaining distance & dynamic ETA, maneuver icons, arrival detection (`<= 30 m`), and GPS-accuracy-filtered (`<= 45 m`), consecutive (`>= 2`), cooldown-throttled (`>= 12 s`) off-route recalculation (`> 55 m`).
- **Full-Screen HUD:** Created [TurnByTurnNavigationOverlay.tsx](file:///d:/FindMyCrew/src/components/map/TurnByTurnNavigationOverlay.tsx) and wired `map-start-navigation-btn` (`Start`) + camera-follow + `Exit` inside [LiveMapScreen.tsx](file:///d:/FindMyCrew/src/screens/Map/LiveMapScreen.tsx).
- **Explicit Provider Limitation:** FindMyCrew does not embed the paid proprietary Google Navigation SDK or synthesized TTS voice guidance; turn-by-turn guidance renders visual maneuver cards and live GPS progress strictly from real OSRM (`&steps=true`) / Google Directions REST route geometry and steps.

---

## 11. User-Controlled Background Live Tracking

- **Created:** [backgroundTrackingStorage.ts](file:///d:/FindMyCrew/src/services/storage/backgroundTrackingStorage.ts) persisting user preference `backgroundTrackingEnabled` (default `false` — foreground-only until explicitly enabled).
- **Context Lifecycle:** Updated [LiveSyncContext.tsx](file:///d:/FindMyCrew/src/context/LiveSyncContext.tsx) with `backgroundTrackingEnabled` and `setBackgroundTrackingEnabled(boolean)`:
  - When `DISABLED` (`false`): live sharing works cleanly while FindMyCrew is open; Android `LocationTrackingForegroundService` is stopped and not started on toggle/launch.
  - When `ENABLED` (`true`): ensures notification permission, requests Android `"Allow all the time"` background permission, and starts `LocationTrackingForegroundService` + offline WorkManager sync while sharing is ON.
- **UI & Banner Controls:**
  - Updated [BackgroundOfflineStatusRows.tsx](file:///d:/FindMyCrew/src/components/settings/BackgroundOfflineStatusRows.tsx) (shared cleanly by both Settings and Profile Preferences) with `testID="background-tracking-toggle-switch"`, `ENABLED` / `DISABLED` status badge, and conditional permission/optional battery guidance only when enabled.
  - Updated [LiveMapScreen.tsx](file:///d:/FindMyCrew/src/screens/Map/LiveMapScreen.tsx) to suppress `"Background Tracking Restricted"` whenever `backgroundTrackingEnabled === false`, replacing the enabled incomplete-setup prompt with calm actionable `"Background Tracking Setup Needed"`.
- **Android OS Platform Constraints:** Android OS force-stop from System App Info, device reboot without unlock/autostart permission on strict OEM ROMs (Xiaomi MIUI, Oppo ColorOS, Vivo Funtouch), or user-denied `"Allow all the time"` location permission can still halt background processes independently of app logic.

---

## 12. Modified & Created Files Inventory

- **Created:**
  - `FINDMYCREW_IMPLEMENTATION_PLAN.md`
  - `FINDMYCREW_PRODUCTION_READINESS_AND_IMPLEMENTATION_REPORT.md`
  - `src/components/common/WebAppInstallBanner.tsx`
  - `src/utils/navigationEngine.ts`
  - `src/components/map/TurnByTurnNavigationOverlay.tsx`
  - `src/services/storage/backgroundTrackingStorage.ts`
  - `src/__tests__/productionImprovements.test.tsx`
  - `backend/src/main/java/com/findmycrew/dto/NavigationStepDto.java`
  - `backend/src/test/java/com/findmycrew/service/ProductionImprovementsTest.java`
- **Modified:**
  - `.env.example`, `app.config.ts`
  - `src/navigation/MainTabsNavigator.tsx`, `src/navigation/RootNavigator.tsx`
  - `src/components/common/Avatar.tsx`, `src/components/common/index.ts`
  - `src/screens/Rooms/InviteFriendsScreen.tsx`, `src/screens/Rooms/RoomDetailsScreen.tsx`
  - `src/screens/Chat/RoomChatScreen.tsx`
  - `src/components/map/InteractiveMap.types.ts`, `src/components/map/InteractiveMap.native.tsx`, `src/components/map/InteractiveMap.tsx`, `src/components/map/InteractiveMapCanvas.tsx`, `src/components/map/AndroidTileMapView.tsx`, `src/components/map/MapControls.tsx`, `src/components/map/index.ts`
  - `src/screens/Map/LiveMapScreen.tsx`
  - `src/types/location.ts`, `src/services/map/placesAndDirectionsService.ts`, `src/services/index.ts`, `src/utils/index.ts`
  - `src/context/LiveSyncContext.tsx`, `src/components/settings/BackgroundOfflineStatusRows.tsx`
  - `android/app/src/main/java/com/findmycrew/app/map/FindMyCrewTileMapViewManager.kt`, `android/app/src/main/assets/map/index.html`
  - `backend/src/main/java/com/findmycrew/dto/DirectionsRouteDto.java`, `backend/src/main/java/com/findmycrew/service/DirectionsService.java`, `backend/src/main/java/com/findmycrew/service/UserService.java`
  - `backend/data/findmycrew.mv.db` (cleanup of 26 synthetic test accounts + 7 synthetic rooms; pre-cleanup backup saved in conversation scratch)
  - Updated existing test expectations in `src/__tests__/appFlows.test.tsx`, `src/__tests__/singleDeviceInviteAndRoutes.test.tsx`, `src/__tests__/securityNotificationsPhase8.test.tsx`, `src/__tests__/finalPhysicalDeviceFixes.test.tsx`, `src/__tests__/backgroundOfflinePhase7.test.tsx`

---

## 13. Automated Test, Build & Runtime Verification Ledger

All checks below ran cleanly after the final source edit:

1. **TypeScript Typecheck (`npx tsc --noEmit`):**
   - Result: `TSC_EXIT=0` (`0` errors).
2. **Frontend Jest Suite (`npx jest --runInBand --watchAll=false`):**
   - Result: `JEST_EXIT=0` — **28 passed / 28 suites, 143 passed / 143 tests, 0 failures, 0 skipped** (`43.298 s`).
3. **Backend Maven Suite (`cd D:\FindMyCrew\backend ; mvn clean test -B`):**
   - Result: `MVN_EXIT=0` (`BUILD SUCCESS` in `01:47 min`) — **52 tests run, 0 failures, 0 errors, 0 skipped**.
4. **Android Gradle Unit Tests & Release APK (`cd D:\FindMyCrew\android ; .\gradlew.bat :app:testDebugUnitTest :app:assembleRelease --no-daemon`):**
   - Result: `GRADLE_EXIT=0` (`BUILD SUCCESSFUL` in `6m 35s`).
   - Android Unit Tests (`SyncConfigPreferencesTest`): **4 tests, 0 failures, 0 skipped**.
   - Built APK: [app-release.apk](file:///d:/FindMyCrew/android/app/build/outputs/apk/release/app-release.apk) (`111,859,322` bytes; verified `assets/index.android.bundle` `3,337,632` bytes and `assets/map/index.html` `29,942` bytes bundled inside ZIP).
5. **Expo Web Production Export (`npx expo export --platform web --output-dir .../scratch/web-dist`):**
   - Result: `WEB_EXPORT_EXIT=0` — bundled **1,002 modules** (`37` output files, `7,444,184` total bytes).
6. **Live Backend & Browser Verification:**
   - Spring Boot running on port `8080` (`GET http://127.0.0.1:8080/api/health` returned `200 OK`, `"status":"UP"`, `"demoEnabled":false`, `"database":{"connected":true,"product":"H2","version":"2.3.232 (2024-08-11)"}`).
   - Chromium headless/mobile-viewport check (`http://localhost:8085`, `390x844`): verified `WebAppInstallBanner`, unconfigured download notice, `"Maybe Later"` dismissal, clean Login screen without `"Use Demo Account"`, zero session console/network errors (`BROWSER_HOST_FACTS` verified). Temporary port `8085` Expo server was stopped cleanly after inspection.

---

## 14. Remaining Manual Physical-Device Checklist

- **ADB Status During Session:** `adb devices` reported `0` attached physical Android devices; therefore physical on-device execution is `IMPLEMENTED, DEVICE VERIFICATION PENDING` and not claimed as hardware-tested.
- **Recommended Physical Checks Once Phone Connected (`adb install -r android/app/build/outputs/apk/release/app-release.apk`):**
  1. Open **Profile** tab and verify live circular user avatar rendering + image upload refresh.
  2. Open **Rooms -> Invite Friends** and confirm clean single active code card (`Copy Code` / `Share Link` / QR) and genuine registered friend search only.
  3. Open **Group Chat**, scroll rapidly through older messages, pull down to paginate history, drag mid-restore, and send messages with keyboard open.
  4. On **Map**, collapse/expand Quick Actions pill before `Set Target`, test two-finger pinch/rotate/tilt + north reset via Compass button, launch `Start` Turn-by-Turn Navigation on a road route, walk/drive slightly to observe step distance & ETA updates, and tap `Exit`.
  5. Toggle **Settings -> Background Tracking** between `DISABLED` (confirm foreground-only without persistent restriction alert) and `ENABLED` (confirm Android notification + background sync).
