# FindMyCrew – Complete Backend Connection & CORS Fix Report

## 1. Exact Root Causes of Both Errors

### Error 1: `"Unable to complete cross-origin request from http://localhost:8081 to http://localhost:8080/api..."`
1. **Spring Boot was not running on port `8080`** when the Expo frontend was started on `http://localhost:8081`.
2. In browsers, `fetch('http://localhost:8080/api/...')` throws the exact same `TypeError: Failed to fetch` for both `ERR_CONNECTION_REFUSED` (port `8080` down) and a CORS rejection. Previously, [src/services/api/httpClient.ts](file:///D:/FindMyCrew/src/services/api/httpClient.ts) classified **every** cross-origin `fetch` network failure (`webOrigin !== targetOrigin`) directly as `CORS_ERROR` without checking whether the backend socket was actually listening, turning a "backend not running" condition into a misleading CORS error banner.
3. Backend CORS configuration was duplicated across [SecurityConfig.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/config/SecurityConfig.java) and [WebSocketConfig.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/config/WebSocketConfig.java) with wildcard `"*"` fallbacks, [application.yml](file:///D:/FindMyCrew/backend/src/main/resources/application.yml) omitted `https://findmycrew.app` by default, and [JwtAuthenticationFilter.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/security/JwtAuthenticationFilter.java) did not explicitly exclude `OPTIONS` preflight requests via `shouldNotFilter`.

### Error 2: `"Unable to reach the FindMyCrew Spring Boot backend on port 8080. Ensure the Spring Boot API is running."` (Mobile Dev Tunnel)
1. That exact message is returned as HTTP `503` (`code: BACKEND_UNAVAILABLE`) by the Expo Metro `/api` reverse proxy in [metro.config.js](file:///D:/FindMyCrew/metro.config.js) whenever a request arrives via a Dev Tunnel (`https://*.devtunnels.ms/api/...`) and Metro cannot connect upstream to Spring Boot on `127.0.0.1:8080`.
2. In addition, there was no separate mobile/tunnel backend override (`EXPO_PUBLIC_BACKEND_TUNNEL_URL`) for users exposing port `8080` via its own HTTPS Dev Tunnel while keeping `http://localhost:8080/api` on desktop, and `normalizeApiBaseUrl` did not auto-upgrade accidental `http://` tunnel URLs to `https://` when running on an `https:` page.

---

## 2. Files Created and Modified

### Backend
- Created [backend/src/main/java/com/findmycrew/config/CorsProperties.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/config/CorsProperties.java)
- Modified [backend/src/main/java/com/findmycrew/config/SecurityConfig.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/config/SecurityConfig.java)
- Modified [backend/src/main/java/com/findmycrew/config/WebSocketConfig.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/config/WebSocketConfig.java)
- Modified [backend/src/main/java/com/findmycrew/security/JwtAuthenticationFilter.java](file:///D:/FindMyCrew/backend/src/main/java/com/findmycrew/security/JwtAuthenticationFilter.java)
- Modified [backend/src/main/resources/application.yml](file:///D:/FindMyCrew/backend/src/main/resources/application.yml)
- Modified [backend/src/main/resources/application-dev.yml](file:///D:/FindMyCrew/backend/src/main/resources/application-dev.yml)
- Modified [backend/src/main/resources/application-prod.yml](file:///D:/FindMyCrew/backend/src/main/resources/application-prod.yml)
- Modified [backend/src/test/resources/application-test.yml](file:///D:/FindMyCrew/backend/src/test/resources/application-test.yml)
- Modified [backend/.env.example](file:///D:/FindMyCrew/backend/.env.example)
- Modified [backend/src/test/java/com/findmycrew/AuthAndUserIntegrationTest.java](file:///D:/FindMyCrew/backend/src/test/java/com/findmycrew/AuthAndUserIntegrationTest.java)

### Frontend
- Modified [src/services/api/httpClient.ts](file:///D:/FindMyCrew/src/services/api/httpClient.ts)
- Modified [metro.config.js](file:///D:/FindMyCrew/metro.config.js)
- Modified [.env.example](file:///D:/FindMyCrew/.env.example)
- Modified [src/__tests__/restAuthClient.test.ts](file:///D:/FindMyCrew/src/__tests__/restAuthClient.test.ts)

---

## 3. Backend Configuration Changes

- **Single Centralized CORS Policy (`CorsProperties.java`):**
  - Replaced separate CORS parsing in `SecurityConfig` and `WebSocketConfig` with shared `@ConfigurationProperties(prefix = "app.cors")`.
  - Strips any unrestricted `"*"` entry so `allowedOrigins("*")` can never be active.
  - Uses exact `allowedOrigins` with `allowCredentials(true)` when explicit non-wildcard origins are configured (e.g., `prod` `https://findmycrew.app`, or explicit `CORS_ALLOWED_ORIGINS`), and uses `allowedOriginPatterns` with `allowCredentials(false)` when dev wildcard tunnel/LAN patterns are included.
  - Supports explicit `FRONTEND_TUNNEL_ORIGIN` (`app.cors.frontend-tunnel-origin`) alongside `CORS_ALLOWED_ORIGINS`.
  - Allows `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`, headers `Authorization`, `Content-Type`, `Accept`, `Origin`, `X-Requested-With`, `Cache-Control`, and `maxAge = 3600s`.
- **Preflight Safety (`JwtAuthenticationFilter.java`):**
  - Overrode `shouldNotFilter` so `OPTIONS` preflight requests skip JWT parsing cleanly.
- **Profiles & Server Binding (`application.yml`, `application-dev.yml`, `application-prod.yml`):**
  - Bound Tomcat to `0.0.0.0:8080` (`SERVER_ADDRESS:0.0.0.0`, `PORT:8080`).
  - Kept `dev` on file-backed H2 (`MODE=PostgreSQL`, Flyway migrations `V1`–`V3`, `data/findmycrew`) and `prod` isolated on PostgreSQL (`DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, `DEMO_AUTH_ENABLED=false`, `CORS_ALLOWED_ORIGINS=https://findmycrew.app`).

---

## 4. Frontend API & Proxy Configuration Changes

- **Environment-Aware Resolution (`src/services/api/httpClient.ts`):**
  - Keeps `http://localhost:8080/api` (or `http://127.0.0.1:8080/api`) for local desktop browsers (`http://localhost:8081`).
  - Supports `EXPO_PUBLIC_BACKEND_TUNNEL_URL` (for a separate HTTPS Dev Tunnel forwarding port `8080` used by mobile/tunnel browsers while leaving desktop on `localhost:8080`), or `EXPO_PUBLIC_API_BASE_URL` for a global override.
  - Automatically upgrades non-local `http://` URLs to `https://` when running on an `https:` page to prevent mixed-content errors, and derives WebSocket URLs (`resolveWsBaseUrl()`) cleanly (`wss://.../ws`).
  - Falls back to same-origin `${webOrigin}/api` and `/ws` Metro proxy automatically when no separate backend tunnel URL is configured.
- **CORS vs Offline Discrimination (`src/services/api/httpClient.ts`):**
  - On cross-origin browser `fetch` failure, performs a short `no-cors` health probe (`1500ms`): returns `CORS_ERROR` only if the backend server actually responds (`opaque`), and returns `BACKEND_UNAVAILABLE` if port `8080` is unreachable/stopped.
- **Unified Proxy Target (`metro.config.js`):**
  - Both `/api` HTTP requests and `/ws` WebSocket upgrades share `resolveBackendTargetParts()` (`BACKEND_PROXY_TARGET` / `BACKEND_PROXY_HOST` + `BACKEND_PROXY_PORT`, defaulting `127.0.0.1:8080`).

---

## 5. Database Setup

- **Local Development (`dev` profile):** Automatically uses persistent Flyway-managed H2 in PostgreSQL compatibility mode (`jdbc:h2:file:./data/findmycrew;MODE=PostgreSQL`), preserving existing user rows without requiring PostgreSQL installed locally.
- **Production PostgreSQL (`prod` profile):** Start PostgreSQL, create database `findmycrew`, copy [backend/.env.example](file:///D:/FindMyCrew/backend/.env.example) to `.env`, set `SPRING_PROFILES_ACTIVE=prod`, `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, strong 256-bit `JWT_SECRET`, `CORS_ALLOWED_ORIGINS=https://findmycrew.app`, and `DEMO_AUTH_ENABLED=false`. Flyway automatically runs `V1`, `V2`, and `V3` migrations on startup.

---

## 6. Startup & Dev Tunnel Instructions

### Start Spring Boot Backend (Port `8080`)
```powershell
Set-Location D:\FindMyCrew\backend
mvn spring-boot:run
```
Verify: `GET http://localhost:8080/api/health` -> `200 OK` (`"status": "UP"`).

### Start Expo Frontend (Port `8081`)
```powershell
Set-Location D:\FindMyCrew
npx expo start --web --port 8081
```
Verify desktop: open `http://localhost:8081`.

### Mobile Access Over Dev Tunnels (Two Supported Options)
1. **Option A – Single Tunnel (Recommended, zero extra config):**
   Expose port `8081` via VS Code Ports or `devtunnel` (HTTPS). Keep backend running on `8080`. Mobile browsers visiting `https://<your-8081-tunnel>.devtunnels.ms` automatically use `${origin}/api` & `wss://${host}/ws`, proxied through Metro to `127.0.0.1:8080`.
2. **Option B – Separate Backend Port `8080` Dev Tunnel:**
   - Forward port `8080` with `devtunnel host -p 8080 --allow-anonymous` (or VS Code Ports panel set port `8080` Visibility = `Public`).
   - Set backend env:
     ```powershell
     $env:FRONTEND_TUNNEL_ORIGIN="https://<your-8081-tunnel>.devtunnels.ms"
     ```
   - Set frontend `.env`:
     ```env
     EXPO_PUBLIC_BACKEND_TUNNEL_URL=https://<your-8080-tunnel>.devtunnels.ms/api
     ```

### API Base URLs by Environment
- **Desktop Web (`http://localhost:8081`):** `http://localhost:8080/api` (`ws://localhost:8080/ws`)
- **Mobile Browser via Single Dev Tunnel (`8081`):** `https://<tunnel-8081>/api` (`wss://<tunnel-8081>/ws`)
- **Mobile Browser via Separate Port `8080` Tunnel:** `https://<tunnel-8080>/api` (`wss://<tunnel-8080>/ws`)
- **Android Emulator:** `http://10.0.2.2:8080/api`
- **Production:** `https://api.findmycrew.app/api` (or configured `EXPO_PUBLIC_API_BASE_URL`), frontend origin `https://findmycrew.app`.

---

## 7. Automated & Live Verification Results

- **`mvn clean test` (`backend/`):** Passed (`8/8` tests: `AuthAndUserIntegrationTest`, `LocationSyncIntegrationTest`, `RoomAndInvitationIntegrationTest`, `JwtServiceTest`; 0 failures, 0 skipped), including `OPTIONS` preflight tests with allowed & untrusted origins, expired-token preflight bypass, `CorsProperties` credential/wildcard assertions, health endpoint, registration, BCrypt login, wrong password (`401`), and JWT `/api/users/me`.
- **`npx tsc --noEmit` & `npm test -- --watchAll=false`:** TypeScript exited `0`; Jest passed **6/6 suites, 37/37 tests**, including desktop vs mobile Dev Tunnel URL resolution, HTTPS mixed-content upgrade, and `no-cors` probe error discrimination (`CORS_ERROR` vs `BACKEND_UNAVAILABLE`).
- **Live Server & Browser Verification (`http://localhost:8081` -> `http://localhost:8080/api`):**
  - Confirmed `GET http://localhost:8080/api/health`, `GET http://127.0.0.1:8080/api/health`, and `GET http://127.0.0.1:8081/api/health` return `200 OK` (`status: "UP"`, H2 database connected).
  - Verified live `OPTIONS` preflights return `200` with exact `Access-Control-Allow-Origin` for `http://localhost:8081`, `http://127.0.0.1:8081`, `https://findmycrew.app`, and `https://sample-8081.inc1.devtunnels.ms`, and `403` without `Access-Control-Allow-Origin` for `https://evil-domain.example`.
  - Verified live browser sign-in (`POST /api/auth/demo-login` -> `200`), protected dashboard calls (`/api/rooms`, `/api/locations/share/status`, `/api/invitations/incoming` -> `200`), sign-out (`POST /api/auth/logout` -> `200`), and invalid credentials (`POST /api/auth/login` -> `401` displaying `"Incorrect Email or Password"` cleanly without console errors).
  - **Remaining Note:** Local development uses H2 in `MODE=PostgreSQL` because PostgreSQL is not installed locally; production deployments require configuring PostgreSQL credentials via `SPRING_PROFILES_ACTIVE=prod`. Remote cellular access over a live `devtunnel` CLI session was not opened here because no external tunnel login session is active on this machine; tunnel origin patterns, proxy forwarding, and `EXPO_PUBLIC_BACKEND_TUNNEL_URL` routing were verified via integration/unit/proxy tests.
