import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as ExpoLocation from 'expo-location';
import {
  AuthProvider,
  CrewProvider,
  LiveSyncProvider,
  LocationProvider,
  ToastProvider,
} from '../context';
import { LiveMapScreen } from '../screens/Map/LiveMapScreen';
import { MemberMarkerPin } from '../components/map/MemberMarkerPin';
import { clusterMapMarkers } from '../components/map/markerClustering';
import { MapMarkerItem } from '../components/map/InteractiveMap.types';
import { locationApiService } from '../services/api/locationApi';
import { roomApiService } from '../services/api/roomApi';
import { tokenStorage } from '../services/storage/tokenStorage';
import { LocationBroadcastEventDto, RoomLocationSnapshotDto } from '../types';

const mockNavigate = jest.fn();

const COLLEGE_ROOM = {
  id: 'room-college-1',
  name: 'College Friends',
  description: 'Shared campus & weekend crew',
  inviteCode: 'COLL-2026',
  iconName: 'compass' as const,
  accentColor: '#789579',
  createdByUserId: 'usr-alex',
  createdByName: 'Alex Mercer',
  currentUserRole: 'ADMIN' as const,
  isActive: true,
  memberCount: 4,
  activeMemberCount: 4,
  createdAt: '2026-12-10T09:00:00Z',
  updatedAt: '2026-12-10T09:00:00Z',
};

const HIKE_ROOM = {
  id: 'room-hike-2',
  name: 'Weekend Hike',
  description: 'Trailhead group',
  inviteCode: 'HIKE-8844',
  iconName: 'walk' as const,
  accentColor: '#4F8460',
  createdByUserId: 'usr-zoe',
  createdByName: 'Zoe Park',
  currentUserRole: 'MEMBER' as const,
  isActive: true,
  memberCount: 2,
  activeMemberCount: 2,
  createdAt: '2026-12-10T10:00:00Z',
  updatedAt: '2026-12-10T10:00:00Z',
};

const MEMBER_ALERTS = {
  alex: {
    id: 'rm-alex',
    roomId: COLLEGE_ROOM.id,
    userId: 'usr-alex',
    user: {
      id: 'usr-alex',
      fullName: 'Alex Mercer',
      username: 'alex.mercer',
      email: 'alex@findmycrew.app',
      avatarColor: '#789579',
      avatarInitials: 'AM',
      createdAt: '2026-12-10T08:00:00Z',
    },
    role: 'ADMIN' as const,
    membershipStatus: 'ACTIVE' as const,
    joinedAt: '2026-12-10T09:00:00Z',
    presenceStatus: 'ONLINE' as const,
    locationStatus: 'LIVE' as const,
    isSharingLocation: true,
    markerColor: '#789579',
    lastSeenAt: '2026-12-12T10:00:00Z',
  },
  maya: {
    id: 'rm-maya',
    roomId: COLLEGE_ROOM.id,
    userId: 'usr-maya',
    user: {
      id: 'usr-maya',
      fullName: 'Maya Lin',
      username: 'maya.lin',
      email: 'maya@findmycrew.app',
      avatarColor: '#4F8460',
      avatarInitials: 'ML',
      profileImageUrl: 'https://example.com/maya.jpg',
      createdAt: '2026-12-10T08:10:00Z',
    },
    role: 'MEMBER' as const,
    membershipStatus: 'ACTIVE' as const,
    joinedAt: '2026-12-10T09:05:00Z',
    presenceStatus: 'ONLINE' as const,
    locationStatus: 'LIVE' as const,
    isSharingLocation: true,
    markerColor: '#4F8460',
    lastSeenAt: '2026-12-12T10:00:00Z',
  },
  liam: {
    id: 'rm-liam',
    roomId: COLLEGE_ROOM.id,
    userId: 'usr-liam',
    user: {
      id: 'usr-liam',
      fullName: 'Liam Patel',
      username: 'liam.patel',
      email: 'liam@findmycrew.app',
      avatarColor: '#5F7772',
      avatarInitials: 'LP',
      createdAt: '2026-12-10T08:20:00Z',
    },
    role: 'MEMBER' as const,
    membershipStatus: 'ACTIVE' as const,
    joinedAt: '2026-12-10T09:10:00Z',
    presenceStatus: 'ONLINE' as const,
    locationStatus: 'LIVE' as const,
    isSharingLocation: true,
    markerColor: '#5F7772',
    lastSeenAt: '2026-12-12T10:00:00Z',
  },
  sofia: {
    id: 'rm-sofia',
    roomId: COLLEGE_ROOM.id,
    userId: 'usr-sofia',
    user: {
      id: 'usr-sofia',
      fullName: 'Sofia Cruz',
      username: 'sofia.cruz',
      email: 'sofia@findmycrew.app',
      avatarColor: '#B57B4C',
      avatarInitials: 'SC',
      createdAt: '2026-12-10T08:30:00Z',
    },
    role: 'MEMBER' as const,
    membershipStatus: 'ACTIVE' as const,
    joinedAt: '2026-12-10T09:15:00Z',
    presenceStatus: 'ONLINE' as const,
    locationStatus: 'LIVE' as const,
    isSharingLocation: true,
    markerColor: '#B57B4C',
    lastSeenAt: '2026-12-12T10:00:00Z',
  },
  zoe: {
    id: 'rm-zoe',
    roomId: HIKE_ROOM.id,
    userId: 'usr-zoe',
    user: {
      id: 'usr-zoe',
      fullName: 'Zoe Park',
      username: 'zoe.park',
      email: 'zoe@findmycrew.app',
      avatarColor: '#6B705C',
      avatarInitials: 'ZP',
      createdAt: '2026-12-10T08:40:00Z',
    },
    role: 'ADMIN' as const,
    membershipStatus: 'ACTIVE' as const,
    joinedAt: '2026-12-10T10:00:00Z',
    presenceStatus: 'ONLINE' as const,
    locationStatus: 'LIVE' as const,
    isSharingLocation: true,
    markerColor: '#6B705C',
    lastSeenAt: '2026-12-12T10:00:00Z',
  },
};

