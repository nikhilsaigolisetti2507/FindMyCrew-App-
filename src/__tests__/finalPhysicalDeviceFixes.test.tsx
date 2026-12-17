import React from 'react';
import { Platform, UIManager } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  ThemeProvider,
  ToastProvider,
} from '../context';
import {
  ChatAttachmentImage,
  ChatImageViewerModal,
  ChatMediaPickerModal,
  DestinationPickerModal,
  MapMarkerItem,
  MapMemberSheet,
} from '../components';
import { AndroidTileMapView } from '../components/map/AndroidTileMapView';
import {
  downloadChatImageToGallery,
  mediaApiService,
  resolveMediaUrl,
  searchDestinationPlaces,
} from '../services';
import * as LiveSyncModule from '../context/LiveSyncContext';
import { Location, RoomMember, User } from '../types';

const mockNavigate = jest.fn();

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: jest.fn(),
      canGoBack: () => true,
      addListener: jest.fn(() => jest.fn()),
    }),
    useRoute: () => ({
      key: 'Route-Final-1',
      name: 'MapTab',
      params: { roomId: 'room-final' },
    }),
  };
});

jest.mock('../services/storage/tokenStorage', () => ({
  tokenStorage: {
    getToken: jest.fn(async () => 'jwt-final-device-test'),
    getRefreshToken: jest.fn(async () => null),
    saveTokens: jest.fn(async () => undefined),
    clearToken: jest.fn(async () => undefined),
    getRememberSession: jest.fn(async () => true),
  },
}));

const SafeMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

const userAlice: User = {
  id: 'usr-alice',
  fullName: 'Alice Verma',
  username: 'alice.v',
  email: 'alice@findmycrew.app',
  avatarColor: '#789579',
  avatarInitials: 'AV',
  profileImageUrl: '/api/media/alice-avatar-v2',
  createdAt: '2026-12-10T08:00:00Z',
};

const userBob: User = {
  id: 'usr-bob',
  fullName: 'Bob Nair',
  username: 'bob.n',
  email: 'bob@findmycrew.app',
  avatarColor: '#4F8460',
  avatarInitials: 'BN',
  profileImageUrl: '/api/media/bob-avatar-1',
  createdAt: '2026-12-10T08:00:00Z',
};

