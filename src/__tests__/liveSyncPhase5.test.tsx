import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as ExpoLocation from 'expo-location';
import { Client } from '@stomp/stompjs';
import {
  AuthProvider,
  CrewProvider,
  LiveSyncProvider,
  LocationProvider,
  ToastProvider,
} from '../context';
import { LiveMapScreen } from '../screens/Map/LiveMapScreen';
import { RoomDetailsScreen } from '../screens/Rooms/RoomDetailsScreen';
import { SettingsScreen } from '../screens/Settings/SettingsScreen';
import { MemberDetailsScreen } from '../screens/Map/MemberDetailsScreen';
import { evaluateLocationTransmission, calculateDistanceMeters } from '../services/location/locationSyncFilters';
import { LocationWebSocketClient } from '../services/websocket/locationWebSocketClient';
import { locationApiService } from '../services/api/locationApi';
import { tokenStorage } from '../services/storage/tokenStorage';
import { DeviceLocation, LocationBroadcastEventDto } from '../types';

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
    activeMemberCount: 0,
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
        presenceStatus: 'SHARING_DISABLED',
        isSharingLocation: false,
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

const mockRoomTopicHandlers = new Map<string, (evt: LocationBroadcastEventDto) => void>();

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
      subscribeRoomLocations: jest.fn(
        (roomId: string, handler: (evt: LocationBroadcastEventDto) => void) => {
          mockRoomTopicHandlers.set(roomId, handler);
          return () => mockRoomTopicHandlers.delete(roomId);
        }
      ),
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
      getRoomLocationsSnapshot: jest.fn(async () => ({
        roomId: 'room-live-1',
        roomName: 'Sunset Roadtrip',
        totalMembers: 2,
        sharingMemberCount: 0,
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

const renderLiveTree = (ui: React.ReactElement) =>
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

describe('Phase 5 Real-Time Location Sharing & Sync', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockRoomTopicHandlers.clear();
    await tokenStorage.saveToken('phase5-jwt', true);
    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ExpoLocation.hasServicesEnabledAsync as jest.Mock).mockResolvedValue(true);
    (ExpoLocation.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: {
        latitude: 37.7749,
        longitude: -122.4194,
        accuracy: 7,
        altitude: 15,
        altitudeAccuracy: 3,
        heading: 90,
        speed: 1.5,
      },
      timestamp: Date.now(),
      mocked: false,
    });
  });

  it('filters movement distance, stale locations, and out-of-order updates cleanly', () => {
    const now = Date.now();
    const baseLoc: DeviceLocation = {
      latitude: 37.7749,
      longitude: -122.4194,
      accuracy: 8,
      altitude: 15,
      speed: 1.2,
      heading: 90,
      timestamp: now,
    };

    expect(evaluateLocationTransmission(baseLoc, null).reason).toBe('INITIAL_FIX');

    // Jitter less than 5m within interval should not spam server
    const tinyJitter: DeviceLocation = {
      ...baseLoc,
      latitude: 37.77491,
      longitude: -122.41941,
      timestamp: now + 3000,
    };
    const jitterDistance = calculateDistanceMeters(
      baseLoc.latitude,
      baseLoc.longitude,
      tinyJitter.latitude,
      tinyJitter.longitude
    );
    expect(jitterDistance).toBeLessThan(5);
    expect(
      evaluateLocationTransmission(tinyJitter, baseLoc, {
        lastSentAtMs: now,
        nowMs: now + 3000,
      }).shouldTransmit
    ).toBe(false);

    // Meaningful movement >= 5m after throttle window should transmit
    const movedLoc: DeviceLocation = {
      ...baseLoc,
      latitude: 37.7751,
      longitude: -122.4194,
      timestamp: now + 3000,
    };
    expect(
      evaluateLocationTransmission(movedLoc, baseLoc, {
        lastSentAtMs: now,
        nowMs: now + 3000,
      })
    ).toMatchObject({ shouldTransmit: true, reason: 'MEANINGFUL_MOVEMENT' });

    // Out-of-order timestamp is rejected
    const olderLoc: DeviceLocation = {
      ...baseLoc,
      latitude: 37.779,
      timestamp: now - 1000,
    };
    expect(evaluateLocationTransmission(olderLoc, baseLoc).reason).toBe('OUT_OF_ORDER');

    // Stale cached GPS fix is rejected
    const staleLoc: DeviceLocation = {
      ...baseLoc,
      timestamp: now - 60000,
      isStale: true,
    };
    expect(evaluateLocationTransmission(staleLoc, baseLoc).reason).toBe('INVALID_OR_STALE');
  });

  it('connects LocationWebSocketClient with JWT, subscribes rooms, and reconnects safely', async () => {
    const fakeSubs: Array<{ dest: string; cb: (msg: { body: string }) => void; unsub: jest.Mock }> = [];
    let capturedConfig: ConstructorParameters<typeof Client>[0] | null = null;

    const mockClientInstance = {
      connected: false,
      active: false,
      brokerURL: 'ws://localhost:8080/ws',
      connectHeaders: {},
      activate: jest.fn(function (this: any) {
        this.active = true;
      }),
      deactivate: jest.fn(async function (this: any) {
        this.active = false;
        this.connected = false;
      }),
      subscribe: jest.fn((dest: string, cb: (msg: { body: string }) => void) => {
        const sub = { dest, cb, unsub: jest.fn() };
        fakeSubs.push(sub);
        return { id: dest, unsubscribe: sub.unsub };
      }),
      publish: jest.fn(),
    } as unknown as Client;

    const wsClient = new LocationWebSocketClient({
      getBrokerUrl: () => 'ws://localhost:8080/ws',
      getAuthToken: async () => 'jwt-live-secret',
      createClient: (cfg) => {
        capturedConfig = cfg;
        return mockClientInstance;
      },
    });

    const states: string[] = [];
    wsClient.subscribeConnectionState((st) => states.push(st));

    const received: LocationBroadcastEventDto[] = [];
    const unsubscribeRoom = wsClient.subscribeRoomLocations('room-99', (evt) => {
      received.push(evt);
    });

    const connectPromise = wsClient.connect();
    await act(async () => {
      await Promise.resolve();
    });
    expect(capturedConfig).not.toBeNull();
    await capturedConfig!.beforeConnect!(mockClientInstance);
    expect(mockClientInstance.connectHeaders).toEqual({
      Authorization: 'Bearer jwt-live-secret',
    });

    (mockClientInstance as any).connected = true;
    capturedConfig!.onConnect!({} as any);
    await connectPromise;

    expect(wsClient.isConnected()).toBe(true);
    expect(states).toContain('CONNECTED');
    expect(fakeSubs.some((s) => s.dest === '/topic/rooms/room-99/locations')).toBe(true);

    // Incoming WebSocket frame propagates cleanly
    const roomSub = fakeSubs.find((s) => s.dest === '/topic/rooms/room-99/locations');
    roomSub!.cb({
      body: JSON.stringify({
        eventType: 'LOCATION_UPDATED',
        roomId: 'room-99',
        userId: 'usr-maya',
        eventTimestamp: new Date().toISOString(),
        memberLocation: null,
      }),
    });
    expect(received).toHaveLength(1);
    expect(received[0].eventType).toBe('LOCATION_UPDATED');

    expect(
      wsClient.publishLocationUpdate('room-99', {
        latitude: 37.7,
        longitude: -122.4,
        accuracy: 9,
        deviceTimestamp: Date.now(),
        updateSequence: 1,
      })
    ).toBe(true);
    expect(mockClientInstance.publish).toHaveBeenCalledTimes(1);

    unsubscribeRoom();
    await wsClient.disconnect(true);
    expect(wsClient.getState()).toBe('DISCONNECTED');
  });

  it('starts OFF by default, toggles real sharing, and updates LiveMapScreen & RoomDetails on WS events', async () => {
    const view = await renderLiveTree(
      <>
        <SettingsScreen />
        <LiveMapScreen />
        <RoomDetailsScreen
          navigation={{ navigate: mockNavigate } as any}
          route={{
            key: 'RoomDetails',
            name: 'RoomDetails',
            params: { roomId: 'room-live-1' },
          }}
        />
        <MemberDetailsScreen
          navigation={{ navigate: mockNavigate } as any}
          route={{
            key: 'MemberDetails',
            name: 'MemberDetails',
            params: { roomId: 'room-live-1', memberId: 'rm-maya' },
          }}
        />
      </>
    );

    await waitFor(() => {
      expect(view.getAllByText('Sunset Roadtrip').length).toBeGreaterThan(0);
      expect(mockRoomTopicHandlers.has('room-live-1')).toBe(true);
    });

    // Sharing is OFF by default
    const sharingSwitch = view.getByLabelText('Toggle live location sharing');
    expect(sharingSwitch.props.value).toBe(false);

    // Explicit consent enables real backend location sharing
    await fireEvent(sharingSwitch, 'valueChange', true);
    expect(view.getByText('Start Live Location Sharing?')).toBeTruthy();
    const startButtons = view.getAllByText('Start Sharing');
    await fireEvent.press(startButtons[0]);

    await waitFor(() => {
      expect(locationApiService.startSharing).toHaveBeenCalledTimes(1);
      expect(view.getByText('Sharing Live • Stop')).toBeTruthy();
    });

    // Broadcast friend Maya's live GPS fix via WebSocket topic handler
    await act(async () => {
      mockRoomTopicHandlers.get('room-live-1')?.({
        eventType: 'LOCATION_UPDATED',
        roomId: 'room-live-1',
        userId: 'usr-maya',
        eventTimestamp: new Date().toISOString(),
        memberLocation: {
          userId: 'usr-maya',
          fullName: 'Maya Lin',
          username: 'maya.lin',
          avatarColor: '#4F8460',
          avatarInitials: 'ML',
          profileImageUrl: null,
          markerColor: '#4F8460',
          sharingEnabled: true,
          status: 'LIVE',
          online: true,
          latitude: 37.7815,
          longitude: -122.4112,
          accuracy: 6,
          quality: 'HIGH',
          altitude: 12,
          speed: 2.5,
          heading: 110,
          deviceTimestamp: new Date().toISOString(),
          serverReceivedAt: new Date().toISOString(),
          updateSequence: 2,
        },
      });
    });

    await waitFor(() => {
      expect(view.getByText('Live Crew Location Active')).toBeTruthy();
      expect(view.getAllByText(/37\.78150/).length).toBeGreaterThan(0);
      expect(view.getAllByText(/±6 meters/).length).toBeGreaterThan(0);
    });

    // Friend Maya stops sharing -> coordinates wiped immediately
    await act(async () => {
      mockRoomTopicHandlers.get('room-live-1')?.({
        eventType: 'SHARING_STOPPED',
        roomId: 'room-live-1',
        userId: 'usr-maya',
        eventTimestamp: new Date().toISOString(),
        memberLocation: {
          userId: 'usr-maya',
          fullName: 'Maya Lin',
          username: 'maya.lin',
          avatarColor: '#4F8460',
          avatarInitials: 'ML',
          profileImageUrl: null,
          markerColor: '#4F8460',
          sharingEnabled: false,
          status: 'SHARING_DISABLED',
          online: false,
          latitude: null,
          longitude: null,
          accuracy: null,
          quality: 'UNAVAILABLE',
          altitude: null,
          speed: null,
          heading: null,
          deviceTimestamp: null,
          serverReceivedAt: new Date().toISOString(),
          updateSequence: 3,
        },
      });
    });

    await waitFor(() => {
      expect(view.getByText('Location Sharing Off')).toBeTruthy();
    });

    // Self clicks "Sharing Live • Stop" on Map -> stops sharing cleanly
    await fireEvent.press(view.getByText('Sharing Live • Stop'));
    await waitFor(() => {
      expect(locationApiService.stopSharing).toHaveBeenCalledTimes(1);
      expect(view.getByText('Start Sharing')).toBeTruthy();
    });
  }, 15000);
});
