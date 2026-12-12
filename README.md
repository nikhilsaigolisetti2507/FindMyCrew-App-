# FindMyCrew

> **Stay Connected. Know Where Your Crew Is.**

FindMyCrew is a privacy-first, real-time friends location-sharing mobile application designed to help trusted friend groups stay coordinated through private invite-only rooms and a shared interactive map.

> **Current Stage:** **Phase 4 — Real GPS Integration, Location Permissions & Google Maps**  
> User authentication, JWT session persistence, room management, foreground device GPS retrieval (`expo-location`), and Google Maps (`PROVIDER_GOOGLE` + Google Maps Web) are active. Live WebSocket crew location broadcasting and continuous background tracking remain deferred to Phases 5 and 7.

---

## Key Highlights (Phase 1)

- **Warm, Natural Light Design System:** Off-white canvas (`#F8F7F2`), crisp white cards (`#FFFFFF`), warm cream surfaces (`#F1EFE8`), natural charcoal typography (`#292B28`), muted sage green (`#789579`) primary accents, and terracotta (`#E5A18A`) / beige (`#F1D9B8`) highlights.
- **Complete Screen Suite & Navigation:** Splash, 3-slide Onboarding, Login (with Forgot Password modal & Remember Me), Registration (with avatar placeholder customization), Home Dashboard, Crew Rooms & Invitations, Create Room (with simulated code generation), Join Room, Room Details, Invite Friends, Interactive Live Map, Member Details, Profile, and Settings & Privacy.
- **Privacy-First Defaults:** Location sharing starts **OFF** by default and surfaces explicit consent dialogs before toggling preview state.
- **Native + Cross-Platform Map Architecture:** Uses `react-native-maps` with a custom light cream map style on Android/iOS, paired with an interactive light vector map canvas on Web and as a graceful fallback when native map API keys are not yet configured.

---

## Technology Stack

