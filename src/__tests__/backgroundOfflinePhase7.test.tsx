import React from 'react';
import { Platform, Text } from 'react-native';
import { act, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as ExpoLocation from 'expo-location';
import NetInfo from '@react-native-community/netinfo';
import {
  AuthProvider,
  CrewProvider,
  LiveSyncProvider,
  LocationProvider,
  ToastProvider,
} from '../context';
import { useLiveSync } from '../hooks';
import { MapMemberSheet } from '../components/map/MapMemberSheet';
import { SettingsScreen } from '../screens/Settings/SettingsScreen';
import {
  BACKGROUND_LOCATION_TASK_NAME,
  backgroundLocationCoordinator,
  BROWSER_BACKGROUND_LIMITATION_NOTICE,
  locationPermissionService,
  OFFLINE_MAX_AGE_MS,
  offlineLocationQueue,
} from '../services/location';
import {
  locationApiService,
  memberLocationDtoToMapLocation,
} from '../services/api/locationApi';
import { tokenStorage } from '../services/storage/tokenStorage';
import { DeviceLocation, MemberLocationDto, RoomMember } from '../types';

const mockNavigate = jest.fn();

jest.mock('../services/api/restAuthClient', () => {
  const { mockAuthApiService } = jest.requireActual(
    '../services/api/mockApiClient'
  );
  return {
    restAuthApiService: {
      ...mockAuthApiService,
      getCurrentUser: jest.fn(async () => ({
        id: 'usr-auth-1',
        fullName: 'Alex Mercer',
        username: 'alex.mercer',
        email: 'alex@findmycrew.app',
        avatarColor: '#789579',
        avatarInitials: 'AM',
        createdAt: '2026-12-10T08:00:00Z',
      })),
    },
  };
});

jest.mock('../services/api/roomApi', () => {
  const sampleRoom = {
    id: 'room-live-1',
    name: 'Sunset Roadtrip',
    description: 'Pacific Coast Live Crew',
    inviteCode: 'SUNS-9911',
    iconName: 'car-sport',
    accentColor: '#789579',
    createdByUserId: 'usr-auth-1',
    createdByName: 'Alex Mercer',
    currentUserRole: 'ADMIN',
    isActive: true,
    memberCount: 2,
    activeMemberCount: 1,
    createdAt: '2026-12-10T09:00:00Z',
    updatedAt: '2026-12-10T09:00:00Z',
  };

  const sampleDetails = {
    room: sampleRoom,
    members: [
      {
        id: 'rm-self',
        roomId: sampleRoom.id,
        userId: 'usr-auth-1',
        user: {
          id: 'usr-auth-1',
          fullName: 'Alex Mercer',
          username: 'alex.mercer',
          email: 'alex@findmycrew.app',
          avatarColor: '#789579',
          avatarInitials: 'AM',
          createdAt: '2026-12-10T08:00:00Z',
        },
        role: 'ADMIN',
        membershipStatus: 'ACTIVE',
        joinedAt: '2026-12-10T09:00:00Z',
        presenceStatus: 'SHARING_DISABLED',
        isSharingLocation: false,
        markerColor: '#789579',
        lastSeenAt: '2026-12-10T09:00:00Z',
      },
      {
        id: 'rm-maya',
        roomId: sampleRoom.id,
        userId: 'usr-maya',
        user: {
          id: 'usr-maya',
          fullName: 'Maya Lin',
          username: 'maya.lin',
          email: 'maya@findmycrew.app',
          avatarColor: '#4F8460',
          avatarInitials: 'ML',
          createdAt: '2026-12-10T08:30:00Z',
        },
        role: 'MEMBER',
        membershipStatus: 'ACTIVE',
        joinedAt: '2026-12-10T09:15:00Z',
        presenceStatus: 'ONLINE',
        locationStatus: 'BUFFERED',
        isSharingLocation: true,
        markerColor: '#4F8460',
        lastSeenAt: '2026-12-10T09:15:00Z',
      },
    ],
    invitations: [],
  };

  return {
    roomApiService: {
      getRooms: jest.fn(async () => [sampleRoom]),
      getRoomDetails: jest.fn(async () => sampleDetails),
    },
  };
});

jest.mock('../services/api/invitationApi', () => ({
  invitationApiService: {
    listIncomingInvitations: jest.fn(async () => []),
  },
}));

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
      isFocused: () => true,
    }),
    useRoute: () => ({ params: { roomId: 'room-live-1' } }),
  };
});

