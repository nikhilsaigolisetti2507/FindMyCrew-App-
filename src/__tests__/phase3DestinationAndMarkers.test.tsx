import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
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
import {
  clusterMapMarkers,
  MapMarkerItem,
} from '../components';
import {
  chatApiService,
  decodeGooglePolyline,
  destinationApiService,
  fetchRoadRoutesToDestination,
  fetchRouteToDestination,
  locationWebSocketClient,
  restAuthApiService,
  searchDestinationPlaces,
} from '../services';
import { act } from '@testing-library/react-native';
import { RoomChatScreen } from '../screens/Chat/RoomChatScreen';
import { LiveMapScreen } from '../screens/Map/LiveMapScreen';
import { Room, User } from '../types';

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
      key: 'MapTab-1',
      name: 'MapTab',
      params: { roomId: 'room-p3' },
    }),
  };
});

jest.mock('../services/storage/tokenStorage', () => ({
  tokenStorage: {
    getToken: jest.fn(async () => 'jwt-phase3'),
    getRefreshToken: jest.fn(async () => null),
    saveTokens: jest.fn(async () => undefined),
    clearToken: jest.fn(async () => undefined),
    getRememberSession: jest.fn(async () => true),
  },
}));

const mockUserA: User = {
  id: 'usr-a',
  fullName: 'Alex Mercer',
  username: 'alex.mercer',
  email: 'alex@findmycrew.app',
  avatarColor: '#789579',
  avatarInitials: 'AM',
  createdAt: '2026-12-10T08:00:00Z',
};

const mockUserB: User = {
  id: 'usr-b',
  fullName: 'Maya Lin',
  username: 'maya.lin',
  email: 'maya@findmycrew.app',
  avatarColor: '#4F8460',
  avatarInitials: 'ML',
  createdAt: '2026-12-10T08:00:00Z',
};

const mockRoomP3: Room = {
  id: 'room-p3',
  name: 'Golden Gate Crew',
  description: 'Phase 3 map & destination test room',
  inviteCode: 'GGCR-2026',
  iconName: 'compass',
  accentColor: '#789579',
  createdByUserId: 'usr-a',
  createdByName: 'Alex Mercer',
  currentUserRole: 'ADMIN',
  isActive: true,
  memberCount: 2,
  activeMemberCount: 2,
  createdAt: '2026-12-10T08:00:00Z',
  updatedAt: '2026-12-10T08:00:00Z',
};

jest.mock('../services/api/restAuthClient', () => {
  const actualMock = jest.requireActual('../services/api/mockApiClient');
  return {
    ...jest.requireActual('../services/api/restAuthClient'),
    restAuthApiService: {
      ...actualMock.mockAuthApiService,
      getCurrentUser: jest.fn(async () => mockUserA),
      checkHealth: jest.fn(async () => ({
        reachable: true,
        baseUrl: 'http://localhost:8080/api',
        message: 'FindMyCrew Backend is Running!',
        databaseConnected: true,
      })),
    },
  };
});

jest.mock('../services/api/roomApi', () => ({
  roomApiService: {
    getRooms: jest.fn(async () => [mockRoomP3]),
    getRoomDetails: jest.fn(async () => ({
      room: mockRoomP3,
      members: [
        {
          id: 'mem-a',
          roomId: 'room-p3',
          userId: 'usr-a',
          user: mockUserA,
          role: 'ADMIN',
          membershipStatus: 'ACTIVE',
          joinedAt: '2026-12-10T08:00:00Z',
          presenceStatus: 'ONLINE',
          isSharingLocation: true,
          online: true,
          markerColor: '#789579',
          lastSeenAt: '2026-12-15T10:00:00Z',
        },
        {
          id: 'mem-b',
          roomId: 'room-p3',
          userId: 'usr-b',
          user: mockUserB,
          role: 'MEMBER',
          membershipStatus: 'ACTIVE',
          joinedAt: '2026-12-10T08:00:00Z',
          presenceStatus: 'ONLINE',
          isSharingLocation: true,
          online: true,
          markerColor: '#4F8460',
          lastSeenAt: '2026-12-15T10:00:00Z',
        },
      ],
      invitations: [],
    })),
    getRecentActivity: jest.fn(async () => []),
    getPendingJoinRequests: jest.fn(async () => []),
  },
}));

