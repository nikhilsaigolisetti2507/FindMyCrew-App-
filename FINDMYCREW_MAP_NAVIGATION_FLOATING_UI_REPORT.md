# FindMyCrew — Map Gesture Fixes, Google-Style Navigation & Instagram Floating Bottom Navigation Report

**Date:** 2026-12-17  
**Workspace:** `D:\FindMyCrew`  
**Pre-Edit Diagnosis:** [FINDMYCREW_MAP_GESTURE_NAVIGATION_ANALYSIS.md](file:///d:/FindMyCrew/FINDMYCREW_MAP_GESTURE_NAVIGATION_ANALYSIS.md)

---

## 1. Root Causes Identified

### A. Map Rotation Fluctuation, Pinch Blinking & Camera Locks
1. **Runtime Map Stack Active on Android Release Builds:** Because `.env` does not configure `GOOGLE_MAPS_ANDROID_API_KEY`, Android selects `AndroidTileMapView` -> `FindMyCrewTileMapViewManager.kt` (`FindMyCrewMapWebView`) -> `android/app/src/main/assets/map/index.html` (`Leaflet 1.9.4` + Google HiDPI tiles `mt{s}.google.com` with ArcGIS/OSM fallback). `InteractiveMap.native.tsx` (`react-native-maps`) serves builds configured with a Google Maps API key.
2. **Pinch-Zoom Blinking & Temporarily Blank Frames:**
   - Calling `map.setZoomAround` on every touchmove while `updateWhenZooming` was enabled caused Leaflet `L.GridLayer` to run `_pruneTiles()` across zoom boundaries before newly fetched tiles decoded.
   - Toggling `#map-stage` `will-change` dynamically between `auto` and `transform` forced Chromium GPU layer promotion/demotion flashes on high-DPI displays.
   - `overlayGroup.clearLayers()` destroyed and recreated all route polylines and profile avatar `<img>` markers on zoom changes and GPS ticks.
   - Emitting `tileLoading` on every tile fetch caused continuous React state updates and badge flicker during gestures (replaced with 400 ms debounced loading indicator suppressed during active pinch gestures).
   - In Google Maps SDK mode (`InteractiveMap.native.tsx`), `DestinationMarkerPin` kept `tracksViewChanges={true}` permanently and `onRegionChangeComplete` updated state on non-cluster pans.
   - `FindMyCrewTileMapViewManager.kt` initialized WebView background color to `#FAF9F6`, creating a bright flash in FindMyCrew's dark theme.
3. **Two-Finger Rotation Fluctuation / ±180° Flips:**
   - Multi-touch handlers indexed `e.touches[0]` and `e.touches[1]` by slot without binding `touch.identifier`, causing ±180° jumps whenever finger indices swapped, and lacked a minimum finger-separation guard (`32 px`) or spike clamp / angular smoothing.
   - Combining CSS 3D `perspective(...) rotateX(...)` and 2D `rotateZ(...)` on the same element distorted coordinate unprojection during simultaneous rotate and zoom.
4. **Camera Fighting User Exploration During Navigation:**
   - `LiveMapScreen` had no `onUserGestureStart` signal from `AndroidTileMapView` / `InteractiveMap`, so manually panning/pinching/rotating never paused `navFollowCameraRef`, and follow commands fought user gestures on the next tick.

### B. Turn-by-Turn Navigation & Live Hardware Routing Fix
1. **OSRM Upcoming Maneuver Mismatch:** In multi-step OSRM responses (`steps[0]` = `depart`), reading `steps[activeStepIdx]` displayed the road already entered instead of the upcoming turn (`steps[activeStepIdx + 1]`) with distance to its maneuver start coordinates.
2. **Stationary / Noisy GPS Heading Spin & Center Framing:** Raw `currentLocation.heading` spun the camera when `speed < 1.2 m/s` or `gpsAccuracyMeters > 35 m`, and `followLocation` centered the marker at `(0.5, 0.5)` instead of bottom-center facing upward.
3. **Live Hardware Finding — Long-Route Timeout + GPS Refinement Abort (`CPH2707` & Backend Logs):**
   - Inspecting the earlier build running live on `CPH2707` (`Koyyalagudem -> Bengaluru`, ~750 km) alongside Spring Boot logs revealed repeated `ClientAbortException` errors on `/api/directions` and `"Calculating your road route..."` spinning beside `Retry route`.
   - Real OSRM latency benchmark for that route measured **`7,543 ms`** (`8,907` coordinates, `77` steps), exceeding the client `/directions` `timeoutMs: 5000` and direct OSRM `7000 ms` timeout, while `LiveMapScreen`'s `useEffect` cleanup (`return () => abortController.abort()`) canceled in-flight route fetches on every routine GPS accuracy tick.

### C. Fixed Bottom Bar
- `MainTabsNavigator.tsx` used a full-width docked bottom tab bar (`height: 64 + insets.bottom`) with text labels underneath icons and no integration with active navigation visibility or keyboard hiding.

---

## 2. Exact Files Modified & Created

### Modified Files
- [android/app/src/main/assets/map/index.html](file:///d:/FindMyCrew/android/app/src/main/assets/map/index.html)
- [android/app/src/main/java/com/findmycrew/app/map/FindMyCrewTileMapViewManager.kt](file:///d:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/map/FindMyCrewTileMapViewManager.kt)
- [src/components/map/AndroidTileMapView.tsx](file:///d:/FindMyCrew/src/components/map/AndroidTileMapView.tsx)
- [src/components/map/InteractiveMap.types.ts](file:///d:/FindMyCrew/src/components/map/InteractiveMap.types.ts)
- [src/components/map/InteractiveMap.native.tsx](file:///d:/FindMyCrew/src/components/map/InteractiveMap.native.tsx)
- [src/components/map/InteractiveMap.tsx](file:///d:/FindMyCrew/src/components/map/InteractiveMap.tsx)
- [src/components/map/TurnByTurnNavigationOverlay.tsx](file:///d:/FindMyCrew/src/components/map/TurnByTurnNavigationOverlay.tsx)
- [src/components/map/MapMemberSheet.tsx](file:///d:/FindMyCrew/src/components/map/MapMemberSheet.tsx)
- [src/screens/Map/LiveMapScreen.tsx](file:///d:/FindMyCrew/src/screens/Map/LiveMapScreen.tsx)
- [src/services/map/placesAndDirectionsService.ts](file:///d:/FindMyCrew/src/services/map/placesAndDirectionsService.ts)
- [backend/src/main/java/com/findmycrew/service/DirectionsService.java](file:///d:/FindMyCrew/backend/src/main/java/com/findmycrew/service/DirectionsService.java)
- [src/utils/navigationEngine.ts](file:///d:/FindMyCrew/src/utils/navigationEngine.ts)
- [src/navigation/MainTabsNavigator.tsx](file:///d:/FindMyCrew/src/navigation/MainTabsNavigator.tsx)
- [src/components/common/ScreenContainer.tsx](file:///d:/FindMyCrew/src/components/common/ScreenContainer.tsx)
- [src/screens/Chat/ChatHomeScreen.tsx](file:///d:/FindMyCrew/src/screens/Chat/ChatHomeScreen.tsx)
- [src/context/index.ts](file:///d:/FindMyCrew/src/context/index.ts)
- [src/hooks/index.ts](file:///d:/FindMyCrew/src/hooks/index.ts)
- [App.tsx](file:///d:/FindMyCrew/App.tsx)
- [src/__tests__/phase9ChatThemeNav.test.tsx](file:///d:/FindMyCrew/src/__tests__/phase9ChatThemeNav.test.tsx)

### Created Files
- [src/context/NavigationUiContext.tsx](file:///d:/FindMyCrew/src/context/NavigationUiContext.tsx)
- [src/__tests__/mapNavigationAndFloatingNav.test.tsx](file:///d:/FindMyCrew/src/__tests__/mapNavigationAndFloatingNav.test.tsx)
- [FINDMYCREW_MAP_GESTURE_NAVIGATION_ANALYSIS.md](file:///d:/FindMyCrew/FINDMYCREW_MAP_GESTURE_NAVIGATION_ANALYSIS.md)
- [FINDMYCREW_MAP_NAVIGATION_FLOATING_UI_REPORT.md](file:///d:/FindMyCrew/FINDMYCREW_MAP_NAVIGATION_FLOATING_UI_REPORT.md)

---

## 3. Summary of Implemented Fixes

### Map SDK, Gestures & Tile Rendering Fixes
- **Chromium Tile Retention (`index.html`):** Overrode `_pruneTiles` on tile layers so loaded tiles are never evicted while `isPinchingGesture` is active, combined with `updateWhenZooming: false`, `updateWhenIdle: true`, `keepBuffer: 4`, and `fadeAnimation: false`.
- **Stable GPU Layering (`index.html`, `FindMyCrewTileMapViewManager.kt`):** Separated `#map-tilt` (3D tilt transform) from `#map-stage` (`will-change: transform`, pure 2D translate/scale/rotateZ), initialized WebView background to `#161719`, and debounced `tileLoading` events (`400 ms`) while suppressing them during active pinch gestures.
- **Incremental Overlays (`index.html`, `InteractiveMap.native.tsx`):** Replaced `overlayGroup.clearLayers()` with `syncOverlays()` reusing accuracy ring, route polylines, and `memberMarkersById` avatar DOM elements; added `GeoAnchoredDestinationMarker` (`tracksViewChanges` disabled after `380 ms` capture) and zoom-bucket throttling on native `MapView`.
- **Identifier-Locked Pinch/Rotate & Gesture Pause (`index.html`, `LiveMapScreen.tsx`):** Bound `touch0Id` / `touch1Id` (`touch.identifier`), enforced `m.dist >= 32 px` before reading `atan2`, rejected `>= 35°` spikes, smoothed angular deltas, committed GPU pinch transforms cleanly (`startZoom + Math.log2(ratio)`), and wired `onUserGestureStart` -> `handleUserMapGestureStart` to pause auto-follow during manual explore.

### Google Maps Style Navigation & Long-Route Resilience
- Triggered only on pressing **Start** (`handleStartNavigation`), requesting a fresh high-accuracy GPS refinement if fix age `> 8000 ms` or `accuracy > 60 m`.
- Updated `navigationEngine.ts` (`normalizeAngleDeltaDegrees`, `smoothHeadingDegrees`, `computeLookAheadRouteBearing`) to preview upcoming OSRM turns (`effectiveSteps[activeStepIdx + 1]` when `steps[0]` is `depart`), filter out compass spin when `speed < 1.2 m/s` or `accuracy > 35 m`, and apply 4° deadband + angular wraparound smoothing.
- Shifted `followLocation` camera targets forward along travel heading (~20% viewport height in `index.html`, ~80 m on native, ~75 m on web) with `zoom: 17.5` and `pitch: 40–42` so the user sits near bottom-center looking down the road ahead.
- Updated `TurnByTurnNavigationOverlay.tsx` with **Resume Follow**, in-nav **Compass Reset** (`nav-compass-reset-btn`), live ETA/distance/mode, multi-route selection, off-route recalculation, and **Exit** (voice TTS omitted honestly as no speech dependency is installed).
- Raised routing timeouts (`16000 ms` client `/directions` + `14 s` Spring Boot `DirectionsService` + `15000 ms` direct OSRM fallback) and replaced eager cleanup aborting in `LiveMapScreen.tsx` with `activeRouteAbortRef` so routine GPS refinements (`<= 35 m`) do not abort active route requests.

### Instagram-Style Floating Bottom Navigation
- Rebuilt `MainTabsNavigator.tsx` with `FloatingPillTabBar`:
  - Centered floating pill (`radius.full`, `height: 60`, `width: min(344, max(264, windowWidth - 32))`) above `max(insets.bottom, 12)`.
  - Uses FindMyCrew's elevated glass surface (`colors.backgroundGlass`), border (`borderStrong` dark / `borderSubtle` light), shadow/elevation, and 5 icon-only accessible tabs (`Home`, `Rooms`, `Chat` with unread badge `bottom-nav-chat-badge`, `Map`, `Profile` with real DB profile photo / initials `Avatar` `profile-tab-avatar`).
  - Active indicator uses subtle capsule highlight + `4 px` orange accent dot (`colors.accentOrange`).
  - Automatically hides when `isFullScreenNavigation` (`NavigationUiContext`) or the soft keyboard is visible (`Keyboard.addListener`).
  - Added bottom clearance (`paddingBottom: 112` in `ScreenContainer.tsx` and `ChatHomeScreen.tsx`, `floatingNavClearance = max(insets.bottom, 10) + 74` in `LiveMapScreen.tsx` & `MapMemberSheet.tsx`).

---

## 4. Automated Test & Build Verification (Observed Results After Final Edit)

| Check | Command | Observed Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | **Passed** (0 errors) |
| Frontend Unit & UI Tests | `npm test -- --watchAll=false` | **30 passed / 30 suites, 157 passed / 157 tests, 0 failed, 0 skipped** (includes [mapNavigationAndFloatingNav.test.tsx](file:///d:/FindMyCrew/src/__tests__/mapNavigationAndFloatingNav.test.tsx), [phase9ChatThemeNav.test.tsx](file:///d:/FindMyCrew/src/__tests__/phase9ChatThemeNav.test.tsx), [physicalDeviceSixIssues.test.tsx](file:///d:/FindMyCrew/src/__tests__/physicalDeviceSixIssues.test.tsx), [productionImprovements.test.tsx](file:///d:/FindMyCrew/src/__tests__/productionImprovements.test.tsx), [webInstallMapChatFinalFix.test.tsx](file:///d:/FindMyCrew/src/__tests__/webInstallMapChatFinalFix.test.tsx)) |
| Android Unit Tests | `.\gradlew.bat :app:testDebugUnitTest --no-daemon` | **Passed** (`SyncConfigPreferencesTest`: 6 tests, 0 failures, 0 skipped; `BUILD SUCCESSFUL`) |
| Backend Tests | `mvn test -B` | **Passed** (`Tests run: 56, Failures: 0, Errors: 0, Skipped: 0`; `BUILD SUCCESS`) |
| Expo Web Export | `npx expo export -p web` | **Passed** (`1005` modules bundled cleanly; temp directory removed) |
| Signed Android Release APK | `.\gradlew.bat :app:assembleRelease --no-daemon` | **Passed** (`BUILD SUCCESSFUL in 1m 43s`, `111,896,550 bytes` at [app-release.apk](file:///d:/FindMyCrew/android/app/build/outputs/apk/release/app-release.apk), copied to [FindMyCrew.apk](file:///d:/FindMyCrew/backend/releases/FindMyCrew.apk)) |
| LAN Backend Runtime & APK Endpoint | `Invoke-RestMethod http://192.168.55.105:8080/api/health` & `/api/app/download/android/info` | **HTTP 200** (`"status":"UP"`, `"sizeBytes":111896550`) |

---

## 5. Physical Android Device Verification Status (`CPH2707`)

1. **Observed on Earlier Release Build (`111,896,250` bytes, `lastUpdateTime=2026-12-17 22:07:09`):**
   - `CPH2707` (`3C15AW004BP00000`) rendered `LiveMapScreen` over LAN against `192.168.55.105:8080`.
   - Visual screenshot confirmed crisp Google Satellite imagery, current user avatar marker (`You (GPS)`), centered Instagram-style floating bottom pill (`Home`, `Rooms`, `Chat`, active `Map` with orange dot, `Profile` photo), and non-overlapping `MapMemberSheet` (`Trail · 1 of 4 sharing live · Crew (4)`) above the pill.
   - Observed long-route loading spinner issue (`Koyyalagudem -> Bengaluru`), diagnosed from backend logs + OSRM timing (`7,543 ms`), fixed, unit-tested, and rebuilt into `111,896,550` byte APK.
2. **Updated Build Install Blocked Behind Screen Lock / ColorOS Security Prompt:**
   - Installing the rebuilt `111,896,550` byte APK via `adb -s 3C15AW004BP00000 install -r` was held at `com.oplus.stdsp/.extappdetail.model.scan.ui.InstallGuideActivity` behind `NotificationShade` (phone locked), so live gesture/turn-by-turn runtime interaction on the updated `111,896,550` byte APK has **not** yet been completed on hardware.

---

## 6. Next Actions for Final Hardware Pass on `CPH2707`
1. Unlock `CPH2707` and either approve ColorOS USB installation (`adb -s 3C15AW004BP00000 install -r D:\FindMyCrew\android\app\build\outputs\apk\release\app-release.apk`) or install [FindMyCrew.apk](file:///d:/FindMyCrew/backend/releases/FindMyCrew.apk) via `http://192.168.55.105:8080/api/app/download/android`.
2. Re-open `MapTab` for the `Bengaluru` destination and confirm the `~7.5s` OSRM road route completes without spinning/aborting and enables the **Start** navigation button.
3. Verify two-finger pinch zoom, rotation without blinking/flips, heading-up navigation orientation, **Resume Follow**, **Compass Reset**, **Exit**, and floating bottom pill visibility on the physical screen.
