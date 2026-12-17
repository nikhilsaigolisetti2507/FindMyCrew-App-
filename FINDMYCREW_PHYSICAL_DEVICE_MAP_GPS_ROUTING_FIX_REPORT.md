# FindMyCrew – Physical Device Release APK Verification & Fix Report

**Date:** 2026-12-17  
**Target Physical Device:** OnePlus `CPH2707` (serial `3C15AW004BP00000`, Android 16 / SDK 36, Wi-Fi IPv4 `192.168.55.104`)  
**Host Backend IPv4:** `192.168.55.105:8080` (`http://192.168.55.105:8080/api/`)  
**Built Release APK:** `D:\FindMyCrew\android\app\build\outputs\apk\release\app-release.apk` (`111,818,998` bytes)

---

## 1. Root Causes & Implemented Fixes Across All 6 Issues

### Issue 1: Blurry Map Tiles
- **Root Cause:** `FindMyCrewTileMapView` (used automatically when `GOOGLE_MAPS_ANDROID_API_KEY` is absent in Android release builds) requested `@1x` `256px` Google tile imagery (`lyrs=y` / `lyrs=m` without `&scale=2`) inside a `WebView` configured with `useWideViewPort = true`, stretching raster tiles ~3× on HiDPI displays (`CPH2707`) with hardware-layer optimization missing.
- **Fixes Applied:**
  - `android/app/src/main/assets/map/index.html`: Enabled HiDPI `&scale=2` tile requests for Google Satellite (`lyrs=y&scale=2`) and Normal (`lyrs=m&scale=2`) layers inside `256px` CSS tile cells (with Esri World Imagery / OSM fallbacks), added live `tileLoading` progress events, and kept gestures smooth (`updateWhenZooming: true`, `updateWhenIdle: false`, `keepBuffer: 2`).
  - `android/app/src/main/java/com/findmycrew/app/map/FindMyCrewTileMapViewManager.kt`: Enabled `View.LAYER_TYPE_HARDWARE`, set `useWideViewPort = false` and `loadWithOverviewMode = false` for crisp 1:1 CSS-to-DPI scaling, replaced deprecated event dispatcher calls with `UIManagerHelper.getEventDispatcher(reactContext)`, and forwarded `loading`, `routeIndex`, and `memberIds` events to React Native.
  - `src/components/map/AndroidTileMapView.tsx`: Displays a non-blocking loading pill (`android-map-loading-pill`) while initial map imagery or refreshed high-resolution tiles are loading.

### Issue 2: Backend Server Unreachable After USB Disconnection
- **Root Cause:** Physical devices cannot use USB `adb reverse` or emulator loopback (`10.0.2.2`) once unplugged; local testing depends on the laptop staying awake with Spring Boot listening on `0.0.0.0:8080`, Windows Firewall allowing TCP `8080` on the active Wi-Fi profile, native `SyncConfigPreferences` receiving the configured LAN API URL immediately, and clear diagnostic recovery for transient Wi-Fi blips.
- **Fixes Applied:**
  - Verified `.env` keeps Android emulator (`http://10.0.2.2:8080/api`) separate from Android physical LAN (`http://192.168.55.105:8080/api/`) and `eas.json` keeps HTTPS production (`https://api.findmycrew.app/api`). Verified Spring Boot (`server.address=0.0.0.0`, `server.port=8080`) allows private LAN origins in `application-dev.yml`.
  - `src/context/AuthContext.tsx`: Added `syncNativeAuthState()` calling `backgroundLocationCoordinator.syncAuthConfig(resolveApiBaseUrl(), token, refreshToken)` on session restore (`restoreSession`), `login`, `demoLogin`, and `register` so native background/WorkManager sync never retains a stale URL.
  - `src/services/api/httpClient.ts`: Added a single automatic retry (`350ms` backoff) for transient native `GET` network failures (excluding `/health` probes and `AbortError` timeouts) and updated native connection errors to explicitly mention laptop Spring Boot status, port `8080`, Wi-Fi subnet, and Windows Firewall TCP `8080`.
  - `src/screens/Auth/LoginScreen.tsx`: Added `"Retry Server Connection"` button (`login-retry-health-btn`) directly on server/network connection banners.
  - **Operational Constraint (Local Wi-Fi Testing):** Because the Spring Boot API runs locally on your Windows laptop (`192.168.55.105:8080`), your laptop must remain powered on, connected to the same Wi-Fi network with the same IPv4, with Spring Boot running and Windows Firewall permitting inbound TCP `8080` (for remote testing anywhere without your laptop, deploy `backend/` to HTTPS and build with EAS `production` profile).

