# FindMyCrew — System & Frontend Architecture

## 1. Architectural Overview

FindMyCrew is structured around a **clean layered frontend architecture** built with React Native, TypeScript (strict mode), React Navigation, and Expo SDK 58. Business logic, mock state, validation rules, and service contracts are decoupled from presentational UI components so that subsequent phases can swap mock providers for real Spring Boot REST APIs, WebSockets, and native background GPS services without rewriting screens.

### Technology Decision: Expo Managed Workflow vs. Bare React Native

- **Choice:** Expo (`~58.1.2`) with Prebuild / Development Build support (`expo-dev-client` path in Phases 4 & 7).
- **Rationale & Trade-Offs:**
  - *Pros:* Rapid cross-platform UI iteration, unified TypeScript + Metro bundling, native access to `react-native-maps`, and official first-party background location support via `expo-location` + `expo-task-manager` once a Development Build is generated (`npx expo prebuild`).
  - *Trade-Off:* Standard Expo Go has restrictions on long-running Android foreground service notifications and iOS background location updates. Therefore, Phase 4/7 will transition local builds from Expo Go to Expo Development Builds (`npx expo prebuild` / EAS Build) to configure `ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE_LOCATION`, and iOS `UIBackgroundModes: ["location"]`.

---

## 2. Frontend Layering

```text
Screens (src/screens/)
   │  UI presentation, form inputs, screen-level modals
   ▼
Contexts & Hooks (src/context/, src/hooks/)
   │  Auth state, Crew rooms/members/invites state, Toast feedback, Clipboard/Share
   ▼
Service Contracts (src/services/api/, src/services/location/)
   │  Typed interfaces matching Spring Boot REST/WS & native GPS APIs
   ▼
Centralized Mock Store (src/mock/)  [Phase 1 Only]
   └─ Static users, rooms, room members, sample coordinates, user settings
```

### Design System (`src/theme/`)
- **Palette:** Warm Off-White Canvas (`#F8F7F2`), White Cards (`#FFFFFF`), Elevated Cream (`#F1EFE8`), Natural Charcoal Text (`#292B28`), Muted Sage Green (`#789579`), Terracotta (`#E5A18A`), Sage Success (`#4F8460`), Warm Amber (`#C78A3B`), Terracotta Red (`#C95D5D`).
- **Map Aesthetics:** `LIGHT_MAP_STYLE` applies matching warm cream, water-teal, soft park green, and crisp white road styling to `react-native-maps`, while `InteractiveMapCanvas` provides an interactive light vector canvas for Web and API-key-free fallback testing.

---

## 3. Navigation Structure (`src/navigation/`)

```text
RootStackNavigator (Native Stack)
├── Splash (initialRoute)
├── Onboarding (3 slides, Skip -> Login)
├── Login (Email/Password, Remember Me, Forgot Password modal, -> Register)
├── Register (Account form + Avatar placeholder color picker)
├── MainTabs (Bottom Tab Navigator)
│   ├── HomeTab      -> HomeScreen
│   ├── MapTab       -> LiveMapScreen (accepts optional roomId / focusedMemberId)
│   ├── RoomsTab     -> RoomsListScreen (rooms + pending invitations badge)
│   └── ProfileTab   -> ProfileScreen
├── CreateRoom       -> CreateRoomScreen (simulated creation + code sharing)
├── JoinRoom         -> JoinRoomScreen (code normalization + catalog lookup)
├── RoomDetails      -> RoomDetailsScreen (members, stats, room settings modal)
├── InviteFriends    -> InviteFriendsScreen (user search + invite link sharing)
├── MemberDetails    -> MemberDetailsScreen (sample telemetry & status)
└── Settings         -> SettingsScreen (UI-only sharing toggle, consent dialog, privacy commitments)
```

---

## 4. Data Models & Centralized Mock Store

All entities live in `src/types/models.ts` and sample fixtures are centralized in `src/mock/mockData.ts`:

| Entity | Key Fields | Alignment with Future PostgreSQL Schema |
|---|---|---|
| `User` | `id`, `fullName`, `username`, `email`, `avatarColor`, `avatarInitials`, `profileImageUrl`, `createdAt` | Maps to `users` table |
| `Room` | `id`, `name`, `description`, `inviteCode`, `iconName`, `accentColor`, `createdByUserId`, `createdAt` | Maps to `rooms` table |
| `RoomMember` | `id`, `roomId`, `userId`, `user`, `role` (`ADMIN`/`MEMBER`), `presenceStatus`, `isSharingLocation`, `markerColor` | Maps to `room_members` + live status join |
| `Location` | `id`, `userId`, `latitude`, `longitude`, `accuracyMeters`, `speedMps`, `placeLabel`, `updatedAt`, `isSample` | Maps to `user_locations` (latest coordinate row only; no historical trail retention) |
| `Invitation` | `id`, `roomId`, `invitedByUserId`, `invitationCode`, `invitationLink`, `expiresAt`, `status` | Maps to `room_invitations` |
| `UserSettings` | `userId`, `isLocationSharingEnabled` (`false` default), `notificationsEnabled`, `darkThemeEnabled` | Maps to `location_share_status` & user preferences |

---

## 5. Future Backend & Real-Time Integration Plan (Phases 2–9)

Service interfaces in `src/services/api/apiContracts.ts` and `src/services/location/locationContracts.ts` already mirror the target production APIs:

1. **Phase 2 — Authentication & User Management**
   - Spring Boot + Spring Security + BCrypt + JWT (`POST /api/auth/register`, `POST /api/auth/login`, forgot-password flow).
   - Replace `mockAuthApiService` with an Axios/Fetch `RestAuthApiService` storing JWTs securely in `expo-secure-store`.
2. **Phase 3 — Rooms & Invitations**
   - PostgreSQL persistence for `rooms`, `room_members`, and `room_invitations` (`POST/GET/DELETE /api/rooms`, `POST /api/rooms/{roomId}/invite`, `POST /api/rooms/join-by-code`).
   - Backend enforces creator-only `ADMIN` room deletion and membership authorization.
3. **Phase 4 — GPS Permission & Current Location**
   - Replace `placeholderLocationService` with `expo-location` foreground permission requests, explicit privacy consent flow, and error/denial recovery.
4. **Phase 5 — Real-Time WebSocket Broadcasts**
   - Connect `IRealtimeLocationSocket` to Spring WebSocket/STOMP (`/ws`) with JWT handshake authentication and room-membership topic authorization (`/topic/rooms/{roomId}/locations`).
5. **Phase 6 — Multi-Member Map Live Sync**
   - Drive `LiveMapScreen` markers directly from real `User_Locations` REST snapshots + incremental WebSocket updates, smoothing marker coordinate transitions.
6. **Phase 7 — Background Tracking & Lifecycle**
   - Register `expo-task-manager` background location tasks with battery-aware distance/time intervals, Android foreground service notification, and instant teardown when sharing is paused.
7. **Phases 8 & 9 — Security, Optimization & End-to-End Integration**
   - Rate limiting, strict room authorization checks, offline/reconnection backoff, and full integration test suites across mobile and backend.
