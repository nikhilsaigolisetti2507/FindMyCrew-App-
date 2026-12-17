# FindMyCrew — Map Gestures, Google-Style Navigation & Floating Bottom Navigation Root-Cause Analysis

**Date:** 2026-12-17  
**Workspace:** `D:\FindMyCrew`  
**Target Physical Test Device Detected on ADB:** `CPH2707` (`CPH2707IN`, serial `3C15AW004BP00000`, `1272x2800`, `560 dpi`)

---

## 1. Current Map SDK & Runtime Selection

1. **Dependencies (`package.json`):**
   - `react-native-maps`: `1.29.11` (`PROVIDER_GOOGLE`)
   - `leaflet`: `1.9.4` (bundled WebView assets for Android when `GOOGLE_MAPS_ANDROID_API_KEY` is unset, plus Web Leaflet fallback)
   - `react-native`: `0.88.2`, `expo`: `~58.1.2`, `@react-navigation/bottom-tabs`: `^7.22.1`
2. **Active Android Path (`InteractiveMap.native.tsx`, `.env`, `app.config.ts`):**
   - `.env` currently does **not** set `GOOGLE_MAPS_ANDROID_API_KEY`, so `Constants.expoConfig?.extra?.googleMaps?.hasAndroidApiKey` evaluates to `false`.
   - As a result, `InteractiveMap.native.tsx` selects `useAndroidTileMap = true`, rendering `AndroidTileMapView.tsx` -> native Kotlin `FindMyCrewTileMapViewManager.kt` (`FindMyCrewMapWebView`) -> `android/app/src/main/assets/map/index.html` (`Leaflet 1.9.4` in Chromium WebView with Google `scale=2` HiDPI satellite/normal tiles & ArcGIS/OSM fallback).
   - When `GOOGLE_MAPS_ANDROID_API_KEY` is configured at build time, `InteractiveMap.native.tsx` uses `react-native-maps` `<MapView provider={PROVIDER_GOOGLE}>`.

---

## 2. Camera Update Architecture

1. **User State -> React (`LiveMapScreen.tsx` -> `InteractiveMap.native.tsx` -> `AndroidTileMapView.tsx`):**
   - `LiveMapScreen` holds `mapRef: InteractiveMapHandle`, `compassState`, `navigationActive`, `navStepIndex`, `navFollowCameraRef`, `selectedUserId`, `sheetHeight`, and `routesByMemberKey`.
   - `AndroidTileMapView` serializes props into `mapStateJson` (`markers`, `currentUser`, `destination`, `routes`, `mapType`, `autoFitSig`, `selectedUserId`) and sends camera actions asynchronously via `cameraCommandJson` (`zoomIn`, `zoomOut`, `focusLocation`, `followLocation`, `resetNorth`, `fitAll`).
   - Native Android (`FindMyCrewTileMapViewManager.kt`) calls `view.evaluateJavascript("window.__findmycrewUpdateState(...)")` / `window.__findmycrewRunCommand(...)` on every prop change, while Leaflet posts events back through `AndroidBridge.postEvent(...)` (`mapReady`, `compassChange`, `tileLoading`, `tileWarning`, `selectMember`, `selectCluster`, `selectRoute`, `pressDestination`).

---

## 3. Root Cause of Map Blinking & Temporarily Blank Frames

1. **Leaflet Tile Eviction Mid-Pinch (`android/app/src/main/assets/map/index.html`):**
   - `setupMultiTouchGestures()` calls `map.setZoomAround(anchorContainerPt, targetZoom, { animate: false })` on **every `touchmove` frame** while `tileLayer` options set `updateWhenZooming: true`, `updateWhenIdle: false`, `updateInterval: 150`.
   - In Leaflet `1.9.4` `L.GridLayer`, non-integer zoom updates across `Math.round(zoom)` boundaries update `_tileZoom` and invoke `_updateLevels()` / `_pruneTiles()` every 150ms during active pinch, discarding previously rendered integer-level tile layers **before** the new zoom level tiles finish downloading and decoding over Chromium WebView, causing brief blank/blinking tile frames.
