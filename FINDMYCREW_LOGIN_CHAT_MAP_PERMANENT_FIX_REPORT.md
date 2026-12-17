# FindMyCrew — Permanent Login Branding, Chat Composer & Map Rendering Fix Report

**Date:** 2026-12-17  
**Workspace:** `D:\FindMyCrew`  
**Target Android Device:** `CPH2707` (`CPH2707IN`, serial `3C15AW004BP00000`)

---

## 1. Root Causes Identified

### Issue 1 — Login & Auth Branding (`assets/icon.png` vs Generic Location-Pin Icons)
- Inspecting all image resources (`assets/`, `android/app/src/main/res/mipmap-*`, `android/app/src/main/res/drawable-*`) confirmed that the installed Android application's launcher icon (`@mipmap/ic_launcher` / `@mipmap/ic_launcher_round` in `AndroidManifest.xml`, configured from `./assets/icon.png` in `app.json`) is the bundled `1024×1024` FindMyCrew icon (`assets/icon.png`, prebuilt into `mipmap-mdpi`..`xxxhdpi/ic_launcher.webp`).
- `BrandLogo.tsx` (used on `SplashScreen` and `AboutScreen`) and `OnboardingScreen.tsx` rendered a generic `<Ionicons name="location-sharp" />` icon inside a solid rounded box, while `LoginScreen.tsx`, `RegisterScreen.tsx`, `ForgotPasswordScreen.tsx`, and `ResetPasswordScreen.tsx` lacked the application icon completely.

### Issue 2 — Chat Message Composer Positioning, Text Visibility & Send Behavior (`RoomChatScreen.tsx`)
- `android/gradle.properties` sets `edgeToEdgeEnabled=true` and `AndroidManifest.xml` sets `windowSoftInputMode="adjustResize"` targeting Android SDK 36.
- `RoomChatScreen.tsx` computed Android `keyboardAvoidingBottomPadding` via a cached `maxUnobscuredHeightRef` (`keyboardHeight - (maxUnobscuredHeightRef - containerLayoutHeight)`), which produced inaccurate offsets if layout events arrived out of order relative to `keyboardDidShow`, became stale across orientation changes, and lacked live window-coordinate bottom overlap checks (`measureInWindow` vs `endCoordinates.screenY`).
- `ChatComposerBar` dynamically switched `composerInput` `textAlignVertical` between `'center'` and `'top'` when crossing 1 line (`inputContentHeight > 32`) inside a `maxHeight: 118` shell whose internal vertical padding + max inner height (`7 + 7 + 108 = 122 px`) exceeded the shell, and did not strip Android's default `EditText` underline background padding (`underlineColorAndroid="transparent"`).
- `ChatComposerBar.handlePressSend()` cleared `draftText` synchronously before `onSendMessageText(trimmed)` verified dispatch success.

### Issue 3 — Map Rotation Fluctuation, Pinch Blinking & Blank Rectangular Tiles (`index.html`, `FindMyCrewTileMapViewManager.kt`)
- **Broken failed tiles causing parent pruning (`index.html`):** When primary and fallback tile URLs both failed transiently during rapid pan/zoom, `tile.onerror` invoked `done(null, tile)` without an error argument. Leaflet treated failed `<img>` tiles as valid loaded tiles and immediately pruned working backup parent/neighbor imagery, leaving blank/black rectangles.
- **Premature `_pruneTiles()` on gesture release (`index.html`):** `_pruneTiles` only skipped pruning while `isPinchingGesture === true`. Immediately upon `touchend`, `commitVisualPinchToLeaflet()` changed integer tile levels and Leaflet pruned existing tiles before replacement zoom-level tiles finished downloading.
- **Exposed border rectangles during pinch-out & 3D explore tilt (`index.html`):** `#map-stage` (`145vmax`) shrunk below the screen's `109.8vmax` diagonal at the `0.52` pinch-out octave threshold (`145 * 0.52 = 75.4vmax`), and unintended 2-finger vertical `tiltActive` (`perspective(1100px) rotateX(...)`) tilted corners inside the viewport during simultaneous pinch + rotate, exposing dark border rectangles and distorting touch midpoint unprojection.
- **Inertia & Chromium scroll overscroll (`index.html`, `FindMyCrewTileMapViewManager.kt`):** Engaging a 2-finger pinch during active 1-finger pan inertia did not invoke `map.stop()`, causing residual center drift, while Android WebView did not disable scrollbars/`OVER_SCROLL_NEVER`.