jest.mock('../services/websocket/locationWebSocketClient', () => {
  const actual = jest.requireActual('../services/websocket/locationWebSocketClient');
  return {
    ...actual,
    locationWebSocketClient: {
      getState: jest.fn(() => 'CONNECTED'),
      isConnected: jest.fn(() => true),
      subscribeConnectionState: jest.fn((cb: (state: string) => void) => {
        cb('CONNECTED');
        return jest.fn();
      }),
      subscribeErrors: jest.fn(() => jest.fn()),
      connect: jest.fn(async () => undefined),
      disconnect: jest.fn(async () => undefined),
      subscribeRoomLocations: jest.fn(() => jest.fn()),
      publishLocationUpdate: jest.fn(() => true),
      publishStartSharing: jest.fn(() => true),
      publishStopSharing: jest.fn(() => true),
    },
  };
});

jest.mock('../services/api/locationApi', () => {
  const actual = jest.requireActual('../services/api/locationApi');
  return {
    ...actual,
    locationApiService: {
      startSharing: jest.fn(async () => ({
        sharingEnabled: true,
        activeRoomCount: 1,
        activeRoomIds: ['room-live-1'],
        status: 'LIVE',
        lastUpdated: new Date().toISOString(),
        latestLocation: null,
      })),
      stopSharing: jest.fn(async () => ({
        sharingEnabled: false,
        activeRoomCount: 1,
        activeRoomIds: ['room-live-1'],
        status: 'SHARING_DISABLED',
        lastUpdated: new Date().toISOString(),
        latestLocation: null,
      })),
      getSharingStatus: jest.fn(async () => ({
        sharingEnabled: false,
        activeRoomCount: 1,
        activeRoomIds: ['room-live-1'],
        status: 'SHARING_DISABLED',
        lastUpdated: null,
        latestLocation: null,
      })),
      updateLocation: jest.fn(async () => undefined),
      syncOfflineBatch: jest.fn(async ({ points }) => ({
        receivedCount: points.length,
        acceptedCount: points.length,
        duplicateCount: 0,
        ignoredOlderCount: 0,
        rejectedCount: 0,
        syncedFixIds: points.map((p: { clientFixId: string }) => p.clientFixId),
        rejectedFixIds: [],
        latestLocation: null,
      })),
      getRoomLocationsSnapshot: jest.fn(async () => ({
        roomId: 'room-live-1',
        roomName: 'Sunset Roadtrip',
        totalMembers: 2,
        sharingMemberCount: 1,
        liveMemberCount: 0,
        serverTime: new Date().toISOString(),
        members: [],
      })),
    },
  };
});

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

const renderTree = (ui: React.ReactElement) =>
  render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <ToastProvider>
        <AuthProvider>
          <CrewProvider>
            <LocationProvider>
              <LiveSyncProvider>{ui}</LiveSyncProvider>
            </LocationProvider>
          </CrewProvider>
        </AuthProvider>
      </ToastProvider>
    </SafeAreaProvider>
  );

const SyncHarness: React.FC<{
  onExpose: (sync: ReturnType<typeof useLiveSync>) => void;
}> = ({ onExpose }) => {
  const sync = useLiveSync();
  React.useEffect(() => {
    onExpose(sync);
  });
  return <Text testID="harness-pending">{String(sync.pendingOfflineCount)}</Text>;
};

