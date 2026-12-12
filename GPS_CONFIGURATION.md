# FindMyCrew — GPS & Google Maps Configuration Guide (Phase 4)

## 1. Official Map Provider: Google Maps

FindMyCrew uses **Google Maps** across native and web surfaces:

- **Native Android & iOS ([InteractiveMap.native.tsx](file:///D:/FindMyCrew/src/components/map/InteractiveMap.native.tsx)):**
  - Uses `react-native-maps` (`1.29.11`) with `provider={PROVIDER_GOOGLE}`.
  - Applies warm light map styling via `LIGHT_MAP_STYLE` ([mapStyle.ts](file:///D:/FindMyCrew/src/theme/mapStyle.ts)).
  - Renders a `<Circle>` accuracy radius around the detected device location, `<CurrentLocationMarker>` ([CurrentLocationMarker.tsx](file:///D:/FindMyCrew/src/components/map/CurrentLocationMarker.tsx)) for your GPS position, and supports future friend profile markers via `<MemberMarkerPin>`.
- **Web Browser ([InteractiveMap.tsx](file:///D:/FindMyCrew/src/components/map/InteractiveMap.tsx)):**
  - When `EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY` (or `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`) is configured in `.env`, loads Google Maps JavaScript API (`maps.googleapis.com/maps/api/js`), applies `LIGHT_MAP_STYLE`, renders accuracy `google.maps.Circle`, and mounts interactive circular `OverlayView` markers.
  - When no Web API key is configured, falls back cleanly to a live keyless Google Maps web embed centered on detected coordinates (or global view when awaiting GPS lock) without hardcoding keys or faking user coordinates.

---

## 2. Environment Variables (No Hardcoded Keys)

API keys are never committed to source control. Copy [.env.example](file:///D:/FindMyCrew/.env.example) to `.env` and fill in the keys you need:

```env
# Web Google Maps JavaScript SDK (restrict by HTTP referrer in Google Cloud)
EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY=

# Optional cross-platform fallback key during local development
EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=

# Native build-time SDK keys consumed by app.config.ts
GOOGLE_MAPS_ANDROID_API_KEY=
GOOGLE_MAPS_IOS_API_KEY=
```

[app.config.ts](file:///D:/FindMyCrew/app.config.ts) reads `GOOGLE_MAPS_ANDROID_API_KEY` and `GOOGLE_MAPS_IOS_API_KEY` from the environment and passes them into:
- `expo.android.config.googleMaps.apiKey`
- `expo.ios.config.googleMapsApiKey`
- The `react-native-maps` Expo config plugin (`androidGoogleMapsApiKey`, `iosGoogleMapsApiKey`), which configures Android's `com.google.android.geo.API_KEY` manifest metadata and iOS `GMSServices.provideAPIKey(...)` during prebuild.

---

## 3. Google Cloud Console Setup

1. Create or select a project in **Google Cloud Console** with billing enabled.
2. Enable the required APIs:
   - **Maps SDK for Android**
   - **Maps SDK for iOS**
   - **Maps JavaScript API** (for interactive Web SDK markers/circles)
3. Create restricted API keys under **APIs & Services → Credentials**:
   - **Android Key:** Restrict to Android apps using package name `com.findmycrew.app` and your debug/release SHA-1 signing fingerprint.
   - **iOS Key:** Restrict to iOS apps using bundle identifier `com.findmycrew.app`.
   - **Web Key:** Restrict by HTTP referrers (`http://localhost:8082/*`, `https://*.devtunnels.ms/*`, and your production domain).

---

## 4. Building & Testing GPS

### Web Testing (Desktop or Mobile Browser)
- Geolocation in browsers requires a **secure context** (`https://...` such as a VS Code Dev Tunnel or `http://localhost:8082`).
- Note: Desktop browsers estimate location via Wi-Fi/IP triangulation and may omit `speed`/`altitude`/`heading` (returned as `null` and displayed honestly as `Unavailable`).

### Physical Android / iOS Device Testing (True Hardware GPS)
> Note: Expo Go may use default map binaries or lack custom native Google Maps keys on iOS; use an **Expo Development Build** (`npx expo prebuild` / EAS Build) for full Google Maps SDK verification with your API keys.

```powershell
# Generate native android/ and ios/ projects with environment Google Maps keys injected:
Set-Location 'D:\FindMyCrew'
npx expo prebuild

# Run on connected Android physical device or emulator:
npx expo run:android

# Run on iOS (macOS / Xcode):
npx expo run:ios
```

### Physical Device vs. Simulator Verification Checklist
1. **First-time prompt:** Confirm explanation modal appears before OS dialog; accept foreground permission and confirm real lat/lng/accuracy/timestamp appear.
2. **Manual Refresh:** Tap the Refresh control on the Map screen or **Refresh Current GPS** on Member Details; verify timestamp updates and accuracy reflects live satellite/Wi-Fi signal.
3. **GPS Disabled:** Turn off device Location Services; confirm *"Location services are disabled. Please enable GPS in your device settings."* renders and **Open GPS Settings** works.
4. **Denied / Permanently Denied:** Deny location access twice on Android (or deny in iOS/Browser); confirm **Open Settings** recovery works when returning to the app via `AppState`.
5. **Lifecycle & Offline GPS:** Background/foreground the app or open the Map outdoors/offline; confirm listener detaches in background and hardware GPS resolves coordinates without needing internet access for the GPS fix itself.
