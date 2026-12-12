# FindMyCrew – Production Readiness Checklist (Phase 8)

This document details configuration required outside the local development environment before releasing FindMyCrew to Google Play, Apple App Store, or a hosted cloud deployment.

## 1. Backend HTTPS / TLS & Environment Configuration

Run the Spring Boot backend with `SPRING_PROFILES_ACTIVE=prod`:

- **Required Environment Variables (never commit to Git):**
  - `DB_URL` (`jdbc:postgresql://<host>:5432/findmycrew`)
  - `DB_USERNAME` / `DB_PASSWORD`
  - `JWT_SECRET` (minimum 64 random hex/base64 characters)
  - `JWT_EXPIRATION_MS=900000` (15-minute short-lived access tokens paired with 30-day rotating refresh tokens)
  - `JWT_REFRESH_EXPIRATION_MS=2592000000`
  - `CORS_ALLOWED_ORIGINS=https://findmycrew.app` (never wildcard `*` when credentials are enabled)
  - `DEMO_MODE_ENABLED=false` (disable demo quick-login in production)
  - `PUSH_NOTIFICATIONS_ENABLED=true` (only after configuring FCM/APNs server credentials)
- **Reverse Proxy & TLS:** Terminate HTTPS (`443`) and `wss://` WebSocket upgrades behind Nginx / Caddy / Cloud Load Balancer forwarding `X-Forwarded-Proto` and `X-Forwarded-For` (`server.forward-headers-strategy: framework` in `application-prod.yml`).
- **Database Pool & Backups:**
  - `application-prod.yml` configures HikariCP (`maximum-pool-size: 20`, `minimum-idle: 5`, `leak-detection-threshold: 10000`) and Hibernate JDBC batching (`jdbc.batch_size: 25`).
  - Schedule automated daily PostgreSQL `pg_dump` backups plus WAL continuous archiving for Point-in-Time Recovery (PITR).
  - Run Flyway migrations cleanly (`V1` through `V5`) with dedicated least-privilege database roles.

## 2. Google Maps SDK & API Key Restrictions

- Restrict the **Android Maps SDK key** (`GOOGLE_MAPS_ANDROID_API_KEY`) by Android package name (`com.findmycrew.app`) and Play App Signing SHA-1 / SHA-256 fingerprint in Google Cloud Console.
- Restrict the **iOS Maps SDK key** (`GOOGLE_MAPS_IOS_API_KEY`) by bundle identifier (`com.findmycrew.app`).
- Restrict the **Web Maps JS key** (`EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY`) by exact HTTP referrers (`https://findmycrew.app/*`).
- Never commit API keys in `app.config.ts`, `.env`, or source files.

## 3. Mobile Native Builds (EAS / Gradle / Xcode)

1. **Android Release Build (`eas.json` `production` profile -> `.aab`):**
   - Generate a release upload keystore and store signing secrets in EAS Credentials or CI secrets.
   - Install Android SDK components (`platforms;android-37`, `build-tools;37.0.0`, `ndk;27.1.12297006`, `cmake`) if building locally with `./gradlew assembleRelease` or use `eas build --platform android --profile production`.
   - Test on physical Android devices (Samsung / Pixel / Xiaomi) for foreground-service persistent notification, swipe from Recent Apps, battery optimization exclusion prompt, offline SQLite queue, and WorkManager reconnect flush.
2. **iOS Release Build (requires macOS + Xcode):**
   - Run `npx expo prebuild --platform ios` on macOS, or build via `eas build --platform ios --profile production`.
   - Enable Background Modes (`location`, `fetch`, `remote-notification`) in Xcode Signing & Capabilities.
   - Supply APNs `.p8` key and verify background Core Location delivery on a physical iPhone.

## 4. Push Notifications Setup (FCM & APNs)

- Place Android `google-services.json` (git-ignored) and configure Firebase Cloud Messaging credentials on the backend server.
- Configure Apple Push Notification service (`.p8` Auth Key) for iOS.
- Until provider credentials are supplied and `PUSH_NOTIFICATIONS_ENABLED=true` is set, FindMyCrew persists privacy-safe alerts cleanly in the database inbox (`user_notifications`) and marks push dispatchers disabled without error or exposing GPS coordinates in notification previews.
