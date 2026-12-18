import fs from 'fs';
import path from 'path';
import React from 'react';
import { Platform, UIManager } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationContainer } from '@react-navigation/native';
import Constants from 'expo-constants';
import * as ExpoLocation from 'expo-location';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  AuthProvider,
  ChatProvider,
  CrewProvider,
  LiveSyncProvider,
  LocationProvider,
  ThemeProvider,
  ToastProvider,
} from '../context';
import { AndroidTileMapView } from '../components/map/AndroidTileMapView';
import { InteractiveMap } from '../components/map/InteractiveMap.native';
import { LoginScreen } from '../screens/Auth/LoginScreen';
import { LiveMapScreen } from '../screens/Map/LiveMapScreen';
import {
  apiRequest,
  clearRoadRouteCache,
  DEFAULT_REFINEMENT_WINDOW_MS,
  fetchRoadRoutesToDestination,
  locationApiService,
  locationService,
  locationWebSocketClient,
  restAuthApiService,
  roomApiService,
} from '../services';
import { Room, RoomMember, User } from '../types';

const mockNavigate = jest.fn();
let mockRouteParams: Record<string, unknown> = { roomId: 'room-six-1' };

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      replace: jest.fn(),
      goBack: jest.fn(),
      canGoBack: () => true,
      addListener: jest.fn(() => jest.fn()),
    }),
    useRoute: () => ({
      key: `MapTab-${JSON.stringify(mockRouteParams)}`,
      name: 'MapTab',
      params: mockRouteParams,
    }),
  };
});

jest.mock('../services/storage/tokenStorage', () => ({
  tokenStorage: {
    getToken: jest.fn(async () => 'jwt-six-token'),
    getRefreshToken: jest.fn(async () => 'refresh-six-token'),
    saveTokens: jest.fn(async () => undefined),
    clearToken: jest.fn(async () => undefined),
    getRememberSession: jest.fn(async () => true),
  },
}));

const mockUserSelf: User = {
  id: 'usr-self',
  fullName: 'Nikhil Sai',
  username: 'nikhil',
  email: 'nikhil@findmycrew.app',
  avatarColor: '#2B2D2F',
  avatarInitials: 'NS',
  createdAt: '2026-12-10T08:00:00Z',
};

const mockUserPeer: User = {
  id: 'usr-peer',
  fullName: 'Aarav Patel',
  username: 'aarav',
  email: 'aarav@findmycrew.app',
  avatarColor: '#2E7D4F',
  avatarInitials: 'AP',
  createdAt: '2026-12-10T08:00:00Z',
};

const mockRoom: Room = {
  id: 'room-six-1',
  name: 'Secunderabad Meetup',
  description: 'Physical device test room',
  inviteCode: 'SEC-9001',
  iconName: 'compass',
  accentColor: '#789579',
  createdByUserId: mockUserSelf.id,
  createdByName: mockUserSelf.fullName,
  currentUserRole: 'ADMIN',
  isActive: true,
  memberCount: 2,
  activeMemberCount: 2,
  createdAt: '2026-12-10T08:00:00Z',
  updatedAt: '2026-12-10T08:00:00Z',
};

const mockMembers: RoomMember[] = [
  {
    id: 'm-self',
    roomId: mockRoom.id,
    userId: mockUserSelf.id,
    user: mockUserSelf,
    role: 'ADMIN',
    membershipStatus: 'ACTIVE',
    joinedAt: '2026-12-10T08:00:00Z',
    presenceStatus: 'ONLINE',
    locationStatus: 'LIVE',
    isSharingLocation: true,
    online: true,
    markerColor: '#2B2D2F',
    lastSeenAt: new Date().toISOString(),
  },
  {
    id: 'm-peer',
    roomId: mockRoom.id,
    userId: mockUserPeer.id,
    user: mockUserPeer,
    role: 'MEMBER',
    membershipStatus: 'ACTIVE',
    joinedAt: '2026-12-10T08:00:00Z',
    presenceStatus: 'ONLINE',
    locationStatus: 'LIVE',
    isSharingLocation: true,
    online: true,
    markerColor: '#2E7D4F',
    lastSeenAt: new Date().toISOString(),
  },
];

const Providers: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <ThemeProvider initialPreference="light">
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 44, left: 0, right: 0, bottom: 34 },
      }}
    >
      <ToastProvider>
        <NavigationContainer>
          <AuthProvider>
            <CrewProvider>
              <LocationProvider>
                <LiveSyncProvider>
                  <ChatProvider>{children}</ChatProvider>
                </LiveSyncProvider>
              </LocationProvider>
            </CrewProvider>
          </AuthProvider>
        </NavigationContainer>
      </ToastProvider>
    </SafeAreaProvider>
  </ThemeProvider>
);

