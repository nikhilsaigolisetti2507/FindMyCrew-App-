# FindMyCrew — Google Maps Satellite View, Normal View & High-Accuracy GPS Enhancement Report

This report covers the Google Maps layer enhancements (`Satellite` default + `Normal` street map view + toggle button) and high-accuracy GPS pipeline improvements built on top of Phase 4.

All customized frontend colors ([colors.ts](file:///D:/FindMyCrew/src/theme/colors.ts)), typography, cards, and UI layouts were preserved untouched.

---

## 1. Google Maps Satellite View (Default) & Normal View

### Native Android & iOS ([InteractiveMap.native.tsx](file:///D:/FindMyCrew/src/components/map/InteractiveMap.native.tsx))
- Uses `provider={PROVIDER_GOOGLE}` from `react-native-maps` (`1.29.11`).
- **Default Layer:** `MAP_TYPES.SATELLITE` (`'satellite'`) displaying aerial Google Maps satellite imagery when opening or reopening the Map screen.
- **Alternative Layer:** `MAP_TYPES.STANDARD` (`'standard'`) rendering standard road names, streets, and warm light map geometry via `LIGHT_MAP_STYLE`.
- `customMapStyle` is applied only in `STANDARD` mode (`customMapStyle={resolvedMapType === MAP_TYPES.STANDARD ? LIGHT_MAP_STYLE : undefined}`) so genuine satellite imagery is never hidden or recolored by light stylers.
- `<MapView>` remains mounted across layer switches so markers (`CurrentLocationMarker` and `MemberMarkerPin`) and the `<Circle>` accuracy halo remain stable without flickering or resetting camera coordinates.

### Web ([InteractiveMap.tsx](file:///D:/FindMyCrew/src/components/map/InteractiveMap.tsx))
- **Google Maps JS SDK mode** (when `EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY` or `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` is configured): dynamically switches `setMapTypeId('satellite' | 'roadmap')` and `LIGHT_MAP_STYLE` cleanly on the active map instance.
- **Keyless Google Maps Embed mode** (when no Web JS key is configured): uses `t=k` (Satellite imagery, default) and `t=m` (Normal road map) centered directly on detected GPS coordinates (`zoom=17`), jumping immediately to the resolved zoom level without an aborted intermediate reload.

### Working Map-Type Toggle ([LiveMapScreen.tsx](file:///D:/FindMyCrew/src/screens/Map/LiveMapScreen.tsx))
- Added a theme-matched segmented pill control (**Satellite** | **Normal**) inside the top HUD overlay using existing `colors.backgroundGlass`, `colors.borderStrong`, `colors.accentPrimary`, `colors.onPrimary`, and `colors.textSecondary`.
- Preserves the chosen map layer while browsing rooms, refreshing GPS, or panning on the Map screen, and resets cleanly back to `Satellite` whenever navigating away (`isFocused === false`) and reopening the Map tab.

---

## 2. Root Cause Fixed & High-Accuracy GPS Pipeline

### Previous Accuracy Limitation Found
- Foreground location requests and watches defaulted to `Accuracy.Balanced` (`PRIORITY_BALANCED_POWER_ACCURACY`, Wi-Fi/cell estimation without active GNSS satellite lock) and `ExpoLocation.web.js` defaulted browser `maximumAge` to `Infinity` (allowing stale cached coordinates).
- Permission checks did not surface Android `coarse` vs `fine` or iOS `reduced` vs `full` precise-location states, nor wait cleanly for `hasResolvedInitialPermission` on cold start.

### GPS Enhancements Implemented
1. **High-Accuracy Hardware Providers ([locationService.ts](file:///D:/FindMyCrew/src/services/location/locationService.ts)):**
   - Foreground fixes request `ExpoLocation.Accuracy.BestForNavigation` (`Priority.PRIORITY_HIGH_ACCURACY` via Google Play Services FusedLocationProvider on Android and `kCLLocationAccuracyBestForNavigation` via CoreLocation on iOS) with a `20000ms` cold-lock timeout (`mayShowUserSettingsDialog: true` on Android manual/initial requests).
   - Foreground web requests call `navigator.geolocation.getCurrentPosition` / `watchPosition` directly with `{ enableHighAccuracy: true, maximumAge: 0 }` so cached browser coordinates cannot masquerade as fresh GPS locks.
   - Foreground watching uses `Accuracy.High` (`timeInterval: 6000ms`, `distanceInterval: 5m`) only while Map is focused and `AppState` is active.
2. **Coordinate Validation & Freshness Guards ([locationTypes.ts](file:///D:/FindMyCrew/src/services/location/locationTypes.ts)):**
   - Validates finite latitude (`-90..90`), longitude (`-180..180`), and timestamp freshness (`FRESH_LOCATION_MAX_AGE_MS = 30000` ms).
   - Retries once cleanly if an invalid or stale coordinate is returned, raising `STALE_LOCATION` / `INVALID_COORDINATES` instead of presenting old cached positions as live.
   - Stores last known cached fixes separately in `staleLocation` ([LocationContext.tsx](file:///D:/FindMyCrew/src/context/LocationContext.tsx))—never mixing them into `currentLocation`.
3. **Bounded Refinement Retry Pass ([locationService.ts](file:///D:/FindMyCrew/src/services/location/locationService.ts)):**
   - When an initial fix exceeds `REFINE_TRIGGER_ACCURACY_METERS` (`35m`), runs a short bounded refinement window (`DEFAULT_REFINEMENT_WINDOW_MS = 3500` ms), keeping the most accurate valid reading and closing the listener immediately once `accuracy <= 20m` or the window ends.
4. **Accuracy Classification & Sky-View Guidance ([locationTypes.ts](file:///D:/FindMyCrew/src/services/location/locationTypes.ts), [LocationAccuracyIndicator.tsx](file:///D:/FindMyCrew/src/components/map/LocationAccuracyIndicator.tsx), [formatters.ts](file:///D:/FindMyCrew/src/utils/formatters.ts)):**
   - `<= 20 m`: **High accuracy** (`Location Accuracy: ±X meters • High accuracy`)
   - `21–65 m`: **Moderate accuracy** (`Location Accuracy: ±X meters • Moderate accuracy`)
   - `> 65 m`: **Low accuracy** + sky-view message: *"Weak GPS signal or indoors. Move to an area with a clearer view of the sky."*
   - `null` / unavailable: **Accuracy unavailable** (never fabricated).
5. **Precision Permissions & Offline Network Awareness ([locationPermissionService.ts](file:///D:/FindMyCrew/src/services/location/locationPermissionService.ts), [LocationContext.tsx](file:///D:/FindMyCrew/src/context/LocationContext.tsx), [LiveMapScreen.tsx](file:///D:/FindMyCrew/src/screens/Map/LiveMapScreen.tsx)):**
   - Detects Android `android.accuracy` (`fine` vs `coarse`) and iOS `ios.accuracy` (`full` vs `reduced`), surfacing **Precise Location Disabled** recovery guidance + **Open Settings** when approximate-only access is granted.
   - Tracks network disconnection (`isNetworkConnected`) separately from GPS so users see a clear message that GPS continues working offline while Satellite tiles require an internet connection (with a one-tap **Switch to Normal View** option).
   - Waits for `hasResolvedInitialPermission` before showing any `"Allow Location Access?"` modal so granted users never see a premature prompt flash.

---

## 3. Files Modified
- [src/types/location.ts](file:///D:/FindMyCrew/src/types/location.ts)
- [src/services/location/locationTypes.ts](file:///D:/FindMyCrew/src/services/location/locationTypes.ts)
- [src/services/location/locationPermissionService.ts](file:///D:/FindMyCrew/src/services/location/locationPermissionService.ts)
- [src/services/location/locationService.ts](file:///D:/FindMyCrew/src/services/location/locationService.ts)
- [src/services/location/placeholderLocationService.ts](file:///D:/FindMyCrew/src/services/location/placeholderLocationService.ts)
- [src/context/LocationContext.tsx](file:///D:/FindMyCrew/src/context/LocationContext.tsx)
- [src/hooks/useCurrentLocation.ts](file:///D:/FindMyCrew/src/hooks/useCurrentLocation.ts)
- [src/utils/formatters.ts](file:///D:/FindMyCrew/src/utils/formatters.ts)
- [src/components/map/InteractiveMap.types.ts](file:///D:/FindMyCrew/src/components/map/InteractiveMap.types.ts)
- [src/components/map/InteractiveMap.native.tsx](file:///D:/FindMyCrew/src/components/map/InteractiveMap.native.tsx)
- [src/components/map/InteractiveMap.tsx](file:///D:/FindMyCrew/src/components/map/InteractiveMap.tsx)
- [src/components/map/InteractiveMapCanvas.tsx](file:///D:/FindMyCrew/src/components/map/InteractiveMapCanvas.tsx)
- [src/components/map/LocationAccuracyIndicator.tsx](file:///D:/FindMyCrew/src/components/map/LocationAccuracyIndicator.tsx)
- [src/components/map/MapMemberSheet.tsx](file:///D:/FindMyCrew/src/components/map/MapMemberSheet.tsx)
- [src/components/map/index.ts](file:///D:/FindMyCrew/src/components/map/index.ts)
- [src/screens/Map/LiveMapScreen.tsx](file:///D:/FindMyCrew/src/screens/Map/LiveMapScreen.tsx)
- [src/screens/Map/MemberDetailsScreen.tsx](file:///D:/FindMyCrew/src/screens/Map/MemberDetailsScreen.tsx)
- [src/screens/Settings/SettingsScreen.tsx](file:///D:/FindMyCrew/src/screens/Settings/SettingsScreen.tsx)
- [jest.setup.ts](file:///D:/FindMyCrew/jest.setup.ts)
- [src/__tests__/locationService.test.ts](file:///D:/FindMyCrew/src/__tests__/locationService.test.ts)
- [src/__tests__/appFlows.test.tsx](file:///D:/FindMyCrew/src/__tests__/appFlows.test.tsx)
- [GOOGLE_MAPS_SATELLITE_GPS_REPORT.md](file:///D:/FindMyCrew/GOOGLE_MAPS_SATELLITE_GPS_REPORT.md)

---

## 4. Verification Results

- **TypeScript Strict Check:** `npx tsc --noEmit` -> Exit `0`
- **Expo Config Evaluation:** `npx expo config --type public` -> Exit `0`
- **Automated Jest Suites (`npm test -- --watchAll=false`):**
  - `Test Suites: 5 passed, 5 total`
  - `Tests: 33 passed, 33 total`
  - Verified default `'satellite'` `mapType` with `provider="google"`, switching `'satellite'` -> `'standard'` -> `'satellite'` while preserving marker & coordinates, Recenter & Refresh actions, `BestForNavigation` accuracy + refinement pass (`120 m` -> `8.4 m`), stale cache rejection (`STALE_LOCATION`), invalid coordinate rejection (`INVALID_COORDINATES`), Android `coarse` approximate detection, GPS disabled / permanently denied / timeout / poor accuracy UI flows, and background `AppState` cleanup.
- **Live Bundle & Browser Check:**
  - `LIVE_CHECK html=200 bundle=200 bytes=4347567 direct=UP proxy=UP tunnel=UP`
  - Browser verification at `http://localhost:8082` confirmed default **Satellite** view (`iframe` `src` containing `t=k` & real browser coordinates `17.13314° N, 81.42810° E`, accuracy `±128 meters`), active `"Satellite"` toggle highlight, unobstructed 5 right-side controls (`Zoom in`, `Zoom out`, `Recenter`, `Refresh`, `Fit all`), and GPS telemetry pills.
  - **Testing Scope Note:** Clicking `"Switch to Normal map view"` in the headless subagent was blocked by its built-in cross-site iframe guard on `https://maps.google.com` (`NAVIGATION_BLOCKED` on subframe), so interactive browser visual tile verification of switching Satellite <-> Normal on `http://localhost:8082` and physical hardware satellite lock testing (`<= 10m` outdoors) should be confirmed in your desktop browser and on a physical Android/iOS development build (`npx expo prebuild` + `GOOGLE_MAPS_ANDROID_API_KEY` / `GOOGLE_MAPS_IOS_API_KEY`).

---

## 5. How to Test Both Map Types & Real GPS Accuracy
1. **Desktop / Mobile Browser (`http://localhost:8082` or HTTPS Dev Tunnel):**
   - Open the **Map** tab -> confirm Satellite imagery renders by default (`Satellite` toggle active).
   - Tap **Normal** -> verify road map & street labels appear; tap **Satellite** -> verify aerial tiles return.
   - Switch to **Home** and back to **Map** -> confirm default resets to **Satellite**.
2. **Physical Android / iOS Device (True Satellite GPS Verification):**
   - Add your API keys to `.env` (`GOOGLE_MAPS_ANDROID_API_KEY` / `GOOGLE_MAPS_IOS_API_KEY`, see [.env.example](file:///D:/FindMyCrew/.env.example) and [GPS_CONFIGURATION.md](file:///D:/FindMyCrew/GPS_CONFIGURATION.md)).
   - Run `npx expo prebuild` and `npx expo run:android` (or `npx expo run:ios` on macOS) on a physical phone outdoors.
   - Grant **Precise** foreground location when prompted; watch **Location Accuracy** refine into green **High accuracy (`<= 20 meters`)** and test disabling **Precise Location**, toggling device GPS off, toggling **Refresh** vs **Recenter**, and toggling **Satellite** <-> **Normal**.
