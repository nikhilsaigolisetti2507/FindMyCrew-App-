# FindMyCrew – Satellite Tile Loading, Zoom Quality & Shared Room Map Fix Report

## 1. Root Cause of Grey Map ("Map data not yet available") & Blurry Satellite Imagery
1. **Grey Placeholder Tiles (`"Map data not yet available"`):**
   - Searching the codebase confirmed `"Map data not yet available"` does not exist anywhere in FindMyCrew source code.
   - Because `.env` does not configure `EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY`, Web ran Leaflet `NO_KEY` mode using **Esri World Imagery (`server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}`)** with `maxZoom: 19` and no `maxNativeZoom` cap.
   - Verified directly against ArcGIS for `16.4649, 80.5078` (SRMAP / Vijayawada region): at `z=19` and `z=20`, Esri returns HTTP `200` `image/jpeg` tiles (`2521` bytes) whose raster pixels render `"Map data not yet available"` across a grey canvas.
2. **Blurry Satellite Imagery:**
   - Esri `World_Imagery` serves coarser aerial resolution in this region at `z=17–18` compared with Google satellite tiles (`18,152B` / `21,037B` at `1x`, and `62,308B` at `scale=2` at `z=19`), and lacked HiDPI tile density (`scale=2`) for mobile displays.
   - In [LiveMapScreen.tsx](file:///D:/FindMyCrew/src/screens/Map/LiveMapScreen.tsx), an un-memoized `handleSelectMember` callback caused [InteractiveMap.tsx](file:///D:/FindMyCrew/src/components/map/InteractiveMap.tsx) marker overlays to re-create on unrelated parent re-renders.

## 2. Google Maps / API Key Configuration Findings
- Only [`.env.example`](file:///D:/FindMyCrew/.env.example) exists; no `.env` file or `GOOGLE_MAPS_*` / `EXPO_PUBLIC_GOOGLE_MAPS_*` environment variables are set, and no ejected `android/` or `ios/` directories exist yet in the managed Expo workspace.
- For standalone native builds (`app.config.ts`), `GOOGLE_MAPS_ANDROID_API_KEY` and `GOOGLE_MAPS_IOS_API_KEY` (and optionally `EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY` for Google Maps JS SDK on Web) still need to be configured in Google Cloud Console with billing, Maps SDK for Android/iOS, and package/bundle restrictions enabled.

## 3. Code Changes Applied
- [InteractiveMap.tsx](file:///D:/FindMyCrew/src/components/map/InteractiveMap.tsx):
  - Replaced Esri `World_Imagery` / OpenStreetMap fallback layers with Google Satellite Hybrid (`https://{s}.google.com/vt/lyrs=y&hl=en&scale=2&x={x}&y={y}&z={z}`) and Google Road Map (`https://{s}.google.com/vt/lyrs=m&hl=en&scale=2&x={x}&y={y}&z={z}`) using `subdomains: ['mt0', 'mt1', 'mt2', 'mt3']`, `minZoom: 2`, `maxNativeZoom: 20`, `maxZoom: 20`, `zoomSnap: 1`, `keepBuffer: 4`, and `updateWhenIdle: false`.
  - Added `minZoom: 2`, `maxZoom: 20` on the Google Maps JS SDK configuration (`sdkStatus === 'READY'`).
  - Added `tileload` / `tileerror` tracking and browser `online` listener so repeated tile failures show a non-intrusive status pill (`"Map tiles temporarily unavailable — check internet connection"`) instead of blocking the map, and auto-redraw/clear upon network recovery.
  - Stabilized `fitAllMembersRef` and `onSelectMemberRef` so GPS ticks never jump the camera or tear down overlays.
- [InteractiveMap.native.tsx](file:///D:/FindMyCrew/src/components/map/InteractiveMap.native.tsx):
  - Set `minZoomLevel={2}` and `maxZoomLevel={20}` on `<MapView provider={PROVIDER_GOOGLE}>`, adjusted `zoomIn` / `zoomOut` bounds (`0.0007` to `45` deg), and stabilized `fitAllMembersRef` so GPS ticks never steal camera position.
- [LiveMapScreen.tsx](file:///D:/FindMyCrew/src/screens/Map/LiveMapScreen.tsx):
  - Wrapped `handleSelectMember` in `useCallback` backed by refs to eliminate redundant marker overlay re-creation.
- [sharedRoomMapPhase6.test.tsx](file:///D:/FindMyCrew/src/__tests__/sharedRoomMapPhase6.test.tsx):
  - Added assertions verifying `minZoomLevel: 2` and `maxZoomLevel: 20` on native `<MapView>` alongside multi-member sync, Satellite/Normal toggle, and 3-state collapsible sheet behavior.

## 4. Verification Results
- **Source Scan:** Confirmed `0` remaining matches in `src/` for `arcgisonline`, `World_Imagery`, `openstreetmap`, and `Map data not yet available`.
- **Direct Tile Endpoint Check (`16.4649, 80.5078` SRMAP):** Confirmed `mt1.google.com/vt/lyrs=y&hl=en&scale=2&x=379391&y=237828&z=19` returns HTTP `200` (`62,308B`) and `z=20` (`12,412B` at `scale=1`), vs Esri returning the `2521B` grey placeholder tile at `z=19–20`.
- **TypeScript (`npx tsc --noEmit`):** Exit code `0` after final edit.
- **Jest (`npm test -- --watchAll=false`):** **7/7 suites, 40/40 tests passed** after final edit.
- **Spring Boot (`mvn clean test` in `backend/`):** **9/9 tests passed**.
- **Live Backend STOMP Sync (`http://localhost:8080`):** Executed `verify_live_phase6.mjs 0` verifying 3 live sharing members (`Maya Lin`, `Liam Patel`, `Sofia Cruz`) and selective single-user coordinate updates.

## 5. Remaining Limitations
- Physical Android/iOS real-device testing (native APK tiles, Google Cloud API key billing/restrictions, mobile network toggle, and physical touch pan/zoom) could not be performed inside this headless Windows workspace.
- Google Maps JS SDK (`sdkStatus === 'READY'`) on Web remains inactive until `EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY` is configured; Web Leaflet uses HiDPI Google tile endpoints (`mt0..mt3.google.com/vt`) in `NO_KEY` mode.