### Issue 3: Poor GPS Accuracy (±300m or Worse)
- **Root Cause:** Transient coarse Wi-Fi/cell location spikes could overwrite a recent accurate GNSS lock during active tracking, and foreground watch updates used `Accuracy.High` rather than `Accuracy.BestForNavigation`.
- **Fixes Applied:**
  - `src/services/location/locationService.ts`: Upgraded foreground tracking watch accuracy (`startForegroundDeviceWatchImpl`) to `ExpoLocation.Accuracy.BestForNavigation`.
  - `src/context/LocationContext.tsx` & `android/app/src/main/java/com/findmycrew/app/location/LocationTrackingForegroundService.kt`: Guarded live location updates so a transient coarse Wi-Fi/cell spike (`>150m` on JS or `>180m` on native Android within `45s` / `35s` and `>3×` worse than a recent `<=35m` accurate lock) cannot clobber accurate coordinates. Reported accuracy values remain 100% genuine (never fabricated or smoothed below actual OS-reported meters).
  - `src/screens/Map/LiveMapScreen.tsx`: Preserved `LocationAccuracyIndicator` low-accuracy guidance when accuracy `>65m` and added an immediate `"Retry High-Accuracy GPS"` button (`map-weak-gps-retry-btn`).

### Issue 4: Crew Member Markers Overlapping on Shared Map
- **Root Cause:** `FindMyCrewTileMapView` / `index.html` rendered raw individual markers directly at identical coordinates, hiding stacked teammates.
- **Fixes Applied:**
  - `android/app/src/main/assets/map/index.html`: Added zoom-aware pixel clustering (`buildMarkerLayout`) and street-zoom spiderfying (preserving original coordinates cleanly on dashed tethers for 2–4 nearby members) plus cluster badge click emitting `selectCluster` with `memberIds`.
  - `src/components/map/InteractiveMap.types.ts`, `AndroidTileMapView.tsx`, `InteractiveMap.native.tsx`, `LiveMapScreen.tsx`: Wired `onSelectCluster` -> opens an interactive themed `Modal` (`map-cluster-picker-modal`) showing each overlapping member's avatar, name, sharing/live status, and real accuracy (`±XXm`), allowing clean selection of any stacked member without altering stored GPS coordinates.

### Issue 5: Collapsing Crew Member Panel Zoomed Map Out
- **Root Cause:** `handleClearSelection()` inside `LiveMapScreen.tsx` called `mapRef.current?.fitAllMembers()`, and `autoFitSig` included `markers.length > 1 ? 'multi' : 'single'`, causing unwanted camera zoom-outs whenever selection cleared or member counts changed.
- **Fixes Applied:**
  - `src/screens/Map/LiveMapScreen.tsx`: Removed `mapRef.current?.fitAllMembers()` from `handleClearSelection()`.
  - `src/components/map/InteractiveMap.native.tsx` & `android/app/src/main/assets/map/index.html`: Removed `hasMulti` (`multi`/`single`) and `self=1/0` churn from `autoFitSig` / `destFitSig` and guarded `onMapReady` re-fitting so camera center/zoom is strictly preserved across panel expand, collapse, and deselection. Auto-fit only runs on initial room load, explicit `Fit All` / `Fit Route` presses, or new route arrivals.

### Issue 6: Alternative Routes & Fast Shared Location Opening
- **Root Cause:** OSRM requested `alternatives=true` rather than explicit `alternatives=3`, backend `/directions` fallback waited `14000ms` before falling back, alternative routes lacked tap-selection support on the tile map, and opening a shared location in `directions` mode waited before focusing the pin (`nextAction === 'view'` only focused immediately) plus hit `roomId` initialization churn.
- **Fixes Applied:**
  - `backend/src/main/java/com/findmycrew/service/DirectionsService.java` & `src/services/map/placesAndDirectionsService.ts`: Requested OSRM `alternatives=3`, reduced backend `/directions` timeout to `5000ms`, bounded direct OSRM mirror requests to `7000ms`, and added in-flight request coalescing for simultaneous identical route requests (`inFlightRouteRequests`).
  - `android/app/src/main/assets/map/index.html` & `src/components/map/InteractiveMap.native.tsx`: Rendered white-cased selected routes above dashed tappable alternative routes, forwarding route tap `selectRoute` (`routeIndex`) cleanly to `LiveMapScreen` (`onSelectRouteIndex`).
  - `src/screens/Map/LiveMapScreen.tsx`: Stabilized `roomId` prop (`activeRoom?.id ?? selectedRoomId ?? route.params?.roomId ?? null`) and focused `(targetLatitude, targetLongitude)` immediately on open (`focusOnLocation`) while GPS and road routes calculate asynchronously.

---

## 2. Automated Verification Results (All Executed After Final Edits)

