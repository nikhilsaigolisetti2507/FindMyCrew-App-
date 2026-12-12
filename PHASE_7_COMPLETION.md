# FindMyCrew — Phase 7 Completion Report
**Phase 7: Native Background Location Tracking, Recent Apps Survival, Offline GPS Buffering & Automatic Synchronization**

## 1. Design Preservation & Web Transparency Guarantee
- Preserved customized Warm Light (`#FBF8F3` / `#FFFFFF`) and Sage Green (`#789579` / `#4F8460`) UI palette, typography, card styles, Satellite View default (`mapType="satellite"`), and 3-state collapsible `MapMemberSheet`.
- Explicitly enforced truthful platform boundaries: when running on Web (`Platform.OS === 'web'`), FindMyCrew surfaces `BROWSER_BACKGROUND_LIMITATION_NOTICE` in Settings (`Background Tracking -> Foreground Only`) and does not claim a browser tab guarantees background or closed-tab tracking.

---

## 2. Architecture & Key Implementations

### A. Backend (Java 21 / Spring Boot + Flyway + JPA + STOMP WebSocket)
- **Flyway Migration ([V4__phase7_offline_batch_sync.sql](file:///D:/FindMyCrew/backend/src/main/resources/db/migration/V4__phase7_offline_batch_sync.sql))**:
  - Added `is_buffered BOOLEAN NOT NULL DEFAULT FALSE` to `user_latest_locations`.
  - Created `synced_location_fixes (id, user_id, client_fix_id, device_timestamp, synced_at)` with `UNIQUE (user_id, client_fix_id)` deduplication constraint and `idx_slf_user_synced_at` index (stores zero raw route trail coordinates, only fix ID tokens purged on stop sharing or after 48h).
- **Status Model ([MemberLocationStatus.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/model/MemberLocationStatus.java), [UserLatestLocation.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/model/UserLatestLocation.java), [MemberLocationDto.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/dto/MemberLocationDto.java))**:
  - Added `BUFFERED` status and `buffered` boolean flag cleanly distinguishing newly synchronized offline points from real-time `LIVE`, aged `STALE`, and disconnected `OFFLINE` states.
- **Authenticated Offline Batch Endpoint ([LocationController.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/controller/LocationController.java), [LocationService.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/service/LocationService.java))**:
  - `POST /api/locations/sync-batch` accepts `LocationBatchSyncRequest` (`1..500` `OfflineLocationPointRequest` items).
  - Enforces sharing consent (`403 SHARING_NOT_ENABLED` if OFF) and active room membership.
  - Sorts incoming points chronologically by `(deviceTimestamp, updateSequence)`.
  - Validates coordinates, accuracy, speed, heading, and 24-hour retention cutoff (`LocationProperties.maxOfflineBatchAgeHours = 24`).
  - Deduplicates idempotently via `SyncedLocationFixRepository`.
  - Never allows older buffered fixes to overwrite newer `UserLatestLocation` timestamps (`ignoredOlderCount`).
  - Sets `buffered = true` on `UserLatestLocation`, marks session active (`markUserActiveViaUpdate`), and broadcasts `LOCATION_UPDATED` over `/topic/rooms/{roomId}/locations`.
  - Purges `synced_location_fixes` and clears `buffered` when `stopSharing` executes.

### B. Expo Prebuild & Native Configuration ([app.json](file:///D:/FindMyCrew/app.json))
- Installed SDK-58 compatible dependencies in [package.json](file:///D:/FindMyCrew/package.json): `expo-task-manager ~58.0.15`, `@react-native-community/netinfo 12.0.1`, `expo-sqlite ~58.0.19`, `expo-notifications ~58.1.11`.
- Enabled `isIosBackgroundLocationEnabled: true`, `isAndroidBackgroundLocationEnabled: true`, `isAndroidForegroundServiceEnabled: true`, Android runtime permissions (`ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `INTERNET`, `ACCESS_NETWORK_STATE`), and iOS `Info.plist` keys (`UIBackgroundModes: ["location", "fetch"]`, `NSLocationAlwaysAndWhenInUseUsageDescription`, `NSLocationAlwaysUsageDescription`).
- Generated `android/` native project via `npx expo prebuild --no-install` (Windows Expo CLI skips `ios/` generation; requires macOS/Linux).

### C. Native Android Background Service, SQLite Offline Queue & WorkManager ([android/](file:///D:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/location))
- [SyncConfigPreferences.kt](file:///D:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/location/SyncConfigPreferences.kt): Stores active API base URL, Bearer JWT (strictly cleared on `stopBackgroundTracking` or notification Stop Sharing), and sharing state in private preferences, plus 24-hour retention helpers.
- [OfflineLocationDatabaseHelper.kt](file:///D:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/location/OfflineLocationDatabaseHelper.kt): Native Android `SQLiteOpenHelper` (`findmycrew_offline_locations.db`) storing offline GPS fixes up to 24 hours and 5,000 rows sorted chronologically.
- [OfflineLocationSyncHelper.kt](file:///D:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/location/OfflineLocationSyncHelper.kt): Decouples GPS collection from upload — buffers locally when offline (`ConnectivityManager`), drains chronological batches to `POST /api/locations/sync-batch` before sending `PUT /locations/update`, and triggers `WorkManager` on failure/offline.
- [OfflineLocationSyncWorker.kt](file:///D:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/location/OfflineLocationSyncWorker.kt): `androidx.work.Worker` constrained with `NetworkType.CONNECTED` and exponential backoff so offline queues auto-sync when connectivity returns even if UI is closed.
- [LocationTrackingForegroundService.kt](file:///D:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/location/LocationTrackingForegroundService.kt): `foregroundServiceType="location"` `START_STICKY` foreground service using `FusedLocationProviderClient` (`PRIORITY_HIGH_ACCURACY`), dynamic online/offline notification status (`FindMyCrew Live Location Active`), an explicit **Stop Sharing** notification action button, `ConnectivityManager.NetworkCallback` auto-flush, and best-effort `onTaskRemoved` Recent Apps safeguard.
- [LocationBootReceiver.kt](file:///D:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/location/LocationBootReceiver.kt): Restarts pending sync work and foreground service across `BOOT_COMPLETED` / `MY_PACKAGE_REPLACED` only when sharing consent remains active and OS permissions remain granted.
- [FindMyCrewLocationModule.kt](file:///D:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/location/FindMyCrewLocationModule.kt) & [FindMyCrewLocationPackage.kt](file:///D:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/location/FindMyCrewLocationPackage.kt) registered in [MainApplication.kt](file:///D:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/MainApplication.kt) and [AndroidManifest.xml](file:///D:/FindMyCrew/android/app/src/main/AndroidManifest.xml).

### D. React Native Bridge, Expo TaskManager (iOS / Fallback), Offline Queue & UI
- [offlineLocationQueue.ts](file:///D:/FindMyCrew/src/services/location/offlineLocationQueue.ts): Persistent `expo-sqlite` queue (`localStorage` fallback on Web) with 24-hour TTL, duplicate prevention, chronological ordering, and single-flight flush mutex.
- [backgroundTaskManager.ts](file:///D:/FindMyCrew/src/services/location/backgroundTaskManager.ts): Top-level `TaskManager.defineTask` (`FINDMYCREW_BACKGROUND_LOCATION_TASK`) for iOS Core Location background waking + unified coordinator bridging `FindMyCrewLocationModule` on Android and cleaning queues/tasks unconditionally on `stop()`.
- [locationPermissionService.ts](file:///D:/FindMyCrew/src/services/location/locationPermissionService.ts) & [locationService.ts](file:///D:/FindMyCrew/src/services/location/locationService.ts): Added `requestBackgroundPermission()`, `ensureNotificationPermission()`, and wired `startBackgroundTracking` / `stopBackgroundTracking`.
- [LocationContext.tsx](file:///D:/FindMyCrew/src/context/LocationContext.tsx) & [LiveSyncContext.tsx](file:///D:/FindMyCrew/src/context/LiveSyncContext.tsx): Real native/web connectivity via `@react-native-community/netinfo`, offline GPS buffering without advancing sent refs on failure, automatic offline -> online queue flush, native event listeners (`FindMyCrewNativeSharingStopped`, `FindMyCrewNativeQueueSynced`), and logout/stop-sharing cleanup.
- UI Updates preserving customized colors: [BackgroundOfflineStatusRows.tsx](file:///D:/FindMyCrew/src/components/settings/BackgroundOfflineStatusRows.tsx), [SettingsScreen.tsx](file:///D:/FindMyCrew/src/screens/Settings/SettingsScreen.tsx), [LiveMapScreen.tsx](file:///D:/FindMyCrew/src/screens/Map/LiveMapScreen.tsx), [MapMemberSheet.tsx](file:///D:/FindMyCrew/src/components/map/MapMemberSheet.tsx), [MemberMarkerPin.tsx](file:///D:/FindMyCrew/src/components/map/MemberMarkerPin.tsx), and [MemberDetailsScreen.tsx](file:///D:/FindMyCrew/src/screens/Map/MemberDetailsScreen.tsx).

---

## 3. Verification Results Observed
- **Backend (`mvn test`)**: **10/10 passed, 0 failures, 0 errors** (includes Flyway `V4` migration and `offlineBatchSyncChronologicalDedupNeverOverwritesNewerAndBroadcastsBufferedStatus`).
- **Frontend TypeScript (`npx tsc --noEmit`)**: **0 errors**.
- **Frontend Jest (`npm test -- --watchAll=false`)**: **8/8 suites passed, 46/46 tests passed** (includes new `backgroundOfflinePhase7.test.tsx`).
- **Live Servers Verified End-to-End**:
  - Spring Boot on port `8080`: `GET /api/health` returned `UP`, `POST /api/locations/sync-batch` accepted chronological points & rejected >24h expired point (`status=BUFFERED`, `buffered=True`), duplicate upload returned `accepted=0 duplicates=2`, and `stopSharing` + room cleanup succeeded.
  - Expo Web on port `8081`: responded `HTTP 200`.

## 4. Known Environment Gaps / Hardware Items Not Tested Here
- **Native Android Kotlin Gradle Compilation / APK Build**: `./gradlew :app:compileDebugKotlin :app:testDebugUnitTest` failed with `[CXX1101] NDK at ...\Sdk\ndk\27.1.12297006 did not have a source.properties file` because this Windows workstation's Android SDK (`C:\Users\nikhi\AppData\Local\Android\Sdk`) currently lacks `platforms;android-37`, `build-tools;37.0.0`, CMake, and a completed NDK `27.1.12297006` installation. Installing those via Android Studio SDK Manager (or running EAS Build) is required to build the APK and run `SyncConfigPreferencesTest.kt`.
- **Native iOS Prebuild & Xcode Build**: `npx expo prebuild --platform ios` was skipped by Expo CLI on Windows (`Run npx expo prebuild again from macOS or Linux to generate the iOS project`).
- **Physical Device Hardware Testing**: Multi-device real GPS tests (locked screen, Recent Apps swipe-away on Android OEMs, airplane mode / mobile data off -> on sync with `FusedLocationProviderClient` and Core Location) could not be run on physical phones in this desktop environment.