jest.mock('../services/api/restAuthClient', () => {
  const { mockAuthApiService } = jest.requireActual(
    '../services/api/mockApiClient'
  );
  return {
    restAuthApiService: {
      ...mockAuthApiService,
      getCurrentUser: jest.fn(async () => ({
        id: 'usr-alex',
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

jest.mock('../services/api/roomApi', () => ({
  roomApiService: {
    getRooms: jest.fn(),
    getRoomDetails: jest.fn(),
  },
}));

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
    useRoute: () => ({ params: { roomId: 'room-college-1' } }),
  };
});

const mockRoomHandlers = new Map<string, (evt: LocationBroadcastEventDto) => void>();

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
          mockRoomHandlers.set(roomId, handler);
          return () => mockRoomHandlers.delete(roomId);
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
      startSharing: jest.fn(),
      stopSharing: jest.fn(),
      getSharingStatus: jest.fn(),
      updateLocation: jest.fn(),
      getRoomLocationsSnapshot: jest.fn(),
    },
  };
});

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

const renderLiveMap = () =>
  render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <ToastProvider>
        <AuthProvider>
          <CrewProvider>
            <LocationProvider>
              <LiveSyncProvider>
                <LiveMapScreen />
              </LiveSyncProvider>
            </LocationProvider>
          </CrewProvider>
        </AuthProvider>
      </ToastProvider>
    </SafeAreaProvider>
  );

