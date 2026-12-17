# FindMyCrew — Final Fix & Verification Report

**Date:** 2026-12-17  
**Workspace:** `D:\FindMyCrew`  
**Scope:** Web Install Banner + Verified APK Download + About Page (Issue 1), Map Zoom/Rotation/Clarity Stability (Issue 2), and Group Chat Composer / Edge-to-Edge Keyboard / Pagination / WebSocket Deduplication (Issue 3).

---

## 1. Executive Summary

All three reported production issues have been root-cause diagnosed, fixed in source code across the Expo/React Native frontend, Android WebView Leaflet map layer, and Spring Boot backend, covered by automated regression tests, verified live in desktop and mobile browsers, and packaged into a signed Android Release APK (`FindMyCrew.apk`, `111,885,670` bytes).

---

## 2. Issue 1 — Web App Install Prompt, Verified APK Download & About Section

### Root Causes Identified
1. `WebAppInstallBanner.tsx` read/wrote `WEB_INSTALL_DISMISSED_KEY` (`findmycrew_web_install_banner_dismissed`) to `window.localStorage` when closed, permanently suppressing the popup across full browser page reloads, and accepted `EXPO_PUBLIC_PLAY_STORE_URL`.
2. No Spring Boot endpoint existed to safely serve verified release APK metadata or stream `FindMyCrew.apk` with proper headers while blocking debug/build APKs.
3. Only a static version row existed in `SettingsScreen.tsx`, with no dedicated About route/page containing download controls and installation steps.

### Implemented Fixes
- **Backend APK Distribution (`AppDownloadController.java`, `AndroidDownloadInfoDto.java`, `SecurityConfig.java`, YAML configs):**
  - Exposed public `GET /api/app/download/android/info` and `GET`/`HEAD /api/app/download/android` (permitted cleanly in `SecurityConfig.java`).
  - Streams `FindMyCrew.apk` with `Content-Type: application/vnd.android.package-archive`, `Content-Disposition: attachment; filename="FindMyCrew.apk"`, and `Cache-Control: no-store`.
  - Rejects empty/missing binaries, non-ZIP headers, `-debug.apk` files, and Gradle `build/outputs/apk` directories with HTTP `404` (`APK_UNAVAILABLE`).
  - Configured via `ANDROID_APK_PATH` (`application-dev.yml` defaults to `./releases/FindMyCrew.apk`, while `application.yml` and `application-prod.yml` default to `${ANDROID_APK_PATH:}` until explicitly configured in production env). Documented in `.env.example`.
- **Shared Frontend APK Service (`src/services/app/androidDownload.ts`, `src/services/index.ts`, `app.config.ts`):**
  - Removed Play Store fallback (`playStoreUrl`) from `app.config.ts` and rejected `play.google.com` / `-debug.apk` URLs.
  - Added `checkAndroidApkAvailability()` and `triggerAndroidApkDownload()` reusing `EXPO_PUBLIC_ANDROID_APK_URL` or the Spring Boot backend download endpoints (`/api/app/download/android/info` & `/api/app/download/android`), surfacing explicit unavailable feedback instead of dead downloads when no APK is published.
- **Session-Only Web Install Banner (`src/components/common/WebAppInstallBanner.tsx`):**
  - Displays `"Install FindMyCrew"`, `"Get a better experience with live crew tracking, location sharing and group chat."`, `"Download Android App"`, `"Maybe Later"`, and close `X` (`web-install-close-btn`) on `Platform.OS === 'web'` only (never in Android/iOS native).
  - Never persists dismissal to `localStorage` or `sessionStorage` (and clears legacy `WEB_INSTALL_DISMISSED_KEY` if present); tracks dismissal only in in-memory JS session state so `X`/`Maybe Later` hide it for the current page session (including across React re-renders and SPA navigation) while full browser reloads display it again.
- **Dedicated About Screen (`src/screens/Settings/AboutScreen.tsx`, `src/navigation/RootNavigator.tsx`, `SettingsScreen.tsx`, `LoginScreen.tsx`, `OnboardingScreen.tsx`):**
  - Registered stack route `About` (`linking` path `/about`) reachable from `OnboardingScreen`, `LoginScreen`, and `SettingsScreen`.
  - Displays version (`v2.4.0`), shared `"Download Android App"` card backed by `androidDownload.ts`, live availability status/file size, and 3-step Android sideload instructions.