jest.mock('../services/api/invitationApi', () => ({
  invitationApiService: {
    listIncomingInvitations: jest.fn(async () => []),
    listRoomInvitations: jest.fn(async () => []),
  },
}));

jest.mock('../services/api/notificationApi', () => ({
  notificationApiService: {
    getNotifications: jest.fn(async () => ({ items: [], unreadCount: 0 })),
    getPreferences: jest.fn(async () => ({
      roomActivityEnabled: true,
      locationSharingEnabled: true,
      offlineSyncAlertsEnabled: true,
    })),
    registerDeviceToken: jest.fn(async () => undefined),
    unregisterDeviceToken: jest.fn(async () => undefined),
  },
}));

jest.mock('../services/api/destinationApi', () => ({
  destinationApiService: {
    getRoomDestination: jest.fn(async () => ({
      roomId: 'room-p3',
      sharedByUserId: 'usr-a',
      sharedByName: 'Alex Mercer',
      placeId: 'osm-gg-1',
      name: 'Golden Gate Bridge',
      address: 'Golden Gate Bridge, San Francisco, CA',
      latitude: 37.8199,
      longitude: -122.4783,
      messageId: 'msg-dest-1',
      updatedAt: '2026-12-15T10:05:00Z',
    })),
    shareRoomDestination: jest.fn(),
    clearRoomDestination: jest.fn(async () => undefined),
  },
}));

jest.mock('../services/api/locationApi', () => {
  const actual = jest.requireActual('../services/api/locationApi');
  return {
    ...actual,
    locationApiService: {
      getSharingStatus: jest.fn(async () => ({
        sharingEnabled: true,
        activeRoomCount: 1,
        activeRoomIds: ['room-p3'],
        status: 'LIVE',
        lastUpdated: '2026-12-15T10:05:00Z',
        latestLocation: null,
      })),
      getRoomLocationsSnapshot: jest.fn(async () => ({
        roomId: 'room-p3',
        roomName: 'Golden Gate Crew',
        totalMembers: 2,
        sharingMemberCount: 2,
        liveMemberCount: 2,
        serverTime: '2026-12-15T10:05:00Z',
        activeDestination: {
          roomId: 'room-p3',
          sharedByUserId: 'usr-a',
          sharedByName: 'Alex Mercer',
          placeId: 'osm-gg-1',
          name: 'Golden Gate Bridge',
          address: 'Golden Gate Bridge, San Francisco, CA',
          latitude: 37.8199,
          longitude: -122.4783,
          messageId: 'msg-dest-1',
          updatedAt: '2026-12-15T10:05:00Z',
        },
        members: [
          {
            userId: 'usr-a',
            fullName: 'Alex Mercer',
            username: 'alex.mercer',
            avatarColor: '#789579',
            avatarInitials: 'AM',
            profileImageUrl: null,
            markerColor: '#789579',
            sharingEnabled: true,
            status: 'LIVE',
            online: true,
            latitude: 37.7955,
            longitude: -122.3937,
            accuracy: 6,
            quality: 'HIGH',
            altitude: 10,
            speed: 1.1,
            heading: 45,
            deviceTimestamp: '2026-12-15T10:05:00Z',
            serverReceivedAt: '2026-12-15T10:05:00Z',
            updateSequence: 1,
            buffered: false,
            batteryLevel: 85,
            placeLabel: 'Ferry Building',
          },
          {
            userId: 'usr-b',
            fullName: 'Maya Lin',
            username: 'maya.lin',
            avatarColor: '#4F8460',
            avatarInitials: 'ML',
            profileImageUrl: null,
            markerColor: '#4F8460',
            sharingEnabled: true,
            status: 'LIVE',
            online: true,
            latitude: 37.7879,
            longitude: -122.4074,
            accuracy: 8,
            quality: 'HIGH',
            altitude: 12,
            speed: 0.8,
            heading: 90,
            deviceTimestamp: '2026-12-15T10:05:00Z',
            serverReceivedAt: '2026-12-15T10:05:00Z',
            updateSequence: 1,
            buffered: false,
            batteryLevel: 76,
            placeLabel: 'Union Square',
          },
        ],
      })),
    },
  };
});