2. **Dynamic GPU Layer Re-Promotion (`index.html` lines 357–368):**
   - Crossing `|bearingDeg| >= 0.25°` or `|pitchDeg| >= 0.25°` dynamically toggles `#map-stage` between `willChange: 'auto'; transform: 'none'` and `willChange: 'transform'; transform: 'rotateZ(...)'`. On `CPH2707`'s `560 dpi` screen (`145vmax` stage ≈ `~1420+ CSS px`, huge Skia backing texture), promoting/demoting a GPU surface mid-gesture causes 1–2 frame Chromium compositor blinks.
3. **Destructive Overlay Clearing (`index.html` `renderOverlays()` line 747):**
   - `renderOverlays()` calls `overlayGroup.clearLayers()` on every `zoomend` AND whenever `mapStateJson` changes (every GPS tick, `tileLoading` toggle, or navigation step/state update), tearing down all `L.polyline` route SVG paths and `L.marker` `<img src="...">` profile avatar DOM nodes and triggering fresh image decode/paint flickers.
4. **Continuous Tile-Loading Pill Thrash (`AndroidTileMapView.tsx` lines 249–250 & `277–284`):**
   - `createHiDpiResilientLayer` emits `tileLoading: true/false` per network tile (`updateLoadingState`) across `AndroidBridge`, triggering React `setIsTilesLoading` state changes and mounting/unmounting overlays continuously while pinching or panning.
5. **Native `MapView` (`InteractiveMap.native.tsx`, Google Maps SDK mode):**
   - `DestinationMarkerPin` sets `tracksViewChanges` permanently `true` (line 719), forcing continuous native bitmap re-captures during camera motion.
   - `onRegionChangeComplete` calls `setRegion(r)` on every pan/zoom even when integer zoom cluster breakpoints didn't change, causing avoidable full React re-renders.

---

## 4. Root Cause of Zoom Fluctuation & Rotation Oscillation

1. **Missing `touch.identifier` Tracking in Multi-Touch (`index.html` lines 451–549):**
   - `touchstart` and `touchmove` read `e.touches[0]` and `e.touches[1]` by array slot without binding `finger0Id` / `finger1Id`. In Android Chromium multi-touch, finger re-ordering or brief contact shifts swap slot 0 and slot 1, inverting `(dx, dy)` -> `(-dx, -dy)` and causing `Math.atan2(dy, dx)` to spike **±180°** instantaneously (violent rotation oscillation).
2. **Small-Span `atan2` Jitter + Non-Affine Perspective Distortion (`index.html` lines 428–439 & 487–533):**
   - No minimum finger separation check (`dist < 32px`) or angular smoothing is applied, so sub-pixel touch digitizer noise rotates the map jitteringly.
   - Whenever 2-finger vertical movement triggers CSS `perspective(1100px) rotateX(pitchDeg)` simultaneously with `rotateZ(bearingDeg)`, `screenMidToStageContainerPoint()` divides `cy` only by `cos(pitchDeg)` instead of accounting for projective foreshortening—making `anchorContainerPt` drift during simultaneous rotate+zoom and causing center/zoom wobble.
3. **`compassChange` React Re-Render Feedback Loop (`index.html` + `LiveMapScreen.tsx`):**
   - `emitCompass()` emits state every 65ms during gestures -> `LiveMapScreen` `setCompassState` re-renders the entire map screen while the user is actively pinching/rotating tiles.

---

## 5. Gesture & Camera Conflicts

1. **Missing User Exploration Interrupt for Navigation Follow (`LiveMapScreen.tsx`):**
   - `navFollowCameraRef` starts `true` on `handleStartNavigation()`, and `useEffect` (lines 989–1015) re-issues `mapRef.current?.followLocation(...)` on EVERY GPS update, accuracy tick, `activeNavState`, or `isCalculatingRoutes` transition.
   - Neither `AndroidTileMapView` nor `InteractiveMap.native` informs `LiveMapScreen` when the user drags/pinches/rotates the map (`onUserGestureStart` / `onPanDrag`), so `navFollowCameraRef.current` **is never set to `false` during manual map exploration**, causing camera commands to fight the user's fingers and snap back.
2. **1-Finger Drag vs 2-Finger Pinch Handoff (`index.html`):**
   - Lifting one finger after a rotation leaves `mode = 'one-rotated'` using manual `map.panBy`, while lifting after a flat pinch leaves Leaflet `Draggable` potentially mid-momentum or abruptly re-enabled.