describe('Final Physical Device Fixes (Issues 1 - 7)', () => {
  const originalFetch = globalThis.fetch;
  const originalPlatformOs = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: 'android',
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: originalPlatformOs,
    });
    jest.restoreAllMocks();
  });

  it('Issue 1: resolves relative profileImageUrl for self and crew markers inside AndroidTileMapView without duplicates', async () => {
    jest.spyOn(UIManager, 'getViewManagerConfig').mockImplementation((name) => {
      if (name === 'FindMyCrewTileMapView') {
        return { Commands: {} } as unknown as ReturnType<typeof UIManager.getViewManagerConfig>;
      }
      return undefined as unknown as ReturnType<typeof UIManager.getViewManagerConfig>;
    });

    const mockRequireNative = jest
      .spyOn(require('react-native'), 'requireNativeComponent')
      .mockImplementation(() => {
        const MockNativeTile = (props: { mapStateJson?: string }) => {
          const { View } = require('react-native');
          return <View testID="mock-native-tile-view" {...props} />;
        };
        return MockNativeTile;
      });

    const memberA: RoomMember = {
      id: 'm-a',
      roomId: 'room-final',
      userId: userAlice.id,
      user: userAlice,
      role: 'ADMIN',
      joinedAt: '2026-12-10T08:00:00Z',
      presenceStatus: 'ONLINE',
      locationStatus: 'LIVE',
      isSharingLocation: true,
      markerColor: '#789579',
      lastSeenAt: '2026-12-17T09:00:00Z',
    };

    const aliceLoc: Location = {
      id: 'loc-alice',
      userId: userAlice.id,
      latitude: 17.385,
      longitude: 78.4867,
      accuracyMeters: 8,
      altitudeMeters: null,
      speedMps: 0,
      headingDegrees: 0,
      placeLabel: 'Hyderabad',
      updatedAt: '2026-12-17T09:00:00Z',
      isSample: false,
      locationStatus: 'LIVE',
    };

    const markers: MapMarkerItem[] = [
      {
        member: memberA,
        location: aliceLoc,
        isCurrentUser: true,
      },
    ];

    const view = await render(
      <ThemeProvider>
        <AndroidTileMapView
          markers={markers}
          currentUserLocation={aliceLoc}
          selectedUserId={userAlice.id}
          onSelectMember={jest.fn()}
          autoFitSig="room-final:self"
        />
      </ThemeProvider>
    );

    const nativeView = view.getByTestId('mock-native-tile-view');
    const serialized = JSON.parse(nativeView.props.mapStateJson);
    expect(serialized.markers).toHaveLength(1);
    expect(serialized.markers[0].isCurrentUser).toBe(true);
    expect(serialized.markers[0].profileImageUrl).toBe(
      resolveMediaUrl('/api/media/alice-avatar-v2')
    );
    expect(mockRequireNative).toHaveBeenCalled();
  });

  it('Issue 2: uses backend proxy / Nominatim User-Agent + Photon fallback on 429 and provides Retry action', async () => {
    const seenHeaders: Array<Record<string, string> | undefined> = [];
    globalThis.fetch = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes('/places/search')) {
        return {
          ok: false,
          status: 503,
          text: async () => JSON.stringify({ message: 'proxy unavailable' }),
        } as unknown as Response;
      }
      if (urlStr.includes('nominatim.openstreetmap.org')) {
        seenHeaders.push(init?.headers as Record<string, string>);
        return {
          ok: false,
          status: 429,
          json: async () => ({ error: 'Too many requests' }),
        } as unknown as Response;
      }
      if (urlStr.includes('photon.komoot.io')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            features: [
              {
                geometry: { coordinates: [78.4747, 17.3616] },
                properties: {
                  osm_id: 778899,
                  name: 'Charminar',
                  street: 'Charminar Rd',
                  city: 'Hyderabad',
                  country: 'India',
                },
              },
            ],
          }),
        } as unknown as Response;
      }
      throw new Error(`Unexpected URL ${urlStr}`);
    }) as unknown as typeof fetch;

    const results = await searchDestinationPlaces('Charminar', {
      latitude: 17.385,
      longitude: 78.4867,
    });
    expect(results).toHaveLength(1);
    expect(results[0].name).toBe('Charminar');
    expect(results[0].source).toBe('photon');
    expect(results[0].latitude).toBeCloseTo(17.3616, 4);
    expect(seenHeaders[0]?.['User-Agent']).toContain('FindMyCrew');

    // UI test: DestinationPickerModal shows specific error and working Retry button
    let failOnce = true;
    globalThis.fetch = jest.fn(async (url: RequestInfo | URL) => {
      const urlStr = String(url);
      if (urlStr.includes('/places/search')) {
        return {
          ok: false,
          status: 503,
          text: async () => '{}',
        } as unknown as Response;
      }
      if (urlStr.includes('nominatim.openstreetmap.org')) {
        if (failOnce) {
          return { ok: false, status: 429, json: async () => ({}) } as unknown as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              place_id: 404,
              osm_id: 4040,
              name: 'Golconda Fort',
              display_name: 'Golconda Fort, Ibrahim Bagh, Hyderabad, India',
              lat: '17.3833',
              lon: '78.4011',
            },
          ],
        } as unknown as Response;
      }
      if (urlStr.includes('photon.komoot.io')) {
        return { ok: false, status: 429, json: async () => ({}) } as unknown as Response;
      }
      return { ok: false, status: 500, json: async () => ({}) } as unknown as Response;
    }) as unknown as typeof fetch;

    const modal = await render(
      <ThemeProvider>
        <SafeAreaProvider initialMetrics={SafeMetrics}>
          <DestinationPickerModal
            visible
            roomId="room-final"
            currentUserMember={null}
            currentCoordinates={{ latitude: 17.385, longitude: 78.4867 }}
            currentAccuracyMeters={8}
            onClose={jest.fn()}
            onConfirmDestination={jest.fn(async () => undefined)}
            onConfirmCurrentGpsPin={jest.fn(async () => undefined)}
          />
        </SafeAreaProvider>
      </ThemeProvider>
    );

    await fireEvent.changeText(modal.getByTestId('destination-search-input'), 'Golconda');
    await waitFor(() => {
      expect(modal.getByTestId('destination-error-banner')).toBeTruthy();
      expect(modal.getByTestId('dest-search-retry-btn')).toBeTruthy();
      expect(modal.getByText(/rate limit/i)).toBeTruthy();
    });

    failOnce = false;
    await fireEvent.press(modal.getByTestId('dest-search-retry-btn'));
    await waitFor(() => {
      expect(modal.getByTestId('destination-suggestion-0')).toBeTruthy();
      expect(modal.getByText('Golconda Fort')).toBeTruthy();
    });
  });

  it('Issue 3: explains combined GPS uncertainty on MapMemberSheet without modifying real coordinates', async () => {
    const aliceMember: RoomMember = {
      id: 'mem-a',
      roomId: 'room-final',
      userId: userAlice.id,
      user: userAlice,
      role: 'ADMIN',
      joinedAt: '2026-12-10T08:00:00Z',
      presenceStatus: 'ONLINE',
      locationStatus: 'LIVE',
      isSharingLocation: true,
      markerColor: '#789579',
      lastSeenAt: '2026-12-17T09:00:00Z',
    };
    const bobMember: RoomMember = {
      id: 'mem-b',
      roomId: 'room-final',
      userId: userBob.id,
      user: userBob,
      role: 'MEMBER',
      joinedAt: '2026-12-10T08:00:00Z',
      presenceStatus: 'ONLINE',
      locationStatus: 'LIVE',
      isSharingLocation: true,
      markerColor: '#4F8460',
      lastSeenAt: '2026-12-17T09:00:00Z',
    };

    const aliceLoc: Location = {
      id: 'loc-a-2',
      userId: userAlice.id,
      latitude: 17.385,
      longitude: 78.4867,
      accuracyMeters: 15,
      altitudeMeters: null,
      speedMps: 0,
      headingDegrees: 0,
      placeLabel: 'Hyderabad',
      updatedAt: '2026-12-17T09:00:00Z',
      isSample: false,
      locationStatus: 'LIVE',
    };
    const bobLoc: Location = {
      id: 'loc-b-2',
      userId: userBob.id,
      latitude: 17.38515,
      longitude: 78.48675,
      accuracyMeters: 12,
      altitudeMeters: null,
      speedMps: 0,
      headingDegrees: 0,
      placeLabel: 'Hyderabad',
      updatedAt: '2026-12-17T09:00:00Z',
      isSample: false,
      locationStatus: 'LIVE',
    };

    const sheet = await render(
      <ThemeProvider>
        <MapMemberSheet
          roomName="Hyderabad Crew"
          members={[aliceMember, bobMember]}
          locationsByUserId={{
            [userAlice.id]: aliceLoc,
            [userBob.id]: bobLoc,
          }}
          currentUserDeviceLocation={aliceLoc}
          isSelfSharing
          selectedUserId={userBob.id}
          currentUserId={userAlice.id}
          isExpanded
          onToggleExpand={jest.fn()}
          onSelectMember={jest.fn()}
          onInspectMember={jest.fn()}
        />
      </ThemeProvider>
    );

    expect(sheet.getByTestId('map-gps-overlap-uncertainty-note')).toBeTruthy();
    expect(sheet.getByText(/Within combined GPS uncertainty/i)).toBeTruthy();
    expect(sheet.getByText(/17\.38515° N/)).toBeTruthy();
    expect(sheet.getByText(/78\.48675° E/)).toBeTruthy();
  });

  it('Issue 6: preserves original high-res photo upload without JPEG crush and serves thumbnail + full-res viewer', async () => {
    const manipulateSpy = jest.spyOn(ImageManipulator, 'manipulateAsync');
    const uploadSpy = jest
      .spyOn(mediaApiService, 'uploadImage')
      .mockImplementationOnce(async (_asset, _cat, onProgress) => {
        onProgress?.(100);
        return {
          id: 'm-orig-1',
          url: '/api/media/m-orig-1',
          thumbnailUrl: '/api/media/m-orig-1/thumbnail',
          contentType: 'image/jpeg',
          sizeBytes: 2_450_000,
          width: 2400,
          height: 1800,
          fileName: 'sunset.jpg',
        };
      });

    (ImagePicker.requestMediaLibraryPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      granted: true,
      status: 'granted',
    });
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          uri: 'file:///tmp/sunset-original.jpg',
          fileName: 'sunset.jpg',
          mimeType: 'image/jpeg',
          width: 2400,
          height: 1800,
          fileSize: 2_450_000,
        },
      ],
    });

    const onUploadedAndSend = jest.fn(async () => undefined);
    const onUploadedMediaAndSend = jest.fn(async () => undefined);

    const picker = await render(
      <ThemeProvider>
        <SafeAreaProvider initialMetrics={SafeMetrics}>
          <ChatMediaPickerModal
            visible
            onClose={jest.fn()}
            onUploadedAndSend={onUploadedAndSend}
            onUploadedMediaAndSend={onUploadedMediaAndSend}
          />
        </SafeAreaProvider>
      </ThemeProvider>
    );

    await fireEvent.press(picker.getByTestId('chat-photo-gallery-btn'));
    await waitFor(() => {
      expect(picker.getByText(/Original clarity kept/i)).toBeTruthy();
    });

    // Must NOT invoke destructive client downscaling for standard <11.5 MB photos
    expect(manipulateSpy).not.toHaveBeenCalled();

    await fireEvent.press(picker.getByTestId('chat-confirm-photo-btn'));
    await waitFor(() => {
      expect(onUploadedMediaAndSend).toHaveBeenCalledWith(
        expect.objectContaining({
          url: '/api/media/m-orig-1',
          thumbnailUrl: '/api/media/m-orig-1/thumbnail',
          width: 2400,
          height: 1800,
          sizeBytes: 2_450_000,
        }),
        ''
      );
    });
    expect(uploadSpy.mock.calls[0][0].uri).toBe('file:///tmp/sunset-original.jpg');

    // Thumbnail feed component uses initialWidth/initialHeight & thumbnail URI cleanly
    const thumbView = await render(
      <ThemeProvider>
        <ChatAttachmentImage
          uri="http://localhost:8080/api/media/m-orig-1/thumbnail"
          fallbackUri="http://localhost:8080/api/media/m-orig-1"
          initialWidth={2400}
          initialHeight={1800}
          onPress={jest.fn()}
          testID="thumb-msg-img"
        />
      </ThemeProvider>
    );
    const thumbImage = thumbView.getByTestId('thumb-msg-img');
    expect(thumbImage.props.source.uri).toBe('http://localhost:8080/api/media/m-orig-1/thumbnail');

    // Viewer opens original full-res URI & downloads original URI (NOT thumbnail!)
    const downloadSpy = jest
      .spyOn(require('../services/media/chatImageDownload'), 'downloadChatImageToGallery')
      .mockResolvedValueOnce({
        uri: 'file:///Pictures/FindMyCrew/sunset.jpg',
        fileName: 'sunset.jpg',
        locationLabel: 'Pictures/FindMyCrew',
      });

    const viewer = await render(
      <ThemeProvider>
        <SafeAreaProvider initialMetrics={SafeMetrics}>
          <ToastProvider>
            <ChatImageViewerModal
              visible
              image={{
                uri: 'http://localhost:8080/api/media/m-orig-1',
                previewUri: 'http://localhost:8080/api/media/m-orig-1/thumbnail',
                senderName: 'Alice Verma',
              }}
              onClose={jest.fn()}
            />
          </ToastProvider>
        </SafeAreaProvider>
      </ThemeProvider>
    );
    expect(viewer.getByTestId('chat-viewer-image').props.source.uri).toBe(
      'http://localhost:8080/api/media/m-orig-1'
    );
    await fireEvent.press(viewer.getByTestId('chat-viewer-download-btn'));
    await waitFor(() => {
      expect(downloadSpy).toHaveBeenCalledWith(
        'http://localhost:8080/api/media/m-orig-1',
        expect.any(Object)
      );
    });
    expect(downloadChatImageToGallery).toBeDefined();
  });

  it('Issues 4, 5 & 7: removes duplicate GPS route button, shows Android background restriction alert, and preserves session route cache', async () => {
    const getCachedRoadRoutesMock = jest.fn(() => ({
      originLat: 17.385,
      originLng: 78.4867,
      destLat: 17.3616,
      destLng: 78.4747,
      mode: 'driving' as const,
      fetchedAt: Date.now(),
      routes: [
        {
          routeId: 'cached-0',
          routeIndex: 0,
          summary: 'Cached NH-44 Corridor',
          userId: userAlice.id,
          memberName: userAlice.fullName,
          color: '#2979FF',
          isSelected: true,
          isAlternative: false,
          travelMode: 'driving' as const,
          coordinates: [
            { latitude: 17.385, longitude: 78.4867 },
            { latitude: 17.372, longitude: 78.48 },
            { latitude: 17.3616, longitude: 78.4747 },
          ],
          distanceMeters: 3400,
          durationSeconds: 540,
          source: 'osrm' as const,
        },
      ],
    }));

    jest.spyOn(require('../context/AuthContext'), 'useAuth').mockReturnValue({
      user: userAlice,
      isAuthenticated: true,
    });
    jest.spyOn(require('../context/CrewContext'), 'useCrew').mockReturnValue({
      rooms: [
        {
          id: 'room-final',
          name: 'Hyderabad Crew',
          description: 'City',
          inviteCode: 'HYD1-2026',
          iconName: 'compass',
          accentColor: '#789579',
          createdByUserId: userAlice.id,
          createdByName: userAlice.fullName,
          currentUserRole: 'ADMIN',
          isActive: true,
          memberCount: 1,
          activeMemberCount: 1,
          createdAt: '2026-12-10T08:00:00Z',
          updatedAt: '2026-12-10T08:00:00Z',
        },
      ],
      isLoadingRooms: false,
      getRoomMembers: () => [],
      fetchRoomDetails: jest.fn(async () => undefined),
    });
    const locSpy = jest.spyOn(require('../hooks/useCurrentLocation'), 'useCurrentLocation').mockReturnValue({
      permissionDetails: {
        supported: true,
        granted: true,
        backgroundGranted: false,
        canAskAgain: true,
        state: 'GRANTED',
        accuracyAuthorization: 'FULL',
        servicesEnabled: true,
      },
      currentLocation: null,
      staleLocation: null,
      hasResolvedInitialPermission: true,
      isLoadingLocation: false,
      locationError: null,
      isPreciseLocationEnabled: true,
      isNetworkConnected: true,
      isFocused: true,
      openConsentPrompt: jest.fn(),
      refreshLocation: jest.fn(async () => null),
      openDeviceSettings: jest.fn(async () => ({ opened: true })),
    });
    const syncSpy = jest.spyOn(require('../context/LiveSyncContext'), 'useLiveSync').mockReturnValue({
      isSharingEnabled: true,
      isTogglingSharing: false,
      wsConnectionState: 'CONNECTED',
      pendingOfflineCount: 0,
      isFlushingOfflineQueue: false,
      backgroundTrackingStatus: {
        available: true,
        active: true,
        pendingOfflineCount: 0,
        lastLocationTimestampMs: Date.now(),
        lastSyncTimestampMs: Date.now(),
        batteryOptimizationIgnored: false,
        online: true,
        lastSyncError: null,
      },
      getRoomMemberLocations: () => ({}),
      getRoomMapLocations: () => ({}),
      getRoomMemberPresence: () => ({}),
      getRoomDestination: () => ({
        roomId: 'room-final',
        sharedByUserId: userAlice.id,
        sharedByName: userAlice.fullName,
        placeId: 'p1',
        name: 'Charminar',
        address: 'Hyderabad',
        latitude: 17.3616,
        longitude: 78.4747,
        updatedAt: '2026-12-17T09:00:00Z',
      }),
      setRoomDestination: jest.fn(),
      clearRoomDestination: jest.fn(async () => undefined),
      getCachedRoadRoutes: getCachedRoadRoutesMock,
      setCachedRoadRoutes: jest.fn(),
      clearCachedRoadRoutes: jest.fn(),
      startLocationSharing: jest.fn(async () => true),
      stopLocationSharing: jest.fn(async () => true),
      refreshRoomLocations: jest.fn(async () => null),
      backgroundTrackingEnabled: false,
    });

    const { LiveMapScreen } = require('../screens/Map/LiveMapScreen');
    const screen = await render(
      <ThemeProvider>
        <SafeAreaProvider initialMetrics={SafeMetrics}>
          <ToastProvider>
            <LiveMapScreen />
          </ToastProvider>
        </SafeAreaProvider>
      </ThemeProvider>
    );

    // Single Enable GPS CTA button; map-self-route-gps-prompt is a non-clickable informational pill (no duplicate button)
    expect(screen.getByTestId('map-route-enable-gps-btn')).toBeTruthy();
    const promptNode = screen.getByTestId('map-self-route-gps-prompt');
    expect(promptNode.props.onPress).toBeUndefined();

    // When background tracking is DISABLED (foreground-only default), restriction banner is suppressed
    expect(screen.queryByText('Background Tracking Restricted')).toBeNull();
    expect(screen.queryByText('Background Tracking Setup Needed')).toBeNull();
    expect(LiveSyncModule.LiveSyncProvider).toBeDefined();

    syncSpy.mockReturnValue({
      isSharingEnabled: true,
      isTogglingSharing: false,
      wsConnectionState: 'CONNECTED',
      pendingOfflineCount: 0,
      isFlushingOfflineQueue: false,
      backgroundTrackingStatus: {
        available: true,
        active: true,
        pendingOfflineCount: 0,
        lastLocationTimestampMs: Date.now(),
        lastSyncTimestampMs: Date.now(),
        batteryOptimizationIgnored: false,
        online: true,
        lastSyncError: null,
      },
      getRoomMemberLocations: () => ({}),
      getRoomMapLocations: () => ({}),
      getRoomMemberPresence: () => ({}),
      getRoomDestination: () => ({
        roomId: 'room-final',
        sharedByUserId: userAlice.id,
        sharedByName: userAlice.fullName,
        placeId: 'p1',
        name: 'Charminar',
        address: 'Hyderabad',
        latitude: 17.3616,
        longitude: 78.4747,
        updatedAt: '2026-12-17T09:00:00Z',
      }),
      setRoomDestination: jest.fn(),
      clearRoomDestination: jest.fn(async () => undefined),
      getCachedRoadRoutes: getCachedRoadRoutesMock,
      setCachedRoadRoutes: jest.fn(),
      clearCachedRoadRoutes: jest.fn(),
      startLocationSharing: jest.fn(async () => true),
      stopLocationSharing: jest.fn(async () => true),
      refreshRoomLocations: jest.fn(async () => null),
      backgroundTrackingEnabled: true,
    });
    const screenEnabled = await render(
      <ThemeProvider>
        <SafeAreaProvider initialMetrics={SafeMetrics}>
          <ToastProvider>
            <LiveMapScreen />
          </ToastProvider>
        </SafeAreaProvider>
      </ThemeProvider>
    );
    expect(screenEnabled.getByText('Allow Background Location')).toBeTruthy();
    expect(screenEnabled.getByText(/Allow all the time/i)).toBeTruthy();

    // Crucial regression check: Allow background usage = ON ("Optimized") with backgroundGranted=true & serviceRunning=true
    // MUST NOT display any false "Background Tracking Restricted" warning even when isIgnoringBatteryOptimizations() === false.
    locSpy.mockReturnValue({
      permissionDetails: {
        supported: true,
        granted: true,
        backgroundGranted: true,
        canAskAgain: true,
        state: 'BACKGROUND_GRANTED',
        precisionLevel: 'PRECISE',
        gpsHardwareAvailable: true,
        servicesEnabled: true,
      },
      currentLocation: null,
      staleLocation: null,
      hasResolvedInitialPermission: true,
      isLoadingLocation: false,
      locationError: null,
      isPreciseLocationEnabled: true,
      isNetworkConnected: true,
      isFocused: true,
      openConsentPrompt: jest.fn(),
      refreshLocation: jest.fn(async () => null),
      openDeviceSettings: jest.fn(async () => ({ opened: true })),
    });
    syncSpy.mockReturnValue({
      isSharingEnabled: true,
      isTogglingSharing: false,
      wsConnectionState: 'CONNECTED',
      pendingOfflineCount: 0,
      isFlushingOfflineQueue: false,
      backgroundTrackingEnabled: true,
      backgroundTrackingStatus: {
        supported: true,
        platform: 'android',
        mode: 'NATIVE_FOREGROUND_SERVICE',
        sharingEnabled: true,
        serviceRunning: true,
        taskManagerActive: false,
        batteryOptimizationIgnored: false,
        backgroundRestricted: false,
        powerSaveMode: false,
        appStandbyBucket: 20,
        batteryMode: 'OPTIMIZED_ALLOWED',
        oemAggressiveBatteryManagement: true,
        manufacturer: 'OnePlus',
        online: true,
        pendingQueueCount: 0,
        lastFixAt: Date.now(),
        lastSyncAt: Date.now(),
        browserLimitationNotice: null,
      },
      getRoomMemberLocations: () => ({}),
      getRoomMapLocations: () => ({}),
      getRoomMemberPresence: () => ({}),
      getRoomDestination: () => null,
      setRoomDestination: jest.fn(),
      clearRoomDestination: jest.fn(async () => undefined),
      getCachedRoadRoutes: getCachedRoadRoutesMock,
      setCachedRoadRoutes: jest.fn(),
      clearCachedRoadRoutes: jest.fn(),
      startLocationSharing: jest.fn(async () => true),
      stopLocationSharing: jest.fn(async () => true),
      refreshRoomLocations: jest.fn(async () => null),
    });

    const screenAllowedOptimized = await render(
      <ThemeProvider>
        <SafeAreaProvider initialMetrics={SafeMetrics}>
          <ToastProvider>
            <LiveMapScreen />
          </ToastProvider>
        </SafeAreaProvider>
      </ThemeProvider>
    );
    expect(screenAllowedOptimized.queryByText('Background Tracking Restricted')).toBeNull();
    expect(screenAllowedOptimized.queryByText('Background Usage Restricted')).toBeNull();
    expect(screenAllowedOptimized.queryByText('Background Service Paused')).toBeNull();
  });
});