---

## 3. Issue 2 — Smooth Map Zoom, 2-Finger Rotation & Crisp Tile Rendering

### Root Causes Identified
1. In the bundled Android TileMap (`android/app/src/main/assets/map/index.html`, used whenever `GOOGLE_MAPS_ANDROID_API_KEY` is unset), Leaflet had `zoomSnap: 0.1` paired with incremental `map.getZoom() + Math.log2(ratio)` and `lastDist` overwrites, causing fractional deltas `< 0.05` to snap back and fluctuate.
2. `#map-stage` had fixed `220vmax × 220vmax`, `will-change: transform`, and permanent `perspective(1100px) rotateX(0deg) rotateZ(0deg)` transforms after any 2-finger gesture, causing Chromium WebView Skia compositor downscaling blur, amplified by `image-rendering: -webkit-optimize-contrast`.
3. Every `touchmove` pinch frame called `map.setZoom(..., { animate: false })`, triggering `zoomend` and `renderOverlays()` (`overlayGroup.clearLayers()`) on every frame, while 2-finger `touchstart` did not cancel active 1-finger Leaflet drags.
4. `AndroidTileMapView.tsx` included `bottomPadding` in `mapStateJson` (with inline `[]` default `destinationRoutes`), rebuilding overlays whenever `MapMemberSheet` expanded/collapsed; `InteractiveMap.native.tsx` also issued competing `fitAll` commands on Android TileMap renders and `LiveMapScreen.tsx` re-triggered `route.params.targetLatitude` on `selectedRoomId` changes.

### Implemented Fixes
- **`android/app/src/main/assets/map/index.html`:**
  - Switched Leaflet to `zoomSnap: 0`, `inertia: true`, `maxNativeZoom: 20` on Google HiDPI (`scale=2`) layers, and `image-rendering: auto`.
  - Flat north-up state (`|bearing| < 0.25° && |pitch| < 0.25°`) now sets `#map-stage` `transform: none` and `will-change: auto` (no `perspective(1100px)` compositor blur) and compacts stage size to `145vmax`.
  - Rewrote `setupMultiTouchGestures()` to cancel active 1-finger `map.dragging._draggable` on 2-finger down, compute monotonic baseline zoom `startZoom + Math.log2(dist / startDist)` anchored under the rotated-to-local pinch midpoint (`screenMidToStageContainerPoint`) via `map.setZoomAround`, preserve bearing cleanly during zoom with jump-free 5° rotation deadband, lock 1-finger lift after flat pinch to prevent snap jumps, handle `touchcancel`, and defer/debounce `renderOverlays` until after pinch settles.
- **`src/components/map/AndroidTileMapView.tsx`:** Removed `bottomPadding` from `mapStateJson` dependencies (kept `bottomPaddingRef` for `fitAll` commands) and extracted module-level `EMPTY_DESTINATION_ROUTES`.
- **`src/components/map/InteractiveMap.native.tsx`:** Memoized `GeoAnchoredMemberMarker` with `React.memo` and skipped duplicate native auto-fit side effects when `useAndroidTileMap` handles `autoFitSig`.
- **`src/components/map/InteractiveMap.tsx`:** Updated Web Leaflet config to `zoomSnap: 0.25`, `zoomDelta: 0.5`, `wheelPxPerZoomLevel: 90`.
- **`src/screens/Map/LiveMapScreen.tsx`:** Added `consumedRouteTargetKeyRef` and removed `selectedRoomId` from the chat route target effect dependencies so dismissing a chat location or switching rooms never snaps back to stale route params.

---

## 4. Issue 3 — Group Chat Composer, Edge-to-Edge Keyboard, Pagination & Real-Time Deduplication