jest.mock('../services/api/chatApi', () => ({
  chatApiService: {
    getChatRooms: jest.fn(async () => []),
    getRoomMessages: jest.fn(async () => ({
      roomId: 'room-p3',
      messages: [],
      hasMore: false,
      nextCursorSeq: null,
      unreadCount: 0,
      lastReadSeq: 0,
    })),
    sendMessage: jest.fn(async (_roomId, req) => ({
      id: 'msg-dest-created',
      roomId: 'room-p3',
      senderId: 'usr-a',
      senderName: 'Alex Mercer',
      senderUsername: 'alex.mercer',
      senderAvatarColor: '#789579',
      senderAvatarInitials: 'AM',
      messageType: req.messageType ?? 'TEXT',
      content: req.content,
      messageSeq: 12,
      clientMessageId: req.clientMessageId ?? null,
      deliveryStatus: 'SENT',
      latitude: req.latitude ?? null,
      longitude: req.longitude ?? null,
      placeLabel: req.placeLabel ?? null,
      createdAt: '2026-12-15T10:05:00Z',
    })),
    markRoomAsRead: jest.fn(async () => ({
      roomId: 'room-p3',
      userId: 'usr-a',
      lastReadSeq: 12,
      unreadCount: 0,
      readAt: '2026-12-15T10:05:00Z',
    })),
  },
}));

jest.mock('../services/websocket/locationWebSocketClient', () => ({
  locationWebSocketClient: {
    getState: jest.fn(() => 'CONNECTED'),
    getRetryAttempt: jest.fn(() => 0),
    getMaxRetryAttempts: jest.fn(() => 6),
    isConnected: jest.fn(() => true),
    hasLocationListeners: jest.fn(() => false),
    setNetworkOnline: jest.fn(),
    subscribeConnectionState: jest.fn((cb: (s: string) => void) => {
      cb('CONNECTED');
      return jest.fn();
    }),
    subscribeErrors: jest.fn(() => jest.fn()),
    connect: jest.fn(async () => undefined),
    ensureConnected: jest.fn(async () => undefined),
    retryConnection: jest.fn(async () => undefined),
    disconnect: jest.fn(async () => undefined),
    reconnectKeepingSubscriptions: jest.fn(async () => undefined),
    subscribeRoomLocations: jest.fn(() => jest.fn()),
    subscribeRoomChat: jest.fn(() => jest.fn()),
    publishLocationUpdate: jest.fn(() => true),
    publishStartSharing: jest.fn(() => true),
    publishStopSharing: jest.fn(() => true),
    publishChatMessage: jest.fn(() => false),
    publishChatRead: jest.fn(() => false),
    publishChatDelivered: jest.fn(() => false),
  },
}));

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
};

const Providers: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <SafeAreaProvider initialMetrics={safeAreaMetrics}>
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <CrewProvider>
            <LocationProvider>
              <LiveSyncProvider>
                <ChatProvider>
                  <NavigationContainer>{children}</NavigationContainer>
                </ChatProvider>
              </LiveSyncProvider>
            </LocationProvider>
          </CrewProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  </SafeAreaProvider>
);

