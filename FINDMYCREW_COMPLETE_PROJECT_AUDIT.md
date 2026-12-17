# FindMyCrew – Complete Technical Audit & Remediation Report

> **Audit Scope:** Full-stack repository audit, confirmed defect remediation, automated regression test verification, and production-readiness assessment across the React Native / Expo frontend (`src/`), native Android Kotlin / Gradle modules (`android/`), and Spring Boot 3.5 / Java 21 backend (`backend/`).

---

## 1. Architecture & Dependency Overview

### 1.1 Frontend Stack (`D:\FindMyCrew\src`)
- **Framework:** React Native + Expo SDK (`App.tsx`, React Navigation stack + bottom tabs via `RootNavigator.tsx` & `MainTabsNavigator.tsx`).
- **State Contexts:** `ThemeContext` (Warm Light & Sage Green default preserved), `ToastContext`, `AuthContext`, `CrewContext`, `LocationContext`, `LiveSyncContext`, `ChatContext`.
- **Networking:** `src/services/api/httpClient.ts` (environment-aware URL resolution for Web/Metro proxy `/api`, Android emulator `10.0.2.2:8080`, Android physical device `EXPO_PUBLIC_ANDROID_PHYSICAL_API_BASE_URL`, and Dev Tunnels; single-flight token refresh & single-device session invalidation), `src/services/websocket/locationWebSocketClient.ts` (STOMP over WebSocket client with auto-reconnect, `/topic/rooms/{roomId}/locations`, `/topic/rooms/{roomId}/chat`, `/topic/users/{userId}/session`, and `/topic/users/{userId}/notifications`).
- **Maps & Routing:** `InteractiveMap.native.tsx` / `InteractiveMap.tsx` (Google Maps `MapType.SATELLITE` default, multi-member live markers, shared room destination markers, OSRM / Google Directions road-following routes via `placesAndDirectionsService.ts`).
- **Offline Storage & Media:** `offlineLocationQueue.ts` (24-hour SQLite queue via `expo-sqlite`), `imageCompression.ts`, `chatImageDownload.ts`, `smartNotificationService.ts` (`expo-notifications`).

### 1.2 Native Android Stack (`D:\FindMyCrew\android`)
- **Gradle & Tooling:** `compileSdk 37`, `targetSdk 36`, `minSdk 24`, `kotlin 2.2.10`, WorkManager `androidx.work:work-runtime-ktx:2.9.1`, Room `2.5.0`, SQLite `2.3.0`, Startup `1.1.1`, `android.enableMinifyInReleaseBuilds=true`.
- **Custom Native Modules (`com.findmycrew.app`):**
  - `LocationTrackingForegroundService.kt`: FusedLocationProviderClient foreground location tracking with persistent notification, 45s stationary heartbeat, and connectivity recovery sync.
  - `OfflineLocationDatabaseHelper.kt` & `OfflineLocationSyncHelper.kt`: Native SQLite offline fix queue (`24h` retention window) + HTTP batch sync (`/api/locations/sync-batch`) + synchronous refresh token rotation.
  - `OfflineLocationSyncWorker.kt`: WorkManager network-connected background retry worker.
  - `LocationBootReceiver.kt`: Restores active sharing service after device reboot if sharing consent and permissions remain valid.
  - `FindMyCrewLocationModule.kt` & `FindMyCrewMediaModule.kt`: React Native bridge for background tracking control and scoped `MediaStore` (`Pictures/FindMyCrew`) photo downloads.

### 1.3 Backend Stack (`D:\FindMyCrew\backend`)
- **Runtime:** Spring Boot `3.5.0`, Java `21` (compiled on JDK `26.0.1` target `21`), Maven project (`findmycrew-backend`).
- **Database & Migrations:** Flyway migrations `V1` through `V12` (`postgresql-schema.sql` serves as reference doc; authoritative schema is `src/main/resources/db/migration/V1..V12`); dev/test H2 PostgreSQL-compatible mode and production PostgreSQL (`application-prod.yml`).
- **Security:** Stateless JWT with `jti` revocation (`revoked_access_tokens`), `active_session_id` single-active-device enforcement (`V12`), refresh token rotation (`refresh_tokens`), BCrypt password hashing + password history (`V9`), CORS strict origin allowlist (`CorsProperties.java`), `RateLimitingFilter` fixed-window rate limits, STOMP `StompAuthChannelInterceptor` + `OutboundRoomSecurityInterceptor`.