### Root Causes Identified
1. `RoomChatScreen.tsx` used `SafeAreaView edges={['top', 'bottom', 'left', 'right']}` plus `KeyboardAvoidingView behavior="padding"` directly under Android `edgeToEdgeEnabled=true` + `windowSoftInputMode="adjustResize"`, causing bottom inset / keyboard height mismatches and no `window.visualViewport` adjustment on mobile Web.
2. `composerInput` had `paddingTop/Bottom: 0`, `minHeight: 24`, and `textAlignVertical: 'center'` unless `'\\n'` was typed, clipping soft-wrapped multiline text; holding `draftText` inside `RoomChatScreen` also forced full-screen re-renders on every keystroke.
3. Reading position tracking saved the bottom-most visible item (`lastVisibleAnchorRef` overwritten per visible row) and restored via `>= saved.lastVisibleMessageSeq` (`viewPosition: 0.1`), clearing `pendingRestorePosRef` prematurely before unmeasured `onScrollToIndexFailed` retries completed; `chatStateStorage.saveRoomThreadCache()` truncated to 60 messages without rebasing `hasMore` / `nextCursorSeq`.
4. `mergeChatMessages()` matched `id` and `clientMessageId` but not positive `messageSeq`, and uncompacted `clientMessageId` strings sat near the backend's 64-character limit.

### Implemented Fixes
- **`src/screens/Chat/RoomChatScreen.tsx`:**
  - Switched `SafeAreaView` to `edges={['top', 'left', 'right']}` and measured `useSafeAreaInsets().bottom`, container `onLayout` height delta (`shrinkDelta`), native `Keyboard` events, and Web `window.visualViewport` inset to compute exact `paddingBottom` (`keyboardAvoidingBottomPadding`) so composer controls (`Camera`, `Location`, `TextInput`, `Send`) sit flush above open keyboards on edge-to-edge Android and mobile Web, and above system navigation bars when closed.
  - Extracted memoized `ChatComposerBar` owning `draftText` and `inputContentHeight` (so keystrokes do not re-render message rows), preserved `blurOnSubmit={false}` + focus retention on send, and switched `textAlignVertical` dynamically to `'top'` on wrapped or newline multiline content with balanced vertical padding (`minHeight: 28`, `maxHeight: 108`).
  - Fixed `onViewableItemsChanged` to save the top-most visible message (`minAnchorIdx`), restored exact `id` or exact `messageSeq` at `viewPosition: 0` with `pendingRestoreRetryIndexRef` recovery in `onScrollToIndexFailed`, and auto-fetched up to 2 older pages if the saved anchor precedes the initial window.
- **`src/services/storage/chatStateStorage.ts`:** Rebased `hasMore: true` and `nextCursorSeq: firstRetainedSeq` whenever > 60 messages are trimmed (matching backend SQL `m.messageSeq < :beforeSeq` without skipping messages).
- **`src/context/ChatContext.tsx`:** Added `messageSeq > 0` deduplication in `mergeChatMessages()` and shortened generated `clientMessageId` safely under 64 chars.

---

## 5. Modified & Created Files

### Created
- `D:\FindMyCrew\backend\src\main\java\com\findmycrew\dto\AndroidDownloadInfoDto.java`
- `D:\FindMyCrew\backend\src\main\java\com\findmycrew\controller\AppDownloadController.java`
- `D:\FindMyCrew\backend\src\test\java\com\findmycrew\AppDownloadControllerIntegrationTest.java`
- `D:\FindMyCrew\src\services\app\androidDownload.ts`
- `D:\FindMyCrew\src\screens\Settings\AboutScreen.tsx`
- `D:\FindMyCrew\src\__tests__\webInstallMapChatFinalFix.test.tsx`
- `D:\FindMyCrew\backend\releases\FindMyCrew.apk` (gitignored release distribution binary, `111,885,670` bytes)