describe('Phase 3 – Destination location sharing, live member routes & overlapping marker clustering/spiderfy', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    globalThis.fetch = originalFetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('clusters overlapping colocated markers when zoomed out and spiderfies without altering GPS coordinates when zoomed in', () => {
    const createColocatedMarker = (idx: number): MapMarkerItem => ({
      member: {
        id: `m-${idx}`,
        roomId: 'room-p3',
        userId: `usr-${idx}`,
        user: {
          id: `usr-${idx}`,
          fullName: `Friend ${idx}`,
          username: `friend${idx}`,
          email: `f${idx}@findmycrew.app`,
          avatarColor: '#789579',
          avatarInitials: `F${idx}`,
          createdAt: '2026-12-10T08:00:00Z',
        },
        role: 'MEMBER',
        joinedAt: '2026-12-10T08:00:00Z',
        presenceStatus: 'ONLINE',
        locationStatus: 'LIVE',
        isSharingLocation: true,
        markerColor: '#789579',
        lastSeenAt: '2026-12-15T10:00:00Z',
      },
      location: {
        id: `loc-${idx}`,
        userId: `usr-${idx}`,
        latitude: 37.7749,
        longitude: -122.4194,
        accuracyMeters: 5,
        speedMps: 0,
        placeLabel: 'Same Hub',
        isSample: false,
        updatedAt: '2026-12-15T10:00:00Z',
      },
      isCurrentUser: idx === 0,
    });

    const fourSameSpot = [0, 1, 2, 3].map(createColocatedMarker);

    // Zoomed out (< 15): non-self peers at same coordinates cluster together cleanly
    const zoomedOut = clusterMapMarkers(fourSameSpot, 12, null);
    expect(zoomedOut.some((entry) => entry.kind === 'cluster')).toBe(true);

    // Zoomed in (>= 15): clusters expand AND spiderfy into 4 visually separated markers with leader anchors,
    // while keeping original location.latitude & longitude strictly untouched
    const zoomedIn = clusterMapMarkers(fourSameSpot, 17, null);
    expect(zoomedIn).toHaveLength(4);
    expect(zoomedIn.every((e) => e.kind === 'marker')).toBe(true);

    const renderedCoords = new Set<string>();
    zoomedIn.forEach((entry) => {
      if (entry.kind !== 'marker') return;
      expect(entry.item.isSpiderfied).toBe(true);
      expect(entry.item.spiderAnchorLatitude).toBeCloseTo(37.7749, 4);
      expect(entry.item.spiderAnchorLongitude).toBeCloseTo(-122.4194, 4);
      expect(entry.item.location.latitude).toBe(37.7749);
      expect(entry.item.location.longitude).toBe(-122.4194);
      renderedCoords.add(
        `${entry.item.renderLatitude.toFixed(6)},${entry.item.renderLongitude.toFixed(6)}`
      );
    });
    expect(renderedCoords.size).toBe(4);
  });

  it('searches places via Nominatim fallback, decodes Google polylines, and computes real road-network routes without straight-line fallbacks', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('nominatim.openstreetmap.org')) {
        return {
          ok: true,
          json: async () => [
            {
              place_id: 101,
              osm_id: 901,
              name: 'Golden Gate Bridge',
              display_name: 'Golden Gate Bridge, San Francisco, CA',
              lat: '37.8199',
              lon: '-122.4783',
            },
          ],
        };
      }
      if (url.includes('/directions')) {
        return {
          ok: false,
          status: 503,
          text: async () => JSON.stringify({ code: 'SERVICE_UNAVAILABLE', message: 'Fallback to direct OSRM' }),
        };
      }
      if (url.includes('routed-foot') || url.includes('router.project-osrm.org')) {
        if (url.includes('99,89')) {
          return {
            ok: true,
            json: async () => ({ code: 'NoRoute', message: 'Impossible road route' }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            code: 'Ok',
            routes: [
              {
                distance: 8420,
                duration: 720,
                geometry: {
                  coordinates: [
                    [-122.3937, 37.7955],
                    [-122.4401, 37.806],
                    [-122.4783, 37.8199],
                  ],
                },
              },
              {
                distance: 9150,
                duration: 810,
                geometry: {
                  coordinates: [
                    [-122.3937, 37.7955],
                    [-122.45, 37.802],
                    [-122.4783, 37.8199],
                  ],
                },
              },
            ],
          }),
        };
      }
      throw new Error('Unexpected URL ' + url);
    });

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const places = await searchDestinationPlaces('Golden Gate', {
      latitude: 37.7955,
      longitude: -122.3937,
    });
    expect(places).toHaveLength(1);
    expect(places[0].name).toBe('Golden Gate Bridge');
    expect(places[0].latitude).toBeCloseTo(37.8199, 4);

    const decoded = decodeGooglePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(decoded.length).toBeGreaterThanOrEqual(3);

    const roadRes = await fetchRoadRoutesToDestination(
      { latitude: 37.7955, longitude: -122.3937 },
      { latitude: 37.8199, longitude: -122.4783 },
      'walking'
    );
    expect(roadRes.source).toBe('osrm');
    expect(roadRes.routes).toHaveLength(2);
    expect(roadRes.routes[0].coordinates).toHaveLength(3);
    expect(roadRes.routes[0].distanceMeters).toBe(8420);
    expect(roadRes.routes[0].color).not.toBe(roadRes.routes[1].color);

    const primaryRoute = await fetchRouteToDestination(
      { latitude: 37.7955, longitude: -122.3937 },
      { latitude: 37.8199, longitude: -122.4783 }
    );
    expect(primaryRoute.source).toBe('osrm');

    await expect(
      fetchRoadRoutesToDestination(
        { latitude: 37.7955, longitude: -122.3937 },
        { latitude: 89.0, longitude: 99.0 },
        'driving'
      )
    ).rejects.toThrow(/unreachable/i);
  });

  it('searches & previews destination in RoomChatScreen, confirms send, and renders road routes + travel modes on LiveMapScreen', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/directions')) {
        const body = JSON.stringify({
          mode: url.includes('mode=walking') ? 'walking' : 'driving',
          source: 'google',
          routes: [
            {
              routeId: 'google-0',
              routeIndex: 0,
              summary: 'US-101 N',
              source: 'google',
              mode: 'driving',
              distanceMeters: 8200,
              durationSeconds: 780,
              color: '#2979FF',
              selected: true,
              coordinates: [
                { latitude: 37.7955, longitude: -122.3937 },
                { latitude: 37.806, longitude: -122.4401 },
                { latitude: 37.8199, longitude: -122.4783 },
              ],
            },
            {
              routeId: 'google-1',
              routeIndex: 1,
              summary: 'Marina Blvd',
              source: 'google',
              mode: 'driving',
              distanceMeters: 9100,
              durationSeconds: 900,
              color: '#FF6D00',
              selected: false,
              coordinates: [
                { latitude: 37.7955, longitude: -122.3937 },
                { latitude: 37.802, longitude: -122.45 },
                { latitude: 37.8199, longitude: -122.4783 },
              ],
            },
          ],
        });
        return {
          ok: true,
          status: 200,
          text: async () => body,
        };
      }
      return {
        ok: true,
        json: async () => [
          {
            place_id: 202,
            osm_id: 902,
            name: 'Palace of Fine Arts',
            display_name: 'Palace of Fine Arts, Marina Blvd, San Francisco, CA',
            lat: '37.8029',
            lon: '-122.4484',
          },
        ],
      };
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const chatView = await render(
      <Providers>
        <RoomChatScreen
          navigation={{
            navigate: mockNavigate,
            goBack: jest.fn(),
            canGoBack: () => true,
            addListener: jest.fn(() => jest.fn()),
          } as any}
          route={{
            key: 'RoomChat-p3',
            name: 'RoomChat',
            params: { roomId: 'room-p3' },
          }}
        />
      </Providers>
    );

    await waitFor(() => {
      expect(chatView.getByTestId('chat-share-pin-btn')).toBeTruthy();
    });

    await fireEvent.press(chatView.getByTestId('chat-share-pin-btn'));
    await waitFor(() => {
      expect(chatView.getByTestId('destination-search-input')).toBeTruthy();
    });

    await fireEvent.changeText(
      chatView.getByTestId('destination-search-input'),
      'Palace of Fine Arts'
    );

    await waitFor(() => {
      expect(chatView.getByTestId('destination-suggestion-0')).toBeTruthy();
    });
    await fireEvent.press(chatView.getByTestId('destination-suggestion-0'));

    await waitFor(() => {
      expect(chatView.getByTestId('destination-preview-map')).toBeTruthy();
      expect(chatView.getByTestId('destination-confirm-send-btn')).toBeTruthy();
    });

    await fireEvent.press(chatView.getByTestId('destination-confirm-send-btn'));

    await waitFor(() => {
      expect(chatApiService.sendMessage).toHaveBeenCalledWith(
        'room-p3',
        expect.objectContaining({
          messageType: 'DESTINATION',
          placeLabel: 'Palace of Fine Arts',
          latitude: 37.8029,
          longitude: -122.4484,
        })
      );
      expect(chatView.getByTestId('chat-dest-open-msg-dest-created')).toBeTruthy();
    });

    await fireEvent.press(chatView.getByTestId('chat-dest-open-msg-dest-created'));
    expect(mockNavigate).toHaveBeenCalledWith('MainTabs', {
      screen: 'MapTab',
      params: expect.objectContaining({
        roomId: 'room-p3',
        targetMessageId: 'msg-dest-created',
        targetMessageType: 'DESTINATION',
        targetLatitude: 37.8029,
        targetLongitude: -122.4484,
        targetLabel: 'Palace of Fine Arts',
      }),
    });

    // Grant User A's real device GPS before rendering LiveMapScreen
    const ExpoLocation = require('expo-location');
    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ExpoLocation.hasServicesEnabledAsync as jest.Mock).mockResolvedValue(true);
    (ExpoLocation.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: {
        latitude: 37.7955,
        longitude: -122.3937,
        accuracy: 6,
        altitude: 10,
        speed: 1.0,
        heading: 45,
      },
      timestamp: Date.now(),
    });

    // Verify LiveMapScreen displays active destination banner & User A's own routes cleanly
    const mapView = await render(
      <Providers>
        <LiveMapScreen />
      </Providers>
    );

    await waitFor(() => {
      expect(mapView.getByTestId('map-destination-banner')).toBeTruthy();
      expect(mapView.getAllByText('Golden Gate Bridge').length).toBeGreaterThanOrEqual(1);
      expect(mapView.getByTestId('map-travel-mode-driving')).toBeTruthy();
      expect(mapView.getByTestId('map-travel-mode-walking')).toBeTruthy();
      expect(mapView.getByTestId('map-alt-route-0')).toBeTruthy();
      expect(mapView.getByTestId('map-alt-route-1')).toBeTruthy();
    });

    await fireEvent.press(mapView.getByTestId('map-alt-route-1'));
    await fireEvent.press(mapView.getByTestId('map-travel-mode-walking'));
  });

  it('delivers DESTINATION_UPDATED over WebSocket to Account B, computes road route from Account B own GPS, and supports Set Target on LiveMapScreen', async () => {
    const ExpoLocation = require('expo-location');
    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ExpoLocation.hasServicesEnabledAsync as jest.Mock).mockResolvedValue(true);
    (ExpoLocation.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: {
        latitude: 37.7879,
        longitude: -122.4074,
        accuracy: 8,
        altitude: 12,
        speed: 0.8,
        heading: 90,
      },
      timestamp: Date.now(),
    });

    // Capture WebSocket handler registered by LiveSyncProvider for room-p3
    let capturedLocHandler: ((evt: any) => void) | null = null;
    (locationWebSocketClient.subscribeRoomLocations as jest.Mock).mockImplementation(
      (_roomId: string, handler: (evt: any) => void) => {
        capturedLocHandler = handler;
        return jest.fn();
      }
    );

    // Account B opens LiveMapScreen initially with NO destination set
    (restAuthApiService.getCurrentUser as jest.Mock).mockResolvedValueOnce(mockUserB);
    (destinationApiService.getRoomDestination as jest.Mock).mockResolvedValue(null);

    const { locationApiService } = require('../services/api/locationApi');
    (locationApiService.getRoomLocationsSnapshot as jest.Mock).mockResolvedValueOnce({
      roomId: 'room-p3',
      roomName: 'Golden Gate Crew',
      totalMembers: 2,
      sharingMemberCount: 2,
      liveMemberCount: 2,
      serverTime: '2026-12-15T10:05:00Z',
      activeDestination: null,
      members: [
        {
          userId: 'usr-a',
          fullName: 'Alex Mercer',
          username: 'alex.mercer',
          avatarColor: '#789579',
          avatarInitials: 'AM',
          profileImageUrl: null,
          markerColor: '#789579',
          sharingEnabled: true,
          status: 'LIVE',
          online: true,
          latitude: 37.7955,
          longitude: -122.3937,
          accuracy: 6,
          quality: 'HIGH',
          altitude: 10,
          speed: 1.1,
          heading: 45,
          deviceTimestamp: '2026-12-15T10:05:00Z',
          serverReceivedAt: '2026-12-15T10:05:00Z',
          updateSequence: 1,
          buffered: false,
          batteryLevel: 85,
          placeLabel: 'Ferry Building',
        },
        {
          userId: 'usr-b',
          fullName: 'Maya Lin',
          username: 'maya.lin',
          avatarColor: '#4F8460',
          avatarInitials: 'ML',
          profileImageUrl: null,
          markerColor: '#4F8460',
          sharingEnabled: true,
          status: 'LIVE',
          online: true,
          latitude: 37.7879,
          longitude: -122.4074,
          accuracy: 8,
          quality: 'HIGH',
          altitude: 12,
          speed: 0.8,
          heading: 90,
          deviceTimestamp: '2026-12-15T10:05:00Z',
          serverReceivedAt: '2026-12-15T10:05:00Z',
          updateSequence: 1,
          buffered: false,
          batteryLevel: 76,
          placeLabel: 'Union Square',
        },
      ],
    });

    const routeRequests: string[] = [];
    globalThis.fetch = jest.fn(async (url: string) => {
      if (String(url).includes('/directions')) {
        routeRequests.push(String(url));
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              mode: 'driving',
              source: 'osrm',
              routes: [
                {
                  routeId: 'osrm-0',
                  routeIndex: 0,
                  summary: 'Market St Corridor',
                  source: 'osrm',
                  mode: 'driving',
                  distanceMeters: 2450,
                  durationSeconds: 360,
                  color: '#2979FF',
                  selected: true,
                  coordinates: [
                    { latitude: 37.7879, longitude: -122.4074 },
                    { latitude: 37.784, longitude: -122.412 },
                    { latitude: 37.7793, longitude: -122.4193 },
                  ],
                },
              ],
            }),
        };
      }
      if (String(url).includes('nominatim')) {
        return {
          ok: true,
          json: async () => [
            {
              place_id: 303,
              osm_id: 903,
              name: 'Coit Tower',
              display_name: 'Coit Tower, Telegraph Hill, San Francisco, CA',
              lat: '37.8024',
              lon: '-122.4058',
            },
          ],
        };
      }
      return { ok: true, status: 200, text: async () => '{}' };
    }) as unknown as typeof fetch;

    const mapView = await render(
      <Providers>
        <LiveMapScreen />
      </Providers>
    );

    await waitFor(() => {
      expect(mapView.getByTestId('map-set-destination-btn')).toBeTruthy();
      expect(capturedLocHandler).not.toBeNull();
    });

    // Simulate Account A pushing a DESTINATION_UPDATED WebSocket event WITHOUT placeId
    await act(async () => {
      capturedLocHandler!({
        eventType: 'DESTINATION_UPDATED',
        roomId: 'room-p3',
        userId: 'usr-a',
        destination: {
          roomId: 'room-p3',
          sharedByUserId: 'usr-a',
          sharedByName: 'Alex Mercer',
          placeId: null,
          name: 'San Francisco City Hall',
          address: '1 Dr Carlton B Goodlett Pl, San Francisco, CA',
          latitude: 37.7793,
          longitude: -122.4193,
          messageId: 'msg-ws-dest-1',
          updatedAt: '2026-12-15T10:12:00Z',
        },
        eventTimestamp: '2026-12-15T10:12:00Z',
      });
    });

    await waitFor(() => {
      expect(mapView.getByTestId('map-destination-banner')).toBeTruthy();
      expect(mapView.getAllByText('San Francisco City Hall').length).toBeGreaterThanOrEqual(1);
      expect(mapView.getByTestId('map-alt-route-0')).toBeTruthy();
      expect(mapView.getByTestId('map-destination-fit-btn')).toBeTruthy();
      expect(routeRequests.some((q) => q.includes('37.7879'))).toBe(true);
      expect(routeRequests.some((q) => q.includes('37.7955'))).toBe(false);
    });

    // Account B can also change the target directly via Set Target button on LiveMapScreen
    (destinationApiService.shareRoomDestination as jest.Mock).mockResolvedValueOnce({
      destination: {
        roomId: 'room-p3',
        sharedByUserId: 'usr-b',
        sharedByName: 'Maya Lin',
        placeId: 'osm-903',
        name: 'Coit Tower',
        address: 'Coit Tower, Telegraph Hill, San Francisco, CA',
        latitude: 37.8024,
        longitude: -122.4058,
        messageId: 'msg-map-dest-2',
        updatedAt: '2026-12-15T10:14:00Z',
      },
      message: null,
    });

    await fireEvent.press(mapView.getByTestId('map-set-destination-btn'));
    await waitFor(() => {
      expect(mapView.getByTestId('destination-search-input')).toBeTruthy();
    });
    await fireEvent.changeText(
      mapView.getByTestId('destination-search-input'),
      'Coit Tower'
    );
    await waitFor(() => {
      expect(mapView.getByTestId('destination-suggestion-0')).toBeTruthy();
    });
    await fireEvent.press(mapView.getByTestId('destination-suggestion-0'));
    await waitFor(() => {
      expect(mapView.getByTestId('destination-confirm-send-btn')).toBeTruthy();
    });
    await fireEvent.press(mapView.getByTestId('destination-confirm-send-btn'));

    await waitFor(() => {
      expect(destinationApiService.shareRoomDestination).toHaveBeenCalledWith(
        'room-p3',
        expect.objectContaining({
          name: 'Coit Tower',
          latitude: 37.8024,
          longitude: -122.4058,
        })
      );
      expect(mapView.getAllByText('Coit Tower').length).toBeGreaterThanOrEqual(1);
    });
  });
});