3. **Auto-Fit Triggers (`InteractiveMap.native.tsx` lines 228–283 & `index.html` lines 905–908):**
   - `destFitSig` includes `routed:${routedMemberIds}`; when a route recalculates or member routes load, `autoFitSig` changes and auto-fits even if navigation follow or manual exploration is active.

---

## 6. Existing Navigation Architecture & Routing Provider Capabilities

1. **Routing Provider (`DirectionsService.java` & `placesAndDirectionsService.ts`):**
   - Primary backend proxy (`/api/directions`) and direct client fallback (`fetchRoadRoutesToDestination`) query Google Directions REST (if key configured) and **OSRM (`router.project-osrm.org` / `routing.openstreetmap.de` with `steps=true&alternatives=3&geometries=geojson`)**.
   - **Real data returned:** Up to 4 real road geometries, `distanceMeters`, `durationSeconds`, and **real maneuver steps** (`maneuverType`, `maneuverModifier`, `streetName`, `instruction`, `startLat`, `startLng`, `endLat`, `endLng`, `distanceMeters`, `durationSeconds`).
2. **Existing Gaps in Turn-by-Turn Engine (`navigationEngine.ts`, `LiveMapScreen.tsx`, `TurnByTurnNavigationOverlay.tsx`):**
   - **Upcoming vs Current Leg Maneuver Mismatch (`navigationEngine.ts` lines 325–350):** In OSRM, `step[i]` carries the road segment traversed *after* `step[i].maneuver` until reaching `step[i+1].maneuver` (at `step[i+1].startLat/startLng`). Showing `step[i]` with distance to `step[i].end` tells the user the turn they *already made* rather than the **upcoming maneuver** `step[i+1]` ("In 300 m, turn right onto ...").
   - **Navigation Camera Centering (`index.html` line 924 & `InteractiveMap.native.tsx` line 450):** `followLocation()` centers the user at `(0.5, 0.5)` screen middle instead of shifting the map center forward along travel bearing so the user marker appears near the **bottom-center** (`~72% Y`) with the road ahead oriented upward.
   - **Heading Noise & Stationary Protection (`navigationEngine.ts` lines 361–369):** Raw `currentLocation.heading` is used unconditionally when `>= 0` even while stationary (`speedMps < 1.0`) or poor accuracy (`> 35m`), and route tangent fallback uses a single raw vertex pair (`bestSegIdx -> bestSegIdx + 1`) without look-ahead smoothing (`25–45m`).
   - **Start Navigation Flow (`LiveMapScreen.tsx` line 1033):** Does not request/verify a fresh high-accuracy GPS fix or warn clearly on weak GPS accuracy before starting, and keeps the full bottom navigation bar visible unless handled cleanly by `MainTabsNavigator`.
   - **Voice Guidance Check:** No TTS/speech package (`expo-speech`, etc.) exists in `package.json`; consistent with strict honesty rules, no fake mute/audio toggle will be fabricated unless real speech synthesis is integrated (we focus on real maneuver HUD, progress, ETA, compass reset, re-center, exit, and alt routes).

---

## 7. Bottom Navigation Architecture (`MainTabsNavigator.tsx`)

- Currently uses standard full-width fixed bottom tab bar (`height: 64 + insets.bottom`, `borderTopWidth: 1`) with visible labels underneath icons (`Home`, `Rooms`, `Chat`, `Map`, `Profile`).
- Tab order & profile integration already exist (`Avatar` with `user.profileImageUrl` and `totalUnreadCount` badge on `ChatTab`).
- Needs conversion into a **floating rounded pill-style navigation bar** (`tabBar={(props) => <FloatingTabBar {...props} />}`):
  - Centered horizontally, elevated above Android bottom safe area, dark elevated theme styling matching FindMyCrew dark palette (and adapting cleanly in light mode via `theme.colors`), icon-only clarity with accessibility labels, subtle active pill indicator, automatic hide during active turn-by-turn navigation and keyboard open, and sufficient bottom padding across `HomeScreen`, `RoomsListScreen`, `ChatHomeScreen`, `ProfileScreen`, `MapMemberSheet`, and `LiveMapScreen` overlays so nothing is occluded.

---

## 8. Components & Files Planned to Modify