describe('Phase 6 Shared Real-Time Room Map & Multi-Member Display', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockRoomHandlers.clear();
    await tokenStorage.saveToken('phase6-jwt', true);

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

    (roomApiService.getRooms as jest.Mock).mockResolvedValue([COLLEGE_ROOM, HIKE_ROOM]);
    (roomApiService.getRoomDetails as jest.Mock).mockImplementation(async (roomId: string) => {
      if (roomId === HIKE_ROOM.id) {
        return {
          room: HIKE_ROOM,
          members: [MEMBER_ALERTS.alex, MEMBER_ALERTS.zoe],
          invitations: [],
        };
      }
      return {
        room: COLLEGE_ROOM,
        members: [
          MEMBER_ALERTS.alex,
          MEMBER_ALERTS.maya,
          MEMBER_ALERTS.liam,
          MEMBER_ALERTS.sofia,
        ],
        invitations: [],
      };
    });

    const nowIso = new Date().toISOString();
    (locationApiService.getSharingStatus as jest.Mock).mockResolvedValue({
      sharingEnabled: true,
      activeRoomCount: 2,
      activeRoomIds: [COLLEGE_ROOM.id, HIKE_ROOM.id],
      status: 'LIVE',
      lastUpdated: nowIso,
      latestLocation: null,
    });

    (locationApiService.getRoomLocationsSnapshot as jest.Mock).mockImplementation(
      async (roomId: string): Promise<RoomLocationSnapshotDto> => {
        if (roomId === HIKE_ROOM.id) {
          return {
            roomId: HIKE_ROOM.id,
            roomName: HIKE_ROOM.name,
            totalMembers: 2,
            sharingMemberCount: 2,
            liveMemberCount: 2,
            serverTime: nowIso,
            members: [
              {
                userId: 'usr-alex',
                fullName: 'Alex Mercer',
                username: 'alex.mercer',
                avatarColor: '#789579',
                avatarInitials: 'AM',
                profileImageUrl: null,
                markerColor: '#789579',
                sharingEnabled: true,
                status: 'LIVE',
                online: true,
                latitude: 37.7749,
                longitude: -122.4194,
                accuracy: 7,
                quality: 'HIGH',
                altitude: 15,
                speed: 1.5,
                heading: 90,
                deviceTimestamp: nowIso,
                serverReceivedAt: nowIso,
                updateSequence: 1,
              },
              {
                userId: 'usr-zoe',
                fullName: 'Zoe Park',
                username: 'zoe.park',
                avatarColor: '#6B705C',
                avatarInitials: 'ZP',
                profileImageUrl: null,
                markerColor: '#6B705C',
                sharingEnabled: true,
                status: 'LIVE',
                online: true,
                latitude: 37.8012,
                longitude: -122.4488,
                accuracy: 9,
                quality: 'HIGH',
                altitude: 32,
                speed: 0.4,
                heading: 45,
                deviceTimestamp: nowIso,
                serverReceivedAt: nowIso,
                updateSequence: 1,
              },
            ],
          };
        }

        return {
          roomId: COLLEGE_ROOM.id,
          roomName: COLLEGE_ROOM.name,
          totalMembers: 4,
          sharingMemberCount: 4,
          liveMemberCount: 4,
          serverTime: nowIso,
          members: [
            {
              userId: 'usr-alex',
              fullName: 'Alex Mercer',
              username: 'alex.mercer',
              avatarColor: '#789579',
              avatarInitials: 'AM',
              profileImageUrl: null,
              markerColor: '#789579',
              sharingEnabled: true,
              status: 'LIVE',
              online: true,
              latitude: 37.7749,
              longitude: -122.4194,
              accuracy: 7,
              quality: 'HIGH',
              altitude: 15,
              speed: 1.5,
              heading: 90,
              deviceTimestamp: nowIso,
              serverReceivedAt: nowIso,
              updateSequence: 1,
            },
            {
              userId: 'usr-maya',
              fullName: 'Maya Lin',
              username: 'maya.lin',
              avatarColor: '#4F8460',
              avatarInitials: 'ML',
              profileImageUrl: 'https://example.com/maya.jpg',
              markerColor: '#4F8460',
              sharingEnabled: true,
              status: 'LIVE',
              online: true,
              latitude: 37.7815,
              longitude: -122.4112,
              accuracy: 6,
              quality: 'HIGH',
              altitude: 12,
              speed: 2.1,
              heading: 120,
              deviceTimestamp: nowIso,
              serverReceivedAt: nowIso,
              updateSequence: 1,
            },
            {
              userId: 'usr-liam',
              fullName: 'Liam Patel',
              username: 'liam.patel',
              avatarColor: '#5F7772',
              avatarInitials: 'LP',
              profileImageUrl: null,
              markerColor: '#5F7772',
              sharingEnabled: true,
              status: 'LIVE',
              online: true,
              latitude: 37.7682,
              longitude: -122.4295,
              accuracy: 11,
              quality: 'HIGH',
              altitude: 19,
              speed: 0.0,
              heading: 0,
              deviceTimestamp: nowIso,
              serverReceivedAt: nowIso,
              updateSequence: 1,
            },
            {
              userId: 'usr-sofia',
              fullName: 'Sofia Cruz',
              username: 'sofia.cruz',
              avatarColor: '#B57B4C',
              avatarInitials: 'SC',
              profileImageUrl: null,
              markerColor: '#B57B4C',
              sharingEnabled: true,
              status: 'LIVE',
              online: true,
              latitude: 37.7791,
              longitude: -122.4241,
              accuracy: 14,
              quality: 'HIGH',
              altitude: 22,
              speed: 0.8,
              heading: 180,
              deviceTimestamp: nowIso,
              serverReceivedAt: nowIso,
              updateSequence: 1,
            },
          ],
        };
      }
    );
  });

  it('displays ALL 4 room members simultaneously on Google Satellite Map, toggles Normal View, updates single mover, and preserves crew on member tap', async () => {
    const view = await renderLiveMap();

    await waitFor(() => {
      const mapEl = view.getByTestId('mock-map-view');
      expect(mapEl.props.provider).toBe('google');
      expect(mapEl.props.mapType).toBe('satellite');
      expect(mapEl.props.minZoomLevel).toBe(2);
      expect(mapEl.props.maxZoomLevel).toBe(20);
      // Bottom panel starts in State A (Collapsed compact bar showing room & crew count, NOT bulky list)
      expect(view.getByLabelText('Expand crew member panel')).toBeTruthy();
      expect(view.getByText('Crew (4)')).toBeTruthy();
      expect(view.queryByText('Sofia Cruz')).toBeNull();
      // ALL 4 members render simultaneously anchored to exact geographical coordinates on the shared map
      expect(view.getByText('You (GPS)')).toBeTruthy();
      expect(view.getByLabelText('Map marker for Maya Lin').props.coordinate).toEqual({
        latitude: 37.7815,
        longitude: -122.4112,
      });
      expect(view.getByLabelText('Map marker for Liam Patel').props.coordinate).toEqual({
        latitude: 37.7682,
        longitude: -122.4295,
      });
      expect(view.getByLabelText('Map marker for Sofia Cruz').props.coordinate).toEqual({
        latitude: 37.7791,
        longitude: -122.4241,
      });
    });

    // Profile photo image renders inside Maya's marker pin
    const mayaPhoto = view.getByLabelText('Maya Lin profile photo');
    expect(mayaPhoto.props.source?.uri).toBe('https://example.com/maya.jpg');

    // Toggle Google Maps Normal View and back to Satellite
    await fireEvent.press(view.getByLabelText('Switch to Normal map view'));
    expect(view.getByTestId('mock-map-view').props.mapType).toBe('standard');
    await fireEvent.press(view.getByLabelText('Switch to Satellite map view'));
    expect(view.getByTestId('mock-map-view').props.mapType).toBe('satellite');

    // Only Maya moves via WebSocket -> Maya updates while You, Liam, Sofia stay rendered
    const moveIso = new Date(Date.now() + 4000).toISOString();
    await act(async () => {
      mockRoomHandlers.get(COLLEGE_ROOM.id)?.({
        eventType: 'LOCATION_UPDATED',
        roomId: COLLEGE_ROOM.id,
        userId: 'usr-maya',
        eventTimestamp: moveIso,
        memberLocation: {
          userId: 'usr-maya',
          fullName: 'Maya Lin',
          username: 'maya.lin',
          avatarColor: '#4F8460',
          avatarInitials: 'ML',
          profileImageUrl: 'https://example.com/maya.jpg',
          markerColor: '#4F8460',
          sharingEnabled: true,
          status: 'LIVE',
          online: true,
          latitude: 37.7899,
          longitude: -122.4021,
          accuracy: 5,
          quality: 'HIGH',
          altitude: 14,
          speed: 3.1,
          heading: 100,
          deviceTimestamp: moveIso,
          serverReceivedAt: moveIso,
          updateSequence: 2,
        },
      });
    });

    // Reject stale out-of-order Maya event
    const oldIso = new Date(Date.now() - 30000).toISOString();
    await act(async () => {
      mockRoomHandlers.get(COLLEGE_ROOM.id)?.({
        eventType: 'LOCATION_UPDATED',
        roomId: COLLEGE_ROOM.id,
        userId: 'usr-maya',
        eventTimestamp: oldIso,
        memberLocation: {
          userId: 'usr-maya',
          fullName: 'Maya Lin',
          username: 'maya.lin',
          avatarColor: '#4F8460',
          avatarInitials: 'ML',
          profileImageUrl: 'https://example.com/maya.jpg',
          markerColor: '#4F8460',
          sharingEnabled: true,
          status: 'LIVE',
          online: true,
          latitude: 37.75,
          longitude: -122.49,
          accuracy: 25,
          quality: 'HIGH',
          altitude: 14,
          speed: 0,
          heading: 0,
          deviceTimestamp: oldIso,
          serverReceivedAt: oldIso,
          updateSequence: 1,
        },
      });
    });

    // Verify Maya's geographical marker moved while Liam & Sofia stayed at their exact coordinates
    await waitFor(() => {
      expect(view.getByLabelText('Map marker for Maya Lin').props.coordinate).toEqual({
        latitude: 37.7899,
        longitude: -122.4021,
      });
      expect(view.getByLabelText('Map marker for Liam Patel').props.coordinate).toEqual({
        latitude: 37.7682,
        longitude: -122.4295,
      });
      expect(view.getByLabelText('Map marker for Sofia Cruz').props.coordinate).toEqual({
        latitude: 37.7791,
        longitude: -122.4241,
      });
    });

    // Tap Maya's marker on map -> focuses Maya telemetry card, keeps ALL other room markers visible!
    await fireEvent.press(view.getByLabelText('Map marker for Maya Lin'));

    await waitFor(() => {
      expect(view.getAllByText(/37\.78990/).length).toBeGreaterThan(0);
      expect(view.getByText('All Crew')).toBeTruthy();
      expect(view.getByText('You (GPS)')).toBeTruthy();
      expect(view.getByLabelText('Map marker for Liam Patel')).toBeTruthy();
      expect(view.getByLabelText('Map marker for Sofia Cruz')).toBeTruthy();
    });

    // Pressing "All Crew" dismisses focused card and keeps full room map
    await fireEvent.press(view.getByLabelText('Show all crew members on map'));
    await waitFor(() => {
      expect(view.queryByText('All Crew')).toBeNull();
      expect(view.getByLabelText('Map marker for Maya Lin')).toBeTruthy();
      expect(view.getByLabelText('Map marker for Liam Patel')).toBeTruthy();
      expect(view.getByLabelText('Map marker for Sofia Cruz')).toBeTruthy();
    });

    // State B: Expand collapsible crew member panel cleanly via handle tap -> reveals complete member list
    await fireEvent.press(view.getByLabelText('Expand crew member panel'));
    await waitFor(() => {
      expect(view.getByLabelText('Collapse crew member panel')).toBeTruthy();
      expect(view.getByText('Maya Lin')).toBeTruthy();
      expect(view.getByText('Liam Patel')).toBeTruthy();
      expect(view.getByText('Sofia Cruz')).toBeTruthy();
    });

    // Maya stops sharing -> Maya's map marker disappears immediately while Liam & Sofia remain
    const stopIso = new Date(Date.now() + 8000).toISOString();
    await act(async () => {
      mockRoomHandlers.get(COLLEGE_ROOM.id)?.({
        eventType: 'SHARING_STOPPED',
        roomId: COLLEGE_ROOM.id,
        userId: 'usr-maya',
        eventTimestamp: stopIso,
        memberLocation: {
          userId: 'usr-maya',
          fullName: 'Maya Lin',
          username: 'maya.lin',
          avatarColor: '#4F8460',
          avatarInitials: 'ML',
          profileImageUrl: 'https://example.com/maya.jpg',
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
          serverReceivedAt: stopIso,
          updateSequence: 3,
        },
      });
    });

    await waitFor(() => {
      expect(view.getByText('Sharing Off')).toBeTruthy();
      // Maya's map marker disappeared cleanly while expanded list row shows Sharing Off and Liam/Sofia markers remain
      expect(view.queryByLabelText('Map marker for Maya Lin')).toBeNull();
      expect(view.getByLabelText('Map marker for Liam Patel')).toBeTruthy();
      expect(view.getByLabelText('Map marker for Sofia Cruz')).toBeTruthy();
    });

    // New member Noah joins room -> appears in expanded list right away without reload
    await act(async () => {
      mockRoomHandlers.get(COLLEGE_ROOM.id)?.({
        eventType: 'MEMBER_JOINED_ROOM',
        roomId: COLLEGE_ROOM.id,
        userId: 'usr-noah',
        eventTimestamp: new Date().toISOString(),
        memberLocation: {
          userId: 'usr-noah',
          fullName: 'Noah Kim',
          username: 'noah.kim',
          avatarColor: '#3E6B5C',
          avatarInitials: 'NK',
          profileImageUrl: null,
          markerColor: '#3E6B5C',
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
          updateSequence: 0,
        },
      });
    });

    await waitFor(() => {
      expect(view.getByText('Noah Kim')).toBeTruthy();
    });

    // State C: Collapse panel again -> hides full list and restores maximum map visibility while markers remain
    await fireEvent.press(view.getByLabelText('Collapse crew member panel'));
    await waitFor(() => {
      expect(view.getByLabelText('Expand crew member panel')).toBeTruthy();
      expect(view.queryByText('Noah Kim')).toBeNull();
      expect(view.getByLabelText('Map marker for Liam Patel')).toBeTruthy();
      expect(view.getByLabelText('Map marker for Sofia Cruz')).toBeTruthy();
    });

    // Switch to Weekend Hike room via Room Switcher pill -> isolates strictly to Weekend Hike members (Zoe visible, Liam/Sofia gone)
    await fireEvent.press(view.getByTestId('map-room-switcher-pill'));
    await fireEvent.press(view.getByText('Weekend Hike'));
    await waitFor(() => {
      expect(view.getByLabelText('Map marker for Zoe Park')).toBeTruthy();
      expect(view.queryByLabelText('Map marker for Liam Patel')).toBeNull();
      expect(view.queryByLabelText('Map marker for Sofia Cruz')).toBeNull();
    });
  });

  it('clusters large dense rooms cleanly while keeping small rooms and selected members distinct', () => {
    const createMarker = (idx: number, latOffset: number, lngOffset: number): MapMarkerItem => ({
      member: {
        id: `rm-${idx}`,
        roomId: 'room-big',
        userId: `usr-${idx}`,
        user: {
          id: `usr-${idx}`,
          fullName: `Member ${idx}`,
          username: `member_${idx}`,
          email: `m${idx}@findmycrew.app`,
          avatarColor: '#789579',
          avatarInitials: `M${idx}`,
          createdAt: '2026-12-10T09:00:00Z',
        },
        role: 'MEMBER',
        joinedAt: '2026-12-10T09:00:00Z',
        presenceStatus: 'ONLINE',
        locationStatus: 'LIVE',
        isSharingLocation: true,
        markerColor: '#789579',
        lastSeenAt: '2026-12-12T10:00:00Z',
      },
      location: {
        id: `loc-${idx}`,
        userId: `usr-${idx}`,
        latitude: 37.7749 + latOffset,
        longitude: -122.4194 + lngOffset,
        accuracyMeters: 8,
        speedMps: 0,
        placeLabel: 'SF',
        isSample: false,
        updatedAt: '2026-12-12T10:00:00Z',
      },
      isCurrentUser: idx === 0,
    });

    // Small room (4 spread friends) stays unclustered even at cross-city zoom so every member renders individually
    const smallRoom = [
      createMarker(0, 0, 0),
      createMarker(1, 0.005, 0.005),
      createMarker(2, -0.004, 0.006),
      createMarker(3, 0.003, -0.005),
    ];
    expect(clusterMapMarkers(smallRoom, 14, 'usr-1')).toHaveLength(4);
    const lowZoomSmallResult = clusterMapMarkers(smallRoom, 8, 'usr-1');
    expect(lowZoomSmallResult).toHaveLength(4);
    expect(lowZoomSmallResult.every((r) => r.kind === 'marker')).toBe(true);

    // Large room (10 crowded members) clusters nearby non-self/non-selected markers at city zoom
    const largeRoom = Array.from({ length: 10 }, (_, idx) =>
      createMarker(idx, idx * 0.0002, idx * 0.0002)
    );
    const largeResult = clusterMapMarkers(largeRoom, 12, 'usr-5');
    const clusters = largeResult.filter((r) => r.kind === 'cluster');
    const individuals = largeResult.filter((r) => r.kind === 'marker');

    expect(clusters.length).toBeGreaterThan(0);
    // Current user and explicitly selected member always remain individually visible
    expect(individuals.some((m) => m.id === 'usr-0')).toBe(true);
    expect(individuals.some((m) => m.id === 'usr-5')).toBe(true);
  });

  it('renders MemberMarkerPin profile photo and gracefully falls back to initials on error', async () => {
    const view = await render(
      <MemberMarkerPin
        initials="ML"
        displayName="Maya Lin"
        color="#4F8460"
        isSharing
        profileImageUrl="https://example.com/broken.jpg"
        locationStatus="LIVE"
      />
    );

    const img = view.getByLabelText('Maya Lin profile photo');
    expect(img.props.source.uri).toBe('https://example.com/broken.jpg');

    await fireEvent(img, 'error');
    expect(view.getByText('ML')).toBeTruthy();
  });
});
