# FindMyCrew — Location Permission Guide (Phase 4)

## 1. Library & Platform Configuration

- **Location SDK:** `expo-location` (`~58.0.24`), wrapped by [locationPermissionService.ts](file:///D:/FindMyCrew/src/services/location/locationPermissionService.ts) and [locationService.ts](file:///D:/FindMyCrew/src/services/location/locationService.ts).
- **Android Manifest Permissions ([app.json](file:///D:/FindMyCrew/app.json)):**
  - `android.permission.ACCESS_COARSE_LOCATION`
  - `android.permission.ACCESS_FINE_LOCATION`
  - Foreground-only plugin flags: `isAndroidBackgroundLocationEnabled: false`, `isAndroidForegroundServiceEnabled: false` (`ACCESS_BACKGROUND_LOCATION` and foreground-service tracking are deferred to Phase 7).
- **iOS `Info.plist` Usage Description ([app.json](file:///D:/FindMyCrew/app.json)):**
  - `NSLocationWhenInUseUsageDescription`: `"FindMyCrew needs access to your location so you can see your position on the map and share your location with your selected crew when you choose to enable sharing."`
  - `isIosBackgroundLocationEnabled: false` (`Always` / background updates are deferred to Phase 7).

---

## 2. Consent-First Permission Flow

FindMyCrew **never** triggers an operating-system permission dialog silently without explanation:

1. Opening the Live Map ([LiveMapScreen.tsx](file:///D:/FindMyCrew/src/screens/Map/LiveMapScreen.tsx)) or requesting GPS in Settings ([SettingsScreen.tsx](file:///D:/FindMyCrew/src/screens/Settings/SettingsScreen.tsx)) first inspects `getPermissionDetails()` passively.
2. When permission status is `UNDETERMINED`, [LocationContext.tsx](file:///D:/FindMyCrew/src/context/LocationContext.tsx) displays an explanation modal (`Allow Location Access?`) containing:
   > *"FindMyCrew needs access to your location so you can see your position on the map and share your location with your selected crew when you choose to enable sharing."*
3. Only after tapping **Allow Location** does the app invoke `ExpoLocation.requestForegroundPermissionsAsync()`.

---

## 3. Supported Permission & Service States

| State (`LocationPermissionState`) | Meaning | App Behavior & Recovery Action |
|---|---|---|
| `UNDETERMINED` | Not yet requested | Displays rationale card with **Allow Location** button |
| `FOREGROUND_GRANTED` | Granted while using app | Enables foreground GPS lookup & map marker |
| `BACKGROUND_GRANTED` | OS already allows Always access | Detected read-only; Phase 4 uses foreground updates only |
| `DENIED` | Denied once, OS allows re-prompt | Explains need and offers **Allow Location** retry |
| `PERMANENTLY_DENIED` | Blocked / "Don't ask again" / Web site denied | Displays **Open Settings** button (`Linking.openSettings()`, Android location intent, or browser site-permission guidance) |
| `SERVICES_DISABLED` | App permission granted, device GPS/Location toggle OFF | Displays *"Location services are disabled. Please enable GPS in your device settings."* + **Open GPS Settings** & **Retry** |
| `UNSUPPORTED` | No geolocation hardware / insecure Web context (`!window.isSecureContext`) | Shows safe unavailable state without crashing |

---

## 4. Foreground Lifecycle & Privacy Separation

- **Focus-Scoped Listeners:** [useCurrentLocation.ts](file:///D:/FindMyCrew/src/hooks/useCurrentLocation.ts) acquires a foreground `watchPositionAsync` listener (`timeInterval: 5000` ms, `distanceInterval: 8` m) **only** when the Map screen is focused and `AppState === 'active'`. Leaving the Map or backgrounding the app immediately unsubscribes the GPS listener.
- **Settings Resume Detection:** Returning to the foreground triggers an `AppState` `'active'` permission re-check so changes made in Android/iOS Settings take effect immediately.
- **Privacy Guarantee (Device GPS vs. Crew Sharing):** Granting device GPS permission **never** turns on room sharing. Crew sharing remains **OFF** by default in [SettingsScreen.tsx](file:///D:/FindMyCrew/src/screens/Settings/SettingsScreen.tsx) and no coordinates are transmitted to the backend in Phase 4.