### Implemented (Mobile Client + Spring Boot Backend + Flyway)
- **Framework:** React Native (`0.88.2`) with Expo (`~58.1.2`, Managed + Prebuild-ready)
- **Language:** TypeScript (`~6.0.3`, strict mode enabled)
- **Navigation:** React Navigation (`@react-navigation/native`, `@react-navigation/native-stack`, `@react-navigation/bottom-tabs`)
- **Backend:** Java 21 bytecode (`maven.compiler.release=21`), Spring Boot (`3.5.0`), Spring Security (JWT), Spring Data JPA, Flyway (`flyway-core`, `flyway-database-postgresql`)
- **Database:** PostgreSQL (`prod` profile via `DB_URL`) / H2 in `MODE=PostgreSQL` (`dev` & `test` profiles)
- **Device Location:** Expo Location (`expo-location ~58.0.24`) with foreground permission explanation, GPS services checks, accuracy/speed/timestamp telemetry, and AppState lifecycle cleanup
- **Documentation:** [PHASE_4_COMPLETION.md](file:///D:/FindMyCrew/PHASE_4_COMPLETION.md), [LOCATION_PERMISSION_GUIDE.md](file:///D:/FindMyCrew/LOCATION_PERMISSION_GUIDE.md), [GPS_CONFIGURATION.md](file:///D:/FindMyCrew/GPS_CONFIGURATION.md), [PHASE_3_COMPLETION.md](file:///D:/FindMyCrew/PHASE_3_COMPLETION.md)
- **Testing:** Jest (`jest-expo`), React Native Testing Library (`@testing-library/react-native`), Spring Boot MockMvc integration tests

### Planned for Subsequent Phases (Live Crew Sync & Background Tracking)
- **Real-Time Transport:** WebSocket (STOMP over WebSocket) crew broadcasting in Phase 5
- **Background Location:** `expo-task-manager` background location tracking in Phase 7

---

## Installation

### Prerequisites
- Node.js `>= 20` (tested on Node `v24.19.0`)
- npm `>= 10`
- Expo Go app on iOS/Android, Android Emulator / iOS Simulator, or a modern web browser

### Setup Steps

1. Clone or open the workspace directory:
   ```bash
   cd FindMyCrew
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

---

## Running the Application

### 1. Backend API (Spring Boot — Port 8080)

```bash
cd backend

# Start in development mode (H2 PostgreSQL-compatibility DB + seeded demo accounts)
mvn spring-boot:run

# Run backend unit & integration tests
mvn test
```

For production PostgreSQL deployment, copy `backend/.env.example` and configure `SPRING_PROFILES_ACTIVE=prod`, `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, and `JWT_SECRET`.

### 2. Mobile / Web Frontend (Port 8081)

```bash
# Start Expo Metro bundler (scan QR code with Expo Go)
npm start

# Launch on Android emulator / connected device
npm run android

# Launch on iOS simulator (macOS only)
npm run ios

# Launch interactive web preview in browser
npm run web
```

### Verification Commands

```bash
# Run TypeScript strict compiler checks
npm run typecheck

# Run Jest unit & screen flow tests
npm test -- --watchAll=false
```

---

## Google Maps & GPS Configuration (Phase 4)

FindMyCrew uses **Google Maps** across all targets ([GPS_CONFIGURATION.md](file:///D:/FindMyCrew/GPS_CONFIGURATION.md), [LOCATION_PERMISSION_GUIDE.md](file:///D:/FindMyCrew/LOCATION_PERMISSION_GUIDE.md)):
- **Android & iOS ([InteractiveMap.native.tsx](file:///D:/FindMyCrew/src/components/map/InteractiveMap.native.tsx)):** Configured with `PROVIDER_GOOGLE`, custom `LIGHT_MAP_STYLE`, accuracy `<Circle>`, and `<CurrentLocationMarker>`, powered by environment variables in [app.config.ts](file:///D:/FindMyCrew/app.config.ts) (`GOOGLE_MAPS_ANDROID_API_KEY`, `GOOGLE_MAPS_IOS_API_KEY`).
- **Web ([InteractiveMap.tsx](file:///D:/FindMyCrew/src/components/map/InteractiveMap.tsx)):** Uses Google Maps JavaScript SDK when `EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY` is configured in `.env`, or a keyless Google Maps web embed centered on actual detected device coordinates.
- **No Hardcoded Keys:** See [.env.example](file:///D:/FindMyCrew/.env.example) and [GPS_CONFIGURATION.md](file:///D:/FindMyCrew/GPS_CONFIGURATION.md) for Google Cloud Console setup.

---

## Folder Structure

```text
FindMyCrew/
├── App.tsx                       # Root providers & navigation entry
├── app.json                      # Expo configuration & warm light theme defaults
├── package.json                  # Dependencies & scripts
├── tsconfig.json                 # Strict TypeScript configuration
├── jest.setup.ts                 # Test environment mocks
└── src/
    ├── __tests__/                # Unit & UI flow test suites
    ├── components/
    │   ├── buttons/              # PrimaryButton, SecondaryButton, IconButton
    │   ├── cards/                # ActionCard, RoomCard, MemberCard, StatCard
    │   ├── common/               # ScreenContainer, Avatar, AppHeader, ConfirmModal, etc.
    │   ├── inputs/               # AppTextInput, SearchInput
    │   └── map/                  # InteractiveMap (.native / web), MapControls, MapMemberSheet
    ├── constants/                # App metadata, onboarding copy, icon options, map defaults
    ├── context/                  # AuthContext, CrewContext, ToastContext
    ├── hooks/                    # Context hooks & invite copy/share hook
    ├── mock/                     # Centralized mock users, rooms, members, invites, locations
    ├── navigation/               # RootNavigator (Stack) & MainTabsNavigator (Bottom Tabs)
    ├── screens/
    │   ├── Auth/                 # LoginScreen, RegisterScreen
    │   ├── Home/                 # HomeScreen
    │   ├── Map/                  # LiveMapScreen, MemberDetailsScreen
    │   ├── Onboarding/           # OnboardingScreen
    │   ├── Profile/              # ProfileScreen
    │   ├── Rooms/                # RoomsListScreen, CreateRoomScreen, JoinRoomScreen, RoomDetailsScreen, InviteFriendsScreen
    │   ├── Settings/             # SettingsScreen
    │   └── Splash/               # SplashScreen
    ├── services/
    │   ├── api/                  # Placeholder REST & WebSocket service contracts + MockApiClient
    │   └── location/             # Placeholder GPS & background tracking interfaces
    ├── theme/                    # Color palette, typography, spacing, shadows, dark map style
    ├── types/                    # Domain models (User, Room, RoomMember, Location, Invitation, UserSettings)
    └── utils/                    # Validation, invite code normalization, telemetry formatters
```
"# FindMyCrew-App-" 