describe('Physical Device Release Verification: 6 Production Bug Fixes', () => {
  const prevOs = Platform.OS;
  const origFetch = global.fetch;

  beforeEach(async () => {
    jest.clearAllMocks();
    clearRoadRouteCache();
    mockRouteParams = { roomId: 'room-six-1' };
    await AsyncStorage.clear();

    jest.spyOn(ExpoLocation, 'getForegroundPermissionsAsync').mockResolvedValue({
      status: ExpoLocation.PermissionStatus.GRANTED,
      granted: true,
      canAskAgain: true,
      expires: 'never',
    } as never);
    jest.spyOn(ExpoLocation, 'hasServicesEnabledAsync').mockResolvedValue(true);
    jest.spyOn(ExpoLocation, 'getProviderStatusAsync').mockResolvedValue({
      locationServicesEnabled: true,
      backgroundModeEnabled: true,
      gpsAvailable: true,
      networkAvailable: true,
    } as never);

    jest.spyOn(restAuthApiService, 'getCurrentUser').mockResolvedValue(mockUserSelf);
    jest.spyOn(roomApiService, 'getRooms').mockResolvedValue([mockRoom]);
    jest.spyOn(roomApiService, 'getRoomDetails').mockResolvedValue({
      room: mockRoom,
      members: mockMembers,
      invitations: [],
    });
    jest.spyOn(roomApiService, 'getRecentActivity').mockResolvedValue([]);
    jest.spyOn(locationApiService, 'getRoomLocationsSnapshot').mockResolvedValue({
      roomId: mockRoom.id,
      roomName: mockRoom.name,
      totalMembers: 2,
      sharingMemberCount: 2,
      liveMemberCount: 2,
      serverTime: new Date().toISOString(),
      activeDestination: null,
      members: [
        {
          userId: mockUserSelf.id,
          fullName: mockUserSelf.fullName,
          username: mockUserSelf.username,
          avatarColor: mockUserSelf.avatarColor,
          avatarInitials: mockUserSelf.avatarInitials,
          markerColor: '#2B2D2F',
          sharingEnabled: true,
          status: 'LIVE',
          online: true,
          latitude: 17.4401,
          longitude: 78.3489,
          accuracy: 8,
          quality: 'HIGH',
          altitude: 510,
          speed: 0,
          heading: 0,
          deviceTimestamp: new Date().toISOString(),
          serverReceivedAt: new Date().toISOString(),
          updateSequence: 1,
          buffered: false,
        },
        {
          userId: mockUserPeer.id,
          fullName: mockUserPeer.fullName,
          username: mockUserPeer.username,
          avatarColor: mockUserPeer.avatarColor,
          avatarInitials: mockUserPeer.avatarInitials,
          markerColor: '#2E7D4F',
          sharingEnabled: true,
          status: 'LIVE',
          online: true,
          latitude: 17.4401,
          longitude: 78.3489,
          accuracy: 11,
          quality: 'HIGH',
          altitude: 510,
          speed: 0,
          heading: 0,
          deviceTimestamp: new Date().toISOString(),
          serverReceivedAt: new Date().toISOString(),
          updateSequence: 1,
          buffered: false,
        },
      ],
    } as never);
    jest.spyOn(locationWebSocketClient, 'connect').mockResolvedValue(undefined);
    jest.spyOn(locationWebSocketClient, 'ensureConnected').mockResolvedValue(undefined);
    jest.spyOn(locationWebSocketClient, 'subscribeRoomLocations').mockReturnValue(jest.fn());
    jest.spyOn(locationWebSocketClient, 'subscribeSessionReplaced').mockReturnValue(jest.fn());
    jest.spyOn(locationWebSocketClient, 'subscribeRoomChat').mockReturnValue(jest.fn());
    jest.spyOn(locationWebSocketClient, 'subscribeUserNotifications').mockReturnValue(jest.fn());
    jest.spyOn(locationWebSocketClient, 'subscribeConnectionState').mockReturnValue(jest.fn());
    jest.spyOn(locationWebSocketClient, 'subscribeErrors').mockReturnValue(jest.fn());
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: prevOs });
    global.fetch = origFetch;
  });

  it('Issue 1: Bundles HiDPI scale=2 satellite & road tile asset and displays loading pill on tileLoading', async () => {
    const htmlPath = path.resolve(
      __dirname,
      '../../android/app/src/main/assets/map/index.html'
    );
    const html = fs.readFileSync(htmlPath, 'utf8');
    expect(html).toContain('mt{s}.google.com/vt/lyrs=y&scale=2');
    expect(html).toContain('mt{s}.google.com/vt/lyrs=m&scale=2');
    expect(html).toContain("type: 'tileLoading'");
    expect(html).toContain("type: 'selectCluster'");
    expect(html).toContain("type: 'selectRoute'");

    const viewConfigSpy = jest
      .spyOn(UIManager, 'getViewManagerConfig')
      .mockImplementation((name: string) =>
        name === 'FindMyCrewTileMapView' ? ({ Commands: {} } as never) : (null as never)
      );

    try {
      const rendered = await render(
        <ThemeProvider initialPreference="light">
          <AndroidTileMapView
            roomId={mockRoom.id}
            markers={[]}
            mapType="satellite"
            autoFitSig="room-six-1:none"
            onSelectMember={jest.fn()}
          />
        </ThemeProvider>
      );

      const nativeView = rendered.getByTestId('android-tile-map-container').children[0] as any;
      expect(rendered.getByTestId('android-map-loading-pill')).toBeTruthy();

      await act(async () => {
        nativeView.props.onMapEvent({ nativeEvent: { type: 'mapReady' } });
      });
      expect(rendered.queryByTestId('android-map-loading-pill')).toBeNull();

      await act(async () => {
        nativeView.props.onMapEvent({ nativeEvent: { type: 'tileLoading', loading: true } });
      });
      expect(rendered.getByTestId('android-map-loading-pill')).toBeTruthy();

      await act(async () => {
        nativeView.props.onMapEvent({ nativeEvent: { type: 'tileLoading', loading: false } });
      });
      expect(rendered.queryByTestId('android-map-loading-pill')).toBeNull();
    } finally {
      viewConfigSpy.mockRestore();
    }
  });

  it('Issue 2: Retries transient GET failures once, reports LAN/Firewall diagnostics, and offers LoginScreen retry button', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });

    const envFile = fs.readFileSync(path.resolve(__dirname, '../../.env'), 'utf8');
    expect(envFile).toContain('EXPO_PUBLIC_ANDROID_PHYSICAL_API_BASE_URL=http://192.168.55.105:8080/api/');
    expect(envFile).toContain('EXPO_PUBLIC_ANDROID_EMULATOR_API_BASE_URL=http://10.0.2.2:8080/api');

    let getAttempts = 0;
    global.fetch = jest.fn(async () => {
      getAttempts += 1;
      if (getAttempts === 1) {
        throw new Error('Network request failed');
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ ok: true }),
      } as unknown as Response;
    }) as typeof fetch;

    const recovered = await apiRequest<{ ok: boolean }>('/rooms', { method: 'GET' });
    expect(recovered.ok).toBe(true);
    expect(getAttempts).toBe(2);

    global.fetch = jest.fn(async () => {
      throw new Error('Network request failed');
    }) as typeof fetch;

    await expect(apiRequest('/rooms', { method: 'GET' })).rejects.toThrow(/Windows Firewall allows TCP 8080/i);

    const checkHealthSpy = jest
      .spyOn(restAuthApiService, 'checkHealth')
      .mockResolvedValueOnce({
        reachable: false,
        baseUrl: 'http://192.168.55.105:8080/api',
        message: 'Unable to reach FindMyCrew backend on TCP 8080.',
        errorType: 'BACKEND_UNAVAILABLE',
      })
      .mockResolvedValueOnce({
        reachable: true,
        baseUrl: 'http://192.168.55.105:8080/api',
        message: 'FindMyCrew Backend is Running!',
        databaseConnected: true,
      });

    const loginScreen = await render(
      <Providers>
        <LoginScreen
          navigation={{ navigate: mockNavigate, replace: jest.fn(), goBack: jest.fn(), canGoBack: () => true } as never}
          route={{ key: 'Login', name: 'Login', params: undefined } as never}
        />
      </Providers>
    );

    const retryBtn = await waitFor(() => loginScreen.getByTestId('login-retry-health-btn'));
    expect(loginScreen.getByText('Backend Server Unreachable')).toBeTruthy();

    await fireEvent.press(retryBtn);
    await waitFor(() => {
      expect(checkHealthSpy).toHaveBeenCalledTimes(2);
      expect(loginScreen.queryByTestId('login-retry-health-btn')).toBeNull();
    });

    // HTTP 401 from non-health endpoints must never trigger a false "Backend Server Unreachable" banner
    checkHealthSpy.mockResolvedValueOnce({
      reachable: false,
      baseUrl: 'https://findmycrew-app-production.up.railway.app/api',
      message: 'Authentication is required to access this resource.',
      errorType: 'UNAUTHORIZED',
    });

    const loginScreenOn401 = await render(
      <Providers>
        <LoginScreen
          navigation={{ navigate: mockNavigate, replace: jest.fn(), goBack: jest.fn(), canGoBack: () => true } as never}
          route={{ key: 'Login', name: 'Login', params: undefined } as never}
        />
      </Providers>
    );

    await waitFor(() => {
      expect(checkHealthSpy).toHaveBeenCalledTimes(3);
    });
    expect(loginScreenOn401.queryByText('Backend Server Unreachable')).toBeNull();
    expect(loginScreenOn401.queryByTestId('login-retry-health-btn')).toBeNull();
  });

  it('Issue 3: Uses BestForNavigation watch accuracy, guards refinement timeout, and warns on weak >65m accuracy', async () => {
    expect(DEFAULT_REFINEMENT_WINDOW_MS).toBeGreaterThanOrEqual(2500);

    const watchSpy = jest.spyOn(ExpoLocation, 'watchPositionAsync').mockResolvedValue({
      remove: jest.fn(),
    } as never);
    await locationService.startForegroundDeviceWatch(() => undefined, undefined, {
      highAccuracy: true,
    });
    expect(watchSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        accuracy: ExpoLocation.Accuracy.BestForNavigation,
      }),
      expect.any(Function),
      expect.any(Function)
    );

    jest.spyOn(ExpoLocation, 'getCurrentPositionAsync').mockResolvedValue({
      coords: {
        latitude: 17.4401,
        longitude: 78.3489,
        accuracy: 240,
        altitude: 510,
        altitudeAccuracy: 10,
        heading: 0,
        speed: 0,
      },
      timestamp: Date.now(),
    } as never);

    const mapScreen = await render(
      <Providers>
        <LiveMapScreen />
      </Providers>
    );

    await waitFor(
      () => {
        expect(
          mapScreen.getByText('Location Accuracy: ±240 meters • Low accuracy')
        ).toBeTruthy();
        expect(mapScreen.getByTestId('map-weak-gps-retry-btn')).toBeTruthy();
      },
      { timeout: 6500 }
    );
  }, 10000);

  it('Issues 4 & 5: Opens cluster picker modal on overlapping marker click and preserves camera zoom when collapsing member panel', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    const prevExtra = Constants.expoConfig?.extra;
    const viewConfigSpy = jest
      .spyOn(UIManager, 'getViewManagerConfig')
      .mockImplementation((name: string) =>
        name === 'FindMyCrewTileMapView' ? ({ Commands: {} } as never) : (null as never)
      );

    try {
      if (Constants.expoConfig) {
        (Constants.expoConfig as { extra?: Record<string, unknown> }).extra = {
          googleMaps: { hasAndroidApiKey: false },
        };
      }

      const mapScreen = await render(
        <Providers>
          <LiveMapScreen />
        </Providers>
      );

      const tileContainer = await waitFor(() => mapScreen.getByTestId('android-tile-map-container'));
      const nativeView = tileContainer.children[0] as any;
      const parseCmd = () =>
        nativeView.props.cameraCommandJson
          ? JSON.parse(nativeView.props.cameraCommandJson)
          : null;

      await waitFor(
        () => {
          const parsedState = JSON.parse(nativeView.props.mapStateJson);
          expect(parsedState.autoFitSig).toBe('room-six-1:none');
          expect(parsedState.markers.length).toBeGreaterThanOrEqual(2);
        },
        { timeout: 6000 }
      );

      // Issue 4: cluster click opens picker modal listing both overlapping members
      await act(async () => {
        nativeView.props.onMapEvent({
          nativeEvent: {
            type: 'selectCluster',
            memberIds: [mockUserSelf.id, mockUserPeer.id],
          },
        });
      });

      const peerRow = await waitFor(() =>
        mapScreen.getByTestId(`map-cluster-member-${mockUserPeer.id}`)
      );
      expect(mapScreen.getByText(/Nearby Crew Members \(2\)/)).toBeTruthy();
      await fireEvent.press(peerRow);

      // Issue 5: expanding, collapsing panel, & clearing selection MUST NOT emit fitAll command or change autoFitSig
      const cmdBeforeCollapse = parseCmd();
      await fireEvent.press(mapScreen.getByLabelText('Expand crew member panel'));
      await fireEvent.press(mapScreen.getByLabelText('Collapse crew member panel'));

      const clearSelectionBtn = mapScreen.queryByLabelText('Show all crew members on map');
      if (clearSelectionBtn) {
        await fireEvent.press(clearSelectionBtn);
      }

      const cmdAfterCollapse = parseCmd();
      expect(cmdAfterCollapse).toEqual(cmdBeforeCollapse);
      expect(JSON.parse(nativeView.props.mapStateJson).autoFitSig).toBe('room-six-1:none');

      // Explicit Fit All button SHOULD emit a new fitAll command
      await fireEvent.press(mapScreen.getByLabelText('Fit all map markers'));
      const cmdAfterFitAll = parseCmd();
      expect(cmdAfterFitAll?.action).toBe('fitAll');
      expect(cmdAfterFitAll?.nonce).toBeGreaterThan(cmdAfterCollapse?.nonce ?? 0);
    } finally {
      viewConfigSpy.mockRestore();
      if (Constants.expoConfig) {
        (Constants.expoConfig as { extra?: unknown }).extra = prevExtra;
      }
    }
  });

  it('Issue 6: Requests OSRM alternatives=3, caches repeated road routes, selects alternative route via map event, and focuses shared target immediately', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });

    const seenUrls: string[] = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      seenUrls.push(url);
      if (url.includes('/directions')) {
        return { ok: false, status: 503, text: async () => '' } as unknown as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          code: 'Ok',
          routes: [
            {
              distance: 3200,
              duration: 420,
              geometry: {
                coordinates: [
                  [78.3489, 17.4401],
                  [78.362, 17.442],
                  [78.3772, 17.4435],
                ],
              },
            },
            {
              distance: 3900,
              duration: 510,
              geometry: {
                coordinates: [
                  [78.3489, 17.4401],
                  [78.355, 17.435],
                  [78.3772, 17.4435],
                ],
              },
            },
          ],
        }),
      } as unknown as Response;
    }) as typeof fetch;

    const [first, second] = await Promise.all([
      fetchRoadRoutesToDestination(
        { latitude: 17.4401, longitude: 78.3489 },
        { latitude: 17.4435, longitude: 78.3772 },
        'driving'
      ),
      fetchRoadRoutesToDestination(
        { latitude: 17.4401, longitude: 78.3489 },
        { latitude: 17.4435, longitude: 78.3772 },
        'driving'
      ),
    ]);
    expect(first.routes).toHaveLength(2);
    expect(second.routes).toHaveLength(2);
    expect(seenUrls.some((u) => u.includes('alternatives=3'))).toBe(true);
    // Coalesced concurrent identical calls share one backend + OSRM attempt
    expect(seenUrls.length).toBe(2);

    // InteractiveMap Android tile selectRoute forwarding + LiveMapScreen immediate focus on chat target
    const prevExtra = Constants.expoConfig?.extra;
    const viewConfigSpy = jest
      .spyOn(UIManager, 'getViewManagerConfig')
      .mockImplementation((name: string) =>
        name === 'FindMyCrewTileMapView' ? ({ Commands: {} } as never) : (null as never)
      );
    try {
      if (Constants.expoConfig) {
        (Constants.expoConfig as { extra?: Record<string, unknown> }).extra = {
          googleMaps: { hasAndroidApiKey: false },
        };
      }
      mockRouteParams = {
        roomId: mockRoom.id,
        targetLatitude: 17.4435,
        targetLongitude: 78.3772,
        targetLabel: 'Charminar Meetup',
        targetAction: 'view',
        targetSelectionNonce: 99,
      };
      const screen = await render(
        <Providers>
          <LiveMapScreen />
        </Providers>
      );
      const tileContainer = await waitFor(() => screen.getByTestId('android-tile-map-container'));
      const nativeView = tileContainer.children[0] as any;
      await waitFor(() => {
        const lastCmd = nativeView.props.cameraCommandJson
          ? JSON.parse(nativeView.props.cameraCommandJson)
          : null;
        expect(lastCmd?.action).toBe('focusLocation');
        expect(lastCmd?.lat).toBeCloseTo(17.4435, 3);
      });

      const onSelectRoute = jest.fn();
      const mapCheck = await render(
        <ThemeProvider initialPreference="light">
          <InteractiveMap
            roomId={mockRoom.id}
            markers={[]}
            onSelectMember={jest.fn()}
            onSelectRouteIndex={onSelectRoute}
          />
        </ThemeProvider>
      );
      const mapNative = mapCheck.getByTestId('android-tile-map-container').children[0] as any;
      await act(async () => {
        mapNative.props.onMapEvent({ nativeEvent: { type: 'selectRoute', routeIndex: 1 } });
      });
      expect(onSelectRoute).toHaveBeenCalledWith(1);
    } finally {
      viewConfigSpy.mockRestore();
      if (Constants.expoConfig) {
        (Constants.expoConfig as { extra?: unknown }).extra = prevExtra;
      }
    }
  });
});