### Modified
- `D:\FindMyCrew\backend\src\main\resources\application.yml`
- `D:\FindMyCrew\backend\src\main\resources\application-dev.yml`
- `D:\FindMyCrew\backend\src\main\resources\application-prod.yml`
- `D:\FindMyCrew\backend\src\main\java\com\findmycrew\config\SecurityConfig.java`
- `D:\FindMyCrew\.env.example`
- `D:\FindMyCrew\app.config.ts`
- `D:\FindMyCrew\src\services\index.ts`
- `D:\FindMyCrew\src\components\common\WebAppInstallBanner.tsx`
- `D:\FindMyCrew\src\types\navigation.ts`
- `D:\FindMyCrew\src\screens\index.ts`
- `D:\FindMyCrew\src\navigation\RootNavigator.tsx`
- `D:\FindMyCrew\src\screens\Settings\SettingsScreen.tsx`
- `D:\FindMyCrew\src\screens\Auth\LoginScreen.tsx`
- `D:\FindMyCrew\src\screens\Onboarding\OnboardingScreen.tsx`
- `D:\FindMyCrew\android\app\src\main\assets\map\index.html`
- `D:\FindMyCrew\src\components\map\AndroidTileMapView.tsx`
- `D:\FindMyCrew\src\components\map\InteractiveMap.native.tsx`
- `D:\FindMyCrew\src\components\map\InteractiveMap.tsx`
- `D:\FindMyCrew\src\screens\Map\LiveMapScreen.tsx`
- `D:\FindMyCrew\src\services\storage\chatStateStorage.ts`
- `D:\FindMyCrew\src\context\ChatContext.tsx`
- `D:\FindMyCrew\src\screens\Chat\RoomChatScreen.tsx`
- `D:\FindMyCrew\src\__tests__\productionImprovements.test.tsx` (updated Req 3 expectation per new session-only banner reload spec)

---

## 6. Verification Results

| Check | Scope & Status | Result Details |
|---|---|---|
| TypeScript (`npx tsc --noEmit`) | Entire project after final edit | **PASS** (0 errors) |
| Frontend Jest (`npx jest --runInBand --watchAll=false`) | All suites after final edit | **PASS** — **29/29 suites, 150/150 tests passed** (0 failures, 0 skipped) |
| Spring Boot Backend (`mvn clean test -B`) | All Java integration & unit tests after final backend edit | **PASS** — **56/56 tests passed** (0 failures, 0 errors, 0 skipped) |
| Android Native Unit Tests (`.\gradlew.bat :app:testDebugUnitTest --no-daemon`) | Android native Kotlin/Java after native asset & build checks | **PASS** (`BUILD SUCCESSFUL`) |
| Android Release APK (`.\gradlew.bat :app:assembleRelease --no-daemon`) | Final JS + native release build after final edit | **PASS** (`BUILD SUCCESSFUL`, `111,885,670` bytes, SHA-256 `1AA51B835CB1F341118045FE2E47D527632BA0FADC55616578F2570FC1971080`) |
| Expo Web Export (`npx expo export -p web`) | Production web bundle after final edit | **PASS** (`1004` modules bundled cleanly) |
| Live HTTP Download & Info API | Running backend (`8080`) + Metro proxy (`8081`) after final rebuild | **PASS** — `/api/app/download/android/info` (`available: true`, `2.4.0`), `GET /api/app/download/android` streamed `111,885,670` bytes with matching SHA-256 |
| Live Web Browser E2E (`http://localhost:8081`) | Desktop (`1280×800`) + Mobile (`390×844`) via browser subagent | **PASS** — `"Install FindMyCrew"` appeared on initial load & every `page.reload()`, `X`/`Maybe Later` hid banner across SPA `/about` navigation without reopening, `About` page rendered cleanly on desktop/mobile (`Version v2.4.0`, instructions, `FindMyCrew.apk`), and download initiated cleanly without unavailable errors (`.apk` disk write intercepted by browser sandbox `DOWNLOAD_BLOCKED` policy, verified externally via full HTTP stream + SHA-256 match) |
| Physical Android Device (`adb devices -l`) | USB/ADB check during final verification | **NOT CONNECTED** — No ADB device attached during final verification; on-device hardware touch pinch/soft-keyboard runtime verification was not executed on physical hardware |

---

## 7. Known Gaps & Next Manual On-Device Steps

1. **Physical Android Hardware Verification:** Because no Android device was connected over ADB during final verification, physical multitouch pinch-zoom/2-finger rotation in Chromium WebView and live physical soft-keyboard behavior under Android `edgeToEdgeEnabled=true` should be confirmed directly by installing the verified release APK:
   - Signed release APK artifact: `D:\FindMyCrew\backend\releases\FindMyCrew.apk` (also `D:\FindMyCrew\android\app\build\outputs\apk\release\app-release.apk`).
   - Install via `adb install -r D:\FindMyCrew\backend\releases\FindMyCrew.apk` or by opening `http://<PC-IP>:8081/about` (or `http://<PC-IP>:8080/api/app/download/android`) on your Android phone on the same Wi-Fi network.