---

## 2. Critical & High Findings Identified & Fixed

### Defect 1 (CRITICAL — Android): `ForegroundServiceDidNotStartInTimeException` on `LocationTrackingForegroundService`
- **Root Cause:**
  1. In [LocationTrackingForegroundService.kt](file:///D:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/location/LocationTrackingForegroundService.kt#L75-L135), `onStartCommand()` previously called `promoteToForeground(buildNotification())` *after* calling `OfflineLocationDatabaseHelper.getInstance(this).getPendingCount()` (`@Synchronized` writable SQLite DB + prune delete + count query) and `ConnectivityManager` synchronously on the main UI thread. Contention on the SQLite lock or slow startup I/O could stall `startForeground()` beyond Android's 5-second timeout.
  2. When invoked with `ACTION_SYNC_NOW` while `!isSharingEnabled`, `onStartCommand()` previously called `stopSelfSafely()` without calling `startForeground()`, triggering `ForegroundServiceDidNotStartInTimeException` on Android 8–15 when started via `startForegroundService()`.
  3. `onTaskRemoved()` previously scheduled `PendingIntent.getForegroundService(...)` even on Android 12+ (`API 31+`), where background alarm foreground-service starts throw `ForegroundServiceStartNotAllowedException`.
- **Fix Applied:**
  - Added zero-I/O `buildImmediateNotification()` and called `promoteToForeground(buildImmediateNotification())` immediately in `onStartCommand()` whenever runtime location permission is held, moving `OfflineLocationSyncHelper` + `refreshNotificationStatus()` strictly onto `ioExecutor`.
  - Delegated sync to `OfflineLocationSyncWorker.enqueueNetworkSync(applicationContext)` if `ACTION_SYNC_NOW` arrives when sharing is off (after brief foreground promotion) or when location permission is absent.
  - Guarded `onTaskRemoved()` so Android 12+ (`Build.VERSION.SDK_INT >= Build.VERSION_CODES.S`) relies on `START_STICKY` + `OfflineLocationSyncWorker.enqueueNetworkSync` rather than background `PendingIntent.getForegroundService(...)`.

### Defect 2 (CRITICAL — Android Release / R8): WorkManager `WorkDatabase` & Native Media Module Release ProGuard Hardening
- **Root Cause:** With `android.enableMinifyInReleaseBuilds=true` in `android/gradle.properties`, [proguard-rules.pro](file:///D:/FindMyCrew/android/app/proguard-rules.pro#L14-L45) kept `com.findmycrew.app.location.**`, `WorkDatabase_Impl`, and `InitializationProvider`, **but omitted** `com.findmycrew.app.media.**` (`FindMyCrewMediaModule` `@ReactMethod saveImageToPictures` needed for native chat photo downloads in release builds) and omitted `RoomOpenHelper$Delegate` / `androidx.sqlite.**` keep rules.
- **Fix Applied:** Added full R8 keep rules for `com.findmycrew.app.media.**`, `FindMyCrewMediaModule`, `* extends androidx.room.RoomOpenHelper$Delegate`, and `androidx.sqlite.**`.
- **Verification:** `:app:assembleRelease` succeeded cleanly, and R8 `seeds.txt` / `usage.txt` inspection confirmed `WorkDatabase_Impl`, `WorkManagerInitializer`, `InitializationProvider`, `FindMyCrewMediaModule`, `FindMyCrewLocationModule`, `LocationTrackingForegroundService`, and `OfflineLocationSyncWorker` are all retained and unstripped.

### Defect 3 (CRITICAL — Notifications): Missing Real-Time Notifications for Chat Text Messages, Chat Photos (`IMAGE`), and Real-Time Crew Invitations
- **Root Cause:**
  1. [RoomChatService.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/service/RoomChatService.java#L522-L530) persisted messages and published `/topic/rooms/{roomId}/chat` frames, but **never invoked** `NotificationService` for chat text messages, chat photos (`IMAGE`), or shared chat pins/destinations.
  2. [NotificationEventType.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/model/NotificationEventType.java#L3-L18) lacked `CHAT_MESSAGE` and `CHAT_IMAGE`.
  3. [NotificationService.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/service/NotificationService.java#L510-L545) saved `UserNotification` rows to the database (so notifications like `ROOM_INVITATION` were only visible after manual refresh or app restart) and never broadcast them over STOMP `/topic/users/{userId}/notifications`.
  4. [PushNotificationDispatcher.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/service/PushNotificationDispatcher.java#L51-L69) posted raw FCM device tokens directly to Expo's `exp.host` endpoint rather than filtering for Expo push tokens vs provider type.
  5. [smartNotificationService.ts](file:///D:/FindMyCrew/src/services/notifications/smartNotificationService.ts#L31-L180) did not configure `Notifications.setNotificationHandler` or Android notification channel `'findmycrew-alerts'`, never tried `getExpoPushTokenAsync`, and `CrewContext` never subscribed to live user notification events.
  6. [NotificationsScreen.tsx](file:///D:/FindMyCrew/src/screens/Notifications/NotificationsScreen.tsx#L77-L88) routed all notification taps to `RoomDetails` even when the alert was for a chat message or photo.
- **Fix Applied:**
  - Added `CHAT_MESSAGE` & `CHAT_IMAGE` to `NotificationEventType` and `"CHAT"` category mapping in [NotificationItemDto.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/dto/NotificationItemDto.java#L21-L27).
  - Added `@Lazy` `NotificationService` injection into `RoomChatService` and privacy-safe `notifyRoomChatMessage(...)` (excluding sender, `0L` cooldown so every message/photo notifies crew members, and hiding raw coordinates for `LOCATION_PIN` / `DESTINATION` chat alerts).
  - Added post-commit real-time STOMP delivery `/topic/users/{recipientUserId}/notifications` via [UserSessionEventPublisher.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/websocket/UserSessionEventPublisher.java#L68-L79) (with `@Lazy` injection to avoid WebSocket broker config circularity).
  - Updated [locationWebSocketClient.ts](file:///D:/FindMyCrew/src/services/websocket/locationWebSocketClient.ts#L247-L265) (`subscribeUserNotifications`), [CrewContext.tsx](file:///D:/FindMyCrew/src/context/CrewContext.tsx#L236-L276), [ChatContext.tsx](file:///D:/FindMyCrew/src/context/ChatContext.tsx#L454-L459), [AuthContext.tsx](file:///D:/FindMyCrew/src/context/AuthContext.tsx#L180-L195), and [NotificationsScreen.tsx](file:///D:/FindMyCrew/src/screens/Notifications/NotificationsScreen.tsx#L77-L95) so chat messages, chat photos, and crew invitations update the inbox immediately, trigger `'findmycrew-alerts'` OS notifications on Android/iOS (while suppressing banners for the currently open chat room), and navigate straight to `RoomChat` when tapped.

### Defect 4 (HIGH — Backend WebSocket Security): STOMP `/chat/delivered` Blocked by Channel Interceptor
- **Root Cause:** [StompAuthChannelInterceptor.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/websocket/StompAuthChannelInterceptor.java#L43-L48) allowed `ROOM_APP_PATTERN` only for `chat/(send|read)`, omitting `delivered`, even though `ChatWebSocketController` exposes `@MessageMapping("/rooms/{roomId}/chat/delivered")` and `ChatContext` calls `publishChatDelivered()`. Every STOMP delivery acknowledgment failed authorization.
- **Fix Applied:** Updated `ROOM_APP_PATTERN` to `chat/(send|read|delivered)` and authorized `/topic/users/{userId}/notifications` (self-only) in both [StompAuthChannelInterceptor.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/websocket/StompAuthChannelInterceptor.java#L43-L48) and [OutboundRoomSecurityInterceptor.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/websocket/OutboundRoomSecurityInterceptor.java#L25-L27).

### Defect 5 (HIGH — Android Security & Single-Device Session Enforcement): `allowBackup` + Native Session Eviction Handling
- **Root Cause:**
  1. [AndroidManifest.xml](file:///D:/FindMyCrew/android/app/src/main/AndroidManifest.xml#L25-L27) had `android:allowBackup="true"`, allowing unencrypted backup of `findmycrew_offline_locations.db` (GPS history) and `findmycrew_native_location_sync` preferences.
  2. [OfflineLocationSyncHelper.kt](file:///D:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/location/OfflineLocationSyncHelper.kt#L190-L245) returned `authRejected = true` on `401`/`403` without clearing native auth/sharing or notifying React Native on `SESSION_REPLACED` / `TOKEN_REVOKED`, and [OfflineLocationSyncWorker.kt](file:///D:/FindMyCrew/android/app/src/main/java/com/findmycrew/app/location/OfflineLocationSyncWorker.kt#L29-L35) returned `Result.success()` instead of `Result.failure()`.
- **Fix Applied:**
  - Set `android:allowBackup="false"` (`tools:replace="android:allowBackup"`) and default notification channel `findmycrew-alerts` in `AndroidManifest.xml`.
  - Added `isSessionEvictionResponse` + `handleNativeSessionEvicted` in `OfflineLocationSyncHelper.kt` to immediately clear native tokens, stop `LocationTrackingForegroundService`, cancel WorkManager sync (`Result.failure()`), and emit `FindMyCrewNativeSessionReplaced` to [backgroundTaskManager.ts](file:///D:/FindMyCrew/src/services/location/backgroundTaskManager.ts#L452-L492) & [AuthContext.tsx](file:///D:/FindMyCrew/src/context/AuthContext.tsx#L170-L185).

### Defect 6 (MEDIUM — Security & Android Permissions): `/api/rooms/join-by-qr` Rate Limiting & Scoped Storage Download Permission
- **Root Cause & Fix:**
  - [RateLimitingFilter.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/security/RateLimitingFilter.java#L131-L135): Added `/api/rooms/join-by-qr` to the `"invite"` brute-force rate limit bucket alongside `/api/rooms/join-by-code`.
  - [chatImageDownload.ts](file:///D:/FindMyCrew/src/services/media/chatImageDownload.ts#L148-L157): Stopped blocking Android API 29–32 devices with a `READ_EXTERNAL_STORAGE` prompt when writing into `Pictures/FindMyCrew` via scoped `MediaStore` insert (API 33+ still requests `READ_MEDIA_IMAGES` and API `< 29` requests `WRITE_EXTERNAL_STORAGE`).

---

## 3. Production & Architectural Notes (Non-Blocking Observations)

1. **Uploaded Media Lifecycle & Auth Model:** `GET /api/media/{mediaId}` is `permitAll()` (using unguessable UUID IDs + `X-Content-Type-Options: nosniff` + byte-signature validation in `MediaService`) so standard React Native `<Image source={{ uri }} />` renders across mobile/web cleanly without custom auth image loaders. `UploadedMedia` rows deleted via avatar replacement or `DELETE_FOR_EVERYONE` remain cleanly unreferenced unless a scheduled orphan-media cleanup job is added later.
2. **Remote Push Credentials vs Live Local/STOMP Notifications:** Real-time chat/photo/invitation notifications now persist in PostgreSQL/H2, deliver immediately via STOMP `/topic/users/{userId}/notifications`, and trigger local OS notifications on Android/iOS (`findmycrew-alerts` channel). True killed-app remote push (`FCM` / `APNs` / `Expo Push`) additionally requires Firebase `google-services.json`, Apple Push Notification entitlements, an EAS `projectId`, and `PUSH_NOTIFICATIONS_ENABLED=true` in production deployment env.
3. **Local Cleartext Exception Scope:** [network_security_config.xml](file:///D:/FindMyCrew/android/app/build/generated/localDevRes/xml/network_security_config.xml#L1-L8) sets `<base-config cleartextTrafficPermitted="false" />` and allows HTTP cleartext strictly for `192.168.55.101` and `10.0.2.2` configured in `.env`. Production EAS/store builds should unset dev IP env vars so only HTTPS APIs are targeted.
4. **Physical Device Execution Status:** No Android phone or emulator was connected over ADB during this session (`adb devices` returned zero devices), so runtime APK installation, recent-apps removal, offline airplane-mode buffering, and live Android OS notification shade rendering remain **BLOCKED** pending physical device access.
5. **Pre-existing UI & Theme Preservation:** Verified zero changes were made to the finalized Warm Light & Sage Green theme palette (`src/theme/`), Google Maps Satellite default (`InteractiveMap.native.tsx`), `MapMemberSheet`, or existing authentication/room/chat layouts.