---

## 2. Files Modified

- [src/components/common/BrandLogo.tsx](file:///d:/FindMyCrew/src/components/common/BrandLogo.tsx) — Replaced generic `location-sharp` badge with the original FindMyCrew launcher icon bitmap (`assets/icon.png`), preserving `1:1` proportions across `sm`/`md`/`lg` and adding `layout="inline" | "vertical"` support.
- [src/screens/Onboarding/OnboardingScreen.tsx](file:///d:/FindMyCrew/src/screens/Onboarding/OnboardingScreen.tsx) — Replaced generic pin badge with `<BrandLogo size="sm" layout="inline" showText testID="onboarding-brand-logo" />`.
- [src/screens/Auth/LoginScreen.tsx](file:///d:/FindMyCrew/src/screens/Auth/LoginScreen.tsx) — Added `<BrandLogo size="sm" layout="inline" showText testID="login-brand-logo" />` in the top branding header while preserving the existing form layout and colors.
- [src/screens/Auth/RegisterScreen.tsx](file:///d:/FindMyCrew/src/screens/Auth/RegisterScreen.tsx) — Added `<BrandLogo size="sm" layout="inline" showText={false} testID="register-brand-logo" />` beside the step badge.
- [src/screens/Auth/ForgotPasswordScreen.tsx](file:///d:/FindMyCrew/src/screens/Auth/ForgotPasswordScreen.tsx) — Added `<BrandLogo size="sm" layout="inline" showText testID="forgot-brand-logo" />` in header.
- [src/screens/Auth/ResetPasswordScreen.tsx](file:///d:/FindMyCrew/src/screens/Auth/ResetPasswordScreen.tsx) — Added `<BrandLogo size="sm" layout="inline" showText testID="reset-brand-logo" />` in header.
- [src/screens/Chat/RoomChatScreen.tsx](file:///d:/FindMyCrew/src/screens/Chat/RoomChatScreen.tsx) — Added `collapsable={false}` wrapper + live `measureInWindow` vs `endCoordinates.screenY` overlap calculation (`measureKeyboardOverlap`), rotation reset, `scrollToLatest` resync after keyboard layout, stable `textAlignVertical: 'top'` + `underlineColorAndroid="transparent"` + enlarged `inputShell` (`maxHeight: 132`), `flexShrink: 0` on send/attach buttons, and conditional draft clearing only when send dispatch succeeds.
- [android/app/src/main/assets/map/index.html](file:///d:/FindMyCrew/android/app/src/main/assets/map/index.html) — Expanded `#map-stage` to `175vmax`, increased `keepBuffer` to `6`, tightened octave commit thresholds to `[0.74, 1.72]`, added `done(new Error('tile load failed'), tile)` + `tile.style.display = 'none'` on broken tiles, guarded `_pruneTiles()` with `isPinchingGesture || isGestureSettling || this.isLoading()` plus `'load'`-triggered deferred pruning, removed accidental 2-finger explore `tiltActive`, added `map.stop()` on 2-finger touchstart, ordered `map.setView` before transform reset inside `commitVisualPinchToLeaflet()`, and canceled dragging until all fingers lift.
- [android/app/src/main/java/com/findmycrew/app/map/FindMyCrewTileMapViewManager.kt](file:///d:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/map/FindMyCrewTileMapViewManager.kt) — Disabled WebView scrollbars and set `overScrollMode = View.OVER_SCROLL_NEVER` on hardware-accelerated map WebView.
- [src/__tests__/mapNavigationAndFloatingNav.test.tsx](file:///d:/FindMyCrew/src/__tests__/mapNavigationAndFloatingNav.test.tsx) — Added automated regression tests for map HTML/Kotlin contracts, consistent app icon branding across `BrandLogo`/Auth/Onboarding screens, and `RoomChatScreen` `measureInWindow` keyboard overlap + non-destructive failed-send draft preservation.

---

## 3. Technical Verification & Observed Test Results

All automated checks were executed after the final source edit:

| Check | Command | Observed Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | **Passed** (0 errors) |
| Frontend Unit & UI Tests | `npm test -- --watchAll=false` | **Passed** (`Test Suites: 30 passed, 30 total`; `Tests: 159 passed, 159 total`; 0 failed, 0 skipped) |
| Backend Tests | `mvn test -B` | **Passed** (`Tests run: 56, Failures: 0, Errors: 0, Skipped: 0`; `BUILD SUCCESS`) |
| Android Unit Tests | `.\gradlew.bat :app:testDebugUnitTest --no-daemon` | **Passed** (`SyncConfigPreferencesTest`: 6 tests, 0 failures, 0 skipped; `BUILD SUCCESSFUL`) |
| Expo Web Export | `npx expo export -p web` | **Passed** (`1006` modules bundled, `assets/icon.png` included cleanly; temp dir removed) |
| Release APK Build | `.\gradlew.bat :app:assembleRelease --no-daemon` | **Passed** (`BUILD SUCCESSFUL in 5m 11s`, `112,290,998 bytes` at [app-release.apk](file:///d:/FindMyCrew/android/app/build/outputs/apk/release/app-release.apk), copied to [FindMyCrew.apk](file:///d:/FindMyCrew/backend/releases/FindMyCrew.apk)) |

---

## 4. Physical Android Device Verification Status (`CPH2707`)

**Status: PENDING / BLOCKED ON HARDWARE INTERACTION (acceptance screenshots not yet captured):**
1. **Screen Lock & ColorOS USB Install Prompt:** Connected ADB device `3C15AW004BP00000` (`CPH2707`) is currently asleep/locked (`mWakefulness=Dozing`, `mCurrentFocus=NotificationShade`). Earlier `adb install -r` blocked on ColorOS's interactive security prompt (`com.oplus.stdsp/.extappdetail.model.scan.ui.InstallGuideActivity`) which requires an unlocked screen and manual user approval.
2. **Wi-Fi Network & `.env` IP Change Detected:** This Windows PC switched from Wi-Fi `"On Chesa 47"` (`192.168.55.105`) to `"On Chesa 48"` (`10.117.143.74`). Spring Boot is running cleanly and responding `HTTP 200` on `http://localhost:8080/api/health` and `http://10.117.143.74:8080/api/health`, while `http://192.168.55.105:8080/api/health` timed out because the PC is no longer on `192.168.55.105`. Because `.env` (`EXPO_PUBLIC_ANDROID_PHYSICAL_API_BASE_URL=http://192.168.55.105:8080/api/`) is baked into release APKs (and referenced in [physicalDeviceSixIssues.test.tsx](file:///d:/FindMyCrew/src/__tests__/physicalDeviceSixIssues.test.tsx#L323)), installing on the new network either requires reconnecting PC + phone to `192.168.55.105` or updating `.env` (plus `physicalDeviceSixIssues.test.tsx`) to `10.117.143.74` and rebuilding the APK.
3. **Required Physical Evidence Still Outstanding (Not Fabricated):**
   1. Login screen screenshot on `CPH2707` showing the FindMyCrew app icon.
   2. Room chat screenshot with soft keyboard open, typed text visible, and Send button accessible.
   3. Room chat screenshot after successful message sending.
   4. Map screenshot after pinch zoom (zero blank/black tile rectangles).
   5. Map screenshot after two-finger 360° rotation (no flicker/flips).
   6. Map screenshot with Google satellite tiles loaded sharply.
   7. Live gesture & keyboard stress test logs/summary on `CPH2707`.

---

## 5. Next Actions to Complete Physical Acceptance on `CPH2707`
1. Confirm Wi-Fi network: reconnect to `"On Chesa 47"` (`192.168.55.105`), OR confirm updating `.env` (`EXPO_PUBLIC_ANDROID_PHYSICAL_API_BASE_URL`) + [physicalDeviceSixIssues.test.tsx](file:///d:/FindMyCrew/src/__tests__/physicalDeviceSixIssues.test.tsx#L323) to `10.117.143.74` and rebuilding `:app:assembleRelease`.
2. Unlock `CPH2707` and keep it unlocked during `adb -s 3C15AW004BP00000 install -r` (approving ColorOS **Install / Allow** when prompted).
3. Capture and inspect all 6 physical screenshots + runtime results on `CPH2707` before marking physical acceptance complete.
