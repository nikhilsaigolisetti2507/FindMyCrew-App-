# FindMyCrew — False "Background Tracking Restricted" Warning Fix Report

Date: 2026-12-17
Workspace: `D:\FindMyCrew`

---

## 1. Root Cause Analysis

1. **Conflation of Android "Allow background usage = ON" with `PowerManager.isIgnoringBatteryOptimizations()`:**
   - On Android 12–15 (including ColorOS / OxygenOS devices such as `CPH2707`), **Settings → App info → App battery usage → Allow background usage = ON** defaults to **Optimized** mode (`ActivityManager.isBackgroundRestricted() == false`, non-restricted `UsageStatsManager` standby bucket).
   - `PowerManager.isIgnoringBatteryOptimizations(packageName)` returns `true` **only** for the explicit **Unrestricted** Doze exemption — it always returns `false` in **Optimized** mode even when background usage is turned **ON**.
   - Previously, `FindMyCrewLocationModule.getNativeSyncStatus()` only inspected `isIgnoringBatteryOptimizations()`, and `LiveMapScreen.tsx` treated `!batteryOptimizationIgnored` as restricted (`"Background Tracking Restricted" / "Background Tracking Setup Needed"`).

2. **Stale Service Status Check:**
   - `FindMyCrewLocationModule.getNativeSyncStatus()` read `SyncConfigPreferences.isServiceRunning(ctx)` (SharedPreferences flag) rather than verifying against `ActivityManager.getRunningServices(...)` whether `LocationTrackingForegroundService` is actually alive in foreground.

3. **Settings Deep-Link Destination:**
   - `FindMyCrewLocationModule.openBatteryOptimizationSettings()` previously launched `Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS` (global list of all apps) instead of opening FindMyCrew's own **App Info** page (`Settings.ACTION_APPLICATION_DETAILS_SETTINGS` for `package:com.findmycrew.app`), where Android displays **App battery usage → Allow background usage**.

---

## 2. Implemented Native & Frontend Fixes