1. `android/app/src/main/assets/map/index.html` — Tear-free GPU pinch/zoom preview + non-pruning tile retention, `touch.identifier`-locked rotation + deadband/smoothing + 2D stable stage transforms (no layer-promotion blink), incremental polyline/marker DOM reuse (no `clearLayers()` blink), `userGestureStart` bridge signal, and bottom-center heading-up `followLocation` projection.
2. `android/app/src/main/java/com/findmycrew/app/map/FindMyCrewTileMapViewManager.kt` — Set background `#161719` when dark / `#FAF9F6` light cleanly (or neutral dark surface preventing white flashes) and ensure touch/JS dispatch smoothness.
3. `src/components/map/AndroidTileMapView.tsx` — Remove per-tile loading pill flicker, keep `isMapReady` initial loading state, forward `onUserGestureStart`, stabilize `mapStateJson` equality checks.
4. `src/components/map/InteractiveMap.native.tsx` — Wire `onUserGestureStart` (`onPanDrag` / `onTouchStart`), stop `setRegion` on non-cluster zoom/pan changes, fix `DestinationMarkerPin` `tracksViewChanges={false}` after bitmap capture, offset `followLocation` camera center forward along heading with `pitch: 42`, and suppress auto-fit overrides during navigation or manual exploration.
5. `src/components/map/InteractiveMap.tsx` — Accept optional `onUserGestureStart` cleanly for consistent cross-platform props.
6. `src/utils/navigationEngine.ts` — Fix upcoming OSRM maneuver look-ahead (`steps[legIdx + 1]`), add speed/accuracy gating + route look-ahead tangent heading (`25–45m`), smooth heading wraparound, and clear distance/ETA progress.
7. `src/screens/Map/LiveMapScreen.tsx` & `src/components/map/TurnByTurnNavigationOverlay.tsx` — Pause `navFollowCamera` on `onUserGestureStart` with obvious exploring/Re-center state + Compass reset during navigation, fresh GPS fix + accuracy validation on Start, hide floating tab bar during active navigation (`NavigationUiContext`), and adjust bottom sheet/map control clearance above the floating pill.
8. `src/context/NavigationUiContext.tsx` (or `LiveSyncContext`/shared tiny UI context) + `src/navigation/MainTabsNavigator.tsx` + tab screens (`HomeScreen.tsx`, `RoomsListScreen.tsx`, `ChatHomeScreen.tsx`, `ProfileScreen.tsx`, `MapMemberSheet.tsx`) — Instagram-style floating pill bottom navigation bar + safe clearance + hiding during active navigation/keyboard.
9. Automated regression tests (`src/__tests__/`) covering `MainTabsNavigator` floating bar, `navigationEngine.ts` real OSRM step look-ahead & heading safety, `LiveMapScreen` gesture pause/re-center/start flow, and `index.html` touch/tile retention invariants.

---

## 9. Regression Risks & Mitigations

- **Existing Jest Tests:**
  - `phase9ChatThemeNav.test.tsx` queried `getByText('Chat')` on the old text-labeled tab bar. We will inspect and preserve accessible tab querying (`tab-btn-*`, `accessibilityLabel` `"Chat, tab, 3 of 5"`) and update `phase9ChatThemeNav.test.tsx` cleanly only for removed visual tab labels per explicit prompt spec (*"No unnecessary labels when the design can communicate clearly"*).
  - `productionImprovements.test.tsx` tests `evaluateNavigationProgress` with a 2-step `sampleRoute` (`turn` -> `arrive`), compass auto-hide/reset, and nav Start/Exit overlay; our navigation engine logic explicitly preserves 2-step `[turn, arrive]` fixtures while fixing OSRM `depart -> turn -> turn -> arrive` multi-step look-ahead.
  - `webInstallMapChatFinalFix.test.tsx` checks `index.html` gesture tokens (`zoomSnap: 0`, `maxNativeZoom: 20`, `startZoom + Math.log2(ratio)`, etc.); we will keep continuous pinch math accurate and update any refined strategy test checks consistently.
- **Physical Android Real-World Verification Risk:**
  - Touch events, WebView compositor layers, and GPS heading/location accuracy behave materially differently on real `CPH2707` hardware than in Jest. Mandatory physical APK install + `adb logcat` + interactive testing on `CPH2707` will verify real gesture smoothness, zero blinking, navigation orientation, and floating bottom navigation clearance.