| Suite / Check | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| TypeScript check | `npx tsc --noEmit` | **PASS** (exit `0`) | Zero errors across all frontend/native bridge TS files |
| Frontend Jest suite | `npm test -- --watchAll=false` | **PASS** (`26/26` suites, `133/133` tests) | Includes `src/__tests__/physicalDeviceSixIssues.test.tsx` (5 tests covering Issues 1–6) |
| Backend Maven suite | `mvn clean test -B` | **PASS** (`44/44` tests) | `0` failures, `0` errors, `0` skipped (`DirectionsServiceTest` updated for `alternatives=3`) |
| Android Unit Tests & Release Build | `.\gradlew.bat :app:testDebugUnitTest :app:assembleRelease --no-daemon` | **PASS** (exit `0`, `4m 18s`) | `SyncConfigPreferencesTest`: `4/4` passed (`0` failures); Release APK compiled with R8 |
| APK Archive Inspection | PowerShell `ZipFile` inspection | **PASS** | Verified `192.168.55.105`, `Windows Firewall allows TCP 8080`, `map-cluster-picker-modal`, `map-weak-gps-retry-btn`, `scale=2`, and `selectCluster` embedded in `app-release.apk` (`111,818,998` bytes) |

---

## 3. Physical Hardware & Network Verification (Honestly Separated)

### Verified Live on Real Hardware / LAN
- **Spring Boot Backend Daemon:** Running on `0.0.0.0:8080` (`PID 11700`, `mvn spring-boot:run -B`) using `H2` file DB (`backend/data/findmycrew.mv.db`).
- **No USB / `adb reverse` Dependency:** `adb -s 3C15AW004BP00000 reverse --list` returned **empty**.
- **Direct Phone-to-Laptop Wi-Fi HTTP Verification:** Over Wi-Fi (`192.168.55.104` -> `192.168.55.105:8080`), `curl -sS http://192.168.55.105:8080/api/health` executed inside `adb -s 3C15AW004BP00000 shell` returned HTTP 200 JSON (`{"status":"UP","application":"FindMyCrew","message":"FindMyCrew Backend is Running!",...}`) + `TCP_8080_OK`.
- **Previous Installed Build Background Sync Traffic:** Running backend logs (`PID 11700`, `14:11:55`) confirmed an incoming `Offline batch sync` request (`received=2 accepted=2`) from the device over LAN without USB dependency.

### Blocked / Not Yet Manually Executed on Physical Phone (`3C15AW004BP00000`)
- **`adb install -r` Installation Blocked by Device Lock Screen / ColorOS USB Prompt:** `dumpsys window` showed `mDreamingLockscreen=true` / `showing=true`, and `adb install -r D:\FindMyCrew\android\app\build\outputs\apk\release\app-release.apk` remained waiting for interactive confirmation past `35s` and was cancelled rather than attempting any lock/prompt bypass.
- Because the **newly built** `app-release.apk` (`2:16:00 PM`) could not finish installing while the screen was locked, interactive visual checks on the updated UI (`@2x` tile sharpness visually inspected on screen, outdoor multi-device GNSS accuracy progression outdoors, live tapping cluster modal, panel swipe-collapse without zoom change, and multi-alternative OSRM polyline switching on the unlocked screen) have **NOT** been physically executed yet on `3C15AW004BP00000`.

---

## 4. Next Steps to Install & Verify on Your Unlocked Phone

1. **Keep the laptop awake and Spring Boot running** (already running on `PID 11700` on `192.168.55.105:8080`). If Windows Firewall ever blocks `Public` Wi-Fi later, run this in an **Administrator** PowerShell window:
   ```powershell
   New-NetFirewallRule -DisplayName "FindMyCrew Backend TCP 8080" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Allow -Profile Private,Public
   ```
2. **Unlock your OnePlus phone (`3C15AW004BP00000`)**, connect via USB once (or copy `app-release.apk`), and run:
   ```powershell
   & "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" -s 3C15AW004BP00000 install -r "D:\FindMyCrew\android\app\build\outputs\apk\release\app-release.apk"
   ```
   Tap **Allow / Install** on the phone screen if ColorOS prompts.
3. **Unplug the USB cable** and verify directly over Wi-Fi:
   - Open FindMyCrew -> confirm Login/Dashboard connects to `192.168.55.105:8080` with no `adb reverse`.
   - Open **Live Map** (Satellite default) -> verify crisp `@2x` tiles, pan/zoom loading pill, tap an overlapping member cluster badge -> confirm modal opens & selects a member, expand & collapse `MapMemberSheet` -> confirm zoom stays fixed.
   - Test outdoors with High Accuracy GPS -> verify live accuracy stabilizes without coarse spikes; share a location in Crew Chat -> tap **View Location** / **Get Directions** -> verify immediate focus + alternative dashed routes clickable on map and via bottom route pills.