describe('Phase 7 Native Background Tracking, Offline GPS Buffering & Auto-Sync', () => {
  const originalOs = Platform.OS;

  beforeEach(async () => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    await tokenStorage.saveToken('jwt-phase7-test-token', true);
    await offlineLocationQueue.clearAll();

    (ExpoLocation.hasServicesEnabledAsync as jest.Mock).mockResolvedValue(true);
    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ExpoLocation.getBackgroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ExpoLocation.requestBackgroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ExpoLocation.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: {
        latitude: 37.7749,
        longitude: -122.4194,
        accuracy: 7,
        altitude: 12,
        altitudeAccuracy: 3,
        speed: 0.8,
        heading: 90,
      },
      timestamp: Date.now(),
      mocked: false,
    });
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
  });

  it('buffers offline GPS fixes chronologically, prunes >24h fixes, and prevents duplicate flushes', async () => {
    const now = Date.now();
    const expiredFix: DeviceLocation = {
      latitude: 37.76,
      longitude: -122.43,
      accuracy: 8,
      altitude: 10,
      speed: 0,
      heading: 0,
      timestamp: now - OFFLINE_MAX_AGE_MS - 60_000,
    };
    const newerFix: DeviceLocation = {
      latitude: 37.781,
      longitude: -122.411,
      accuracy: 6,
      altitude: 12,
      speed: 1.5,
      heading: 85,
      timestamp: now - 30_000,
    };
    const olderValidFix: DeviceLocation = {
      latitude: 37.7749,
      longitude: -122.4194,
      accuracy: 9,
      altitude: 11,
      speed: 0.4,
      heading: 40,
      timestamp: now - 120_000,
    };

    const rejectedExpired = await offlineLocationQueue.enqueueFix(expiredFix, 1, now);
    expect(rejectedExpired).toBeNull();

    // Insert newer first, older second -> chronological read returns older BEFORE newer
    await offlineLocationQueue.enqueueFix(newerFix, 2, now);
    await offlineLocationQueue.enqueueFix(olderValidFix, 1, now);

    const batch = await offlineLocationQueue.getChronologicalBatch(10, now);
    expect(batch).toHaveLength(2);
    expect(batch[0].deviceTimestamp).toBeLessThan(batch[1].deviceTimestamp);
    expect(batch[0].latitude).toBeCloseTo(37.7749, 4);
    expect(batch[1].latitude).toBeCloseTo(37.781, 4);

    // Concurrent flush mutex coalesces overlapping flushes into a single batch API call
    const [resA, resB] = await Promise.all([
      offlineLocationQueue.flushPendingFixes(),
      offlineLocationQueue.flushPendingFixes(),
    ]);
    expect(locationApiService.syncOfflineBatch).toHaveBeenCalledTimes(1);
    expect(resA.syncedCount).toBe(2);
    expect(resB.syncedCount).toBe(2);
    expect(await offlineLocationQueue.getPendingCount()).toBe(0);
  });

  it('retains queued fixes when network upload fails transiently', async () => {
    const now = Date.now();
    await offlineLocationQueue.enqueueFix(
      {
        latitude: 28.6139,
        longitude: 77.209,
        accuracy: 10,
        altitude: 210,
        speed: 0,
        heading: 0,
        timestamp: now - 15_000,
      },
      1,
      now
    );

    (locationApiService.syncOfflineBatch as jest.Mock).mockRejectedValueOnce(
      new Error('Network timeout')
    );

    const failedFlush = await offlineLocationQueue.flushPendingFixes();
    expect(failedFlush.error).toContain('Network timeout');
    expect(failedFlush.remainingCount).toBe(1);
    expect(await offlineLocationQueue.getPendingCount()).toBe(1);
  });

  it('starts background TaskManager only after explicit consent and stops + clears queue on Stop Sharing', async () => {
    let exposedSync: ReturnType<typeof useLiveSync> | null = null;
    await renderTree(<SyncHarness onExpose={(s) => (exposedSync = s)} />);

    await waitFor(() => {
      expect(exposedSync).not.toBeNull();
    });

    await act(async () => {
      // Foreground-only sharing works when backgroundTrackingEnabled === false without auto-starting TaskManager
      const fgStarted = await exposedSync!.startLocationSharing();
      expect(fgStarted).toBe(true);
    });
    expect(ExpoLocation.startLocationUpdatesAsync).not.toHaveBeenCalled();

    await act(async () => {
      await exposedSync!.setBackgroundTrackingEnabled?.(true);
      await exposedSync!.stopLocationSharing();
    });
    (locationApiService.startSharing as jest.Mock).mockClear();
    (locationApiService.stopSharing as jest.Mock).mockClear();

    await act(async () => {
      const started = await exposedSync!.startLocationSharing();
      expect(started).toBe(true);
    });

    expect(locationApiService.startSharing).toHaveBeenCalledTimes(1);
    expect(ExpoLocation.startLocationUpdatesAsync).toHaveBeenCalledWith(
      BACKGROUND_LOCATION_TASK_NAME,
      expect.objectContaining({
        distanceInterval: 5,
        timeInterval: 5000,
        pausesUpdatesAutomatically: false,
      })
    );

    await offlineLocationQueue.enqueueFix({
      latitude: 37.775,
      longitude: -122.418,
      accuracy: 8,
      altitude: null,
      speed: null,
      heading: null,
      timestamp: Date.now() - 5000,
    });
    expect(await offlineLocationQueue.getPendingCount()).toBe(1);

    (ExpoLocation.hasStartedLocationUpdatesAsync as jest.Mock).mockResolvedValueOnce(true);
    await act(async () => {
      await exposedSync!.stopLocationSharing();
    });

    expect(ExpoLocation.stopLocationUpdatesAsync).toHaveBeenCalledWith(
      BACKGROUND_LOCATION_TASK_NAME
    );
    expect(locationApiService.stopSharing).toHaveBeenCalledTimes(1);
    expect(await offlineLocationQueue.getPendingCount()).toBe(0);
  });

  it('auto-flushes offline queue via NetInfo when connection transitions offline -> online', async () => {
    let netListener:
      | ((state: { isConnected: boolean; isInternetReachable: boolean }) => void)
      | undefined;

    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
      isConnected: false,
      isInternetReachable: false,
    });
    (NetInfo.addEventListener as jest.Mock).mockImplementationOnce((cb) => {
      netListener = cb;
      return jest.fn();
    });

    let exposedSync: ReturnType<typeof useLiveSync> | null = null;
    await renderTree(<SyncHarness onExpose={(s) => (exposedSync = s)} />);

    await waitFor(() => expect(exposedSync).not.toBeNull());

    await act(async () => {
      await exposedSync!.startLocationSharing();
    });

    await offlineLocationQueue.enqueueFix({
      latitude: 37.784,
      longitude: -122.409,
      accuracy: 6,
      altitude: 15,
      speed: 2.1,
      heading: 75,
      timestamp: Date.now() - 10_000,
    });
    expect(await offlineLocationQueue.getPendingCount()).toBe(1);

    await act(async () => {
      netListener?.({ isConnected: true, isInternetReachable: true });
    });

    await waitFor(() => {
      expect(locationApiService.syncOfflineBatch).toHaveBeenCalledTimes(1);
    });
    expect(await offlineLocationQueue.getPendingCount()).toBe(0);
  });

  it('maps and renders BUFFERED distinct from LIVE, STALE, and OFFLINE on MapMemberSheet', async () => {
    const bufferedDto: MemberLocationDto = {
      userId: 'usr-maya',
      fullName: 'Maya Lin',
      username: 'maya.lin',
      avatarColor: '#4F8460',
      avatarInitials: 'ML',
      markerColor: '#4F8460',
      sharingEnabled: true,
      status: 'BUFFERED',
      online: true,
      latitude: 37.781,
      longitude: -122.411,
      accuracy: 7,
      quality: 'HIGH',
      altitude: 14,
      speed: 1.5,
      heading: 80,
      deviceTimestamp: new Date(Date.now() - 12_000).toISOString(),
      serverReceivedAt: new Date().toISOString(),
      updateSequence: 2,
      buffered: true,
    };

    const mapped = memberLocationDtoToMapLocation(bufferedDto);
    expect(mapped).not.toBeNull();
    expect(mapped?.buffered).toBe(true);
    expect(mapped?.locationStatus).toBe('BUFFERED');
    expect(mapped?.placeLabel).toBe('Buffered (Offline Synced)');

    const members: RoomMember[] = [
      {
        id: 'rm-maya',
        roomId: 'room-live-1',
        userId: 'usr-maya',
        user: {
          id: 'usr-maya',
          fullName: 'Maya Lin',
          username: 'maya.lin',
          email: 'maya@findmycrew.app',
          avatarColor: '#4F8460',
          avatarInitials: 'ML',
          createdAt: '2026-12-10T08:30:00Z',
        },
        role: 'MEMBER',
        joinedAt: '2026-12-10T09:15:00Z',
        presenceStatus: 'ONLINE',
        locationStatus: 'BUFFERED',
        isSharingLocation: true,
        markerColor: '#4F8460',
        lastSeenAt: new Date().toISOString(),
      },
    ];

    const { getAllByText } = await render(
      <MapMemberSheet
        roomName="Sunset Roadtrip"
        members={members}
        locationsByUserId={{ 'usr-maya': mapped! }}
        selectedUserId="usr-maya"
        currentUserId="usr-auth-1"
        isExpanded
        onToggleExpand={jest.fn()}
        onSelectMember={jest.fn()}
        onInspectMember={jest.fn()}
      />
    );

    expect(getAllByText('Buffered GPS').length).toBeGreaterThanOrEqual(1);
  });

  it('requests foreground + notification + background permissions sequentially and reports Web browser limitation cleanly', async () => {
    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: 'undetermined',
      granted: false,
      canAskAgain: true,
    });
    (ExpoLocation.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });

    const details = await locationPermissionService.requestBackgroundPermission();
    expect(ExpoLocation.requestBackgroundPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(details.backgroundGranted).toBe(true);

    // Web platform must explicitly surface browser background limitation
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    const webStatus = await backgroundLocationCoordinator.getStatus(true);
    expect(webStatus.supported).toBe(false);
    expect(webStatus.mode).toBe('BROWSER_FOREGROUND_ONLY');
    expect(webStatus.browserLimitationNotice).toBe(
      BROWSER_BACKGROUND_LIMITATION_NOTICE
    );

    const { getByText } = await renderTree(<SettingsScreen />);
    await waitFor(() => {
      expect(getByText('Background Tracking')).toBeTruthy();
      expect(getByText('Offline GPS Queue')).toBeTruthy();
      expect(getByText(BROWSER_BACKGROUND_LIMITATION_NOTICE)).toBeTruthy();
    });
  });
});