### A. Native Android Inspection (`BatteryOptimizationInspector.kt` & `FindMyCrewLocationModule.kt`)
- Created [BatteryOptimizationInspector.kt](file:///d:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/location/BatteryOptimizationInspector.kt):
  - Inspects `ActivityManager.isBackgroundRestricted` (API 28+), `PowerManager.isIgnoringBatteryOptimizations()` (API 23+), `PowerManager.isPowerSaveMode`, `UsageStatsManager.appStandbyBucket` (`>= 45` for `STANDBY_BUCKET_RESTRICTED`), and manufacturer/brand OEM hints (`OnePlus`, `OPPO`, `realme`, `Xiaomi`, `Samsung`, `Vivo`, etc.).
  - Classifies status cleanly into `UNRESTRICTED`, `OPTIMIZED_ALLOWED` (`Allow background usage = ON`), `POWER_SAVE`, or `RESTRICTED` (`isBackgroundRestricted || appStandbyBucket >= 45`).
  - Reconciles foreground service liveness via `ActivityManager.getRunningServices(100)` looking specifically for `LocationTrackingForegroundService` (`info.foreground == true`) so stale SharedPreferences values cannot fake an active service.
- Updated [FindMyCrewLocationModule.kt](file:///d:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/location/FindMyCrewLocationModule.kt):
  - Exposed `backgroundRestricted`, `powerSaveMode`, `appStandbyBucket`, `batteryMode`, `oemAggressiveBatteryManagement`, `manufacturer`, and reconciled `serviceRunning` from `getNativeSyncStatus()`.
  - Updated `openBatteryOptimizationSettings()` to open FindMyCrew's package **App Info** (`ACTION_APPLICATION_DETAILS_SETTINGS`) directly with fallback to `ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS`, without silently altering system state or requesting Play-restricted manifest permissions.

### B. TypeScript State Classification & UI States (`A`–`E`)
- Updated [location.ts](file:///d:/FindMyCrew/src/types/location.ts) (`AndroidBackgroundBatteryMode` & `NativeBackgroundSyncStatus` optional diagnostic fields).
- Added pure classifier `resolveBackgroundWarningState(...)` in [backgroundTaskManager.ts](file:///d:/FindMyCrew/src/services/location/backgroundTaskManager.ts):
  - **State A (Background permission granted + `Allow background usage = ON` [Optimized or Unrestricted] + foreground service running):** Returns `{ kind: 'NONE' }` — **zero false restriction warning on Map**.
  - **State B (Background permission denied while user enabled background tracking):** Returns `PERMISSION_NEEDED` (`"Allow Background Location"` with `"Open Location Settings"`).
  - **State C1 (Hard restriction: `backgroundRestricted === true`, standby bucket `>= 45`, or `batteryMode === 'RESTRICTED'`):** Returns `BATTERY_RESTRICTED` (`"Background Usage Restricted"` -> `"Open App Battery Settings"`).
  - **State C2 (`powerSaveMode === true` while Optimized):** Returns non-blocking dismissible `BATTERY_ADVISORY` (`"Battery Saver Advisory"`).
  - **State D (Tracking unavailable or `serviceRunning === false` while enabled & permitted):** Returns `UNAVAILABLE` or `SERVICE_PAUSED` (`"Background Service Paused"` with `"Retry Service"` + `"App Settings"`).
  - **State E (User disabled Background Tracking):** Returns `{ kind: 'NONE' }` (Settings clearly displays `DISABLED` foreground-only state).
- Updated [LiveSyncContext.tsx](file:///d:/FindMyCrew/src/context/LiveSyncContext.tsx):
  - Added `retryBackgroundService()` action.
  - Refreshes `refreshBackgroundSyncStatus()` immediately on `AppState` `'active'` resume plus a `350ms` follow-up recheck so returning from Android Settings updates telemetry reliably without cached stale booleans.
- Updated [LiveMapScreen.tsx](file:///d:/FindMyCrew/src/screens/Map/LiveMapScreen.tsx) and [BackgroundOfflineStatusRows.tsx](file:///d:/FindMyCrew/src/components/settings/BackgroundOfflineStatusRows.tsx):
  - Wired `resolveBackgroundWarningState(...)`, Map focus telemetry refresh, dismissible Battery Saver advisory, direct `"Open App Battery Settings"` / `"Retry Service"` actions, and honest Optimized vs Unrestricted vs Restricted status labels in Settings & Profile.

---

## 3. Verification Results

| Check | Command | Observed Result |
| :--- | :--- | :--- |
| TypeScript | `npx tsc --noEmit` | `TSC_EXIT=0` (`0` errors) |
| Frontend Jest Suite | `npx jest --runInBand --watchAll=false` | **28/28 suites passed, 143/143 tests passed** (`0` failures, `0` skipped, including `finalPhysicalDeviceFixes.test.tsx` & `productionImprovements.test.tsx`) |
| Android Kotlin Unit Tests | `.\gradlew.bat :app:testDebugUnitTest :app:assembleRelease --no-daemon` | `SyncConfigPreferencesTest`: **6 tests, 0 failures, 0 skipped** |
| Android Release APK Build | `.\gradlew.bat :app:testDebugUnitTest :app:assembleRelease --no-daemon` | `GRADLE_EXIT=0`, built [app-release.apk](file:///d:/FindMyCrew/android/app/build/outputs/apk/release/app-release.apk) (`111,865,670` bytes, `12/17/2026 6:42:37 PM`) |
| Local Backend Health | `GET http://127.0.0.1:8080/api/health` | `200 OK`, `"status":"UP"`, `"demoEnabled":false` |
| Physical Android Verification | `adb devices -l` | `List of devices attached` = **empty (`0` devices connected)** |

### Honest Physical-Device Status & Verification Steps Required on Device

- **Physical verification could not be executed in this environment because `adb devices -l` reported zero attached Android devices (`IMPLEMENTED, DEVICE VERIFICATION PENDING` for live hardware behavior).**
- Once the physical Android phone (e.g., `CPH2707`) is connected via USB Debugging / ADB, install the newly built APK and verify end-to-end:
  ```powershell
  adb install -r D:\FindMyCrew\android\app\build\outputs\apk\release\app-release.apk
  ```
  1. Enable **Settings → Background Tracking = ENABLED** in FindMyCrew and confirm `"Allow all the time"` location permission.
  2. With Android **App battery usage → Allow background usage = ON** (default **Optimized**), open FindMyCrew **Map** and verify **no** `"Background Tracking Restricted"` warning appears; confirm Settings shows **`ENABLED • Active`** and `"Allow background usage: ON (Optimized)"`.
  3. Toggle Android **App battery usage → Allow background usage = OFF**, return to FindMyCrew **Map**, and verify `AppState` resume immediately detects `backgroundRestricted == true` and surfaces `"Background Usage Restricted"`; turn it back **ON** and return to confirm the warning clears automatically.
  4. Start live sharing, verify persistent notification, lock screen for several minutes, remove app from Recents (without Android Force Stop), confirm backend receives fresh live coordinates from another crew member view (`LIVE` -> `STALE` -> `OFFLINE` transitions only when actually halted). *(Note: Android Force Stop in System App Info intentionally terminates processes across all Android OEMs and does not permit background execution.)*
