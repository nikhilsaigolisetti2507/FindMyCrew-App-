import React from 'react';
import { AppState, AppStateStatus, Platform, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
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
import { LoginScreen } from '../screens/Auth/LoginScreen';
import { RegisterScreen } from '../screens/Auth/RegisterScreen';
import { CreateRoomScreen } from '../screens/Rooms/CreateRoomScreen';
import { JoinRoomScreen } from '../screens/Rooms/JoinRoomScreen';
import { RoomDetailsScreen } from '../screens/Rooms/RoomDetailsScreen';
import { InviteFriendsScreen } from '../screens/Rooms/InviteFriendsScreen';
import { RoomsListScreen } from '../screens/Rooms/RoomsListScreen';
import { SettingsScreen } from '../screens/Settings/SettingsScreen';
import { LiveMapScreen } from '../screens/Map/LiveMapScreen';
import { MemberDetailsScreen } from '../screens/Map/MemberDetailsScreen';
import { HomeScreen } from '../screens/Home/HomeScreen';
import { ProfileScreen } from '../screens/Profile/ProfileScreen';
import { OnboardingScreen } from '../screens/Onboarding/OnboardingScreen';
import { SplashScreen } from '../screens/Splash/SplashScreen';
import { roomApiService } from '../services/api/roomApi';
import { invitationApiService } from '../services/api/invitationApi';
import { tokenStorage } from '../services/storage/tokenStorage';

const mockNavigate = jest.fn();
const mockReplace = jest.fn();
const mockGoBack = jest.fn();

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
    id: 'room-1001',
    name: 'College Friends',
    description: 'Weekend study & coffee meetup group',
    inviteCode: 'COLL-7492',
    iconName: 'compass',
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
        id: 'rm-1',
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
        id: 'rm-2',
        roomId: sampleRoom.id,
        userId: 'usr-2',
        user: {
          id: 'usr-2',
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
    invitations: [
      {
        id: 'inv-1',
        roomId: sampleRoom.id,
        roomName: sampleRoom.name,
        roomIconName: 'compass',
        roomAccentColor: '#789579',
        invitedByUserId: 'usr-auth-1',
        invitedByName: 'Alex Mercer',
        invitedUserId: null,
        invitationCode: 'COLL-7492',
        invitationLink: 'https://findmycrew.app/join/COLL-7492',
        expiresAt: '2026-12-17T09:00:00Z',
        status: 'ACTIVE',
        createdAt: '2026-12-10T09:00:00Z',
        maxUses: null,
        usageCount: 1,
      },
    ],
  };

  return {
    roomApiService: {
      getRooms: jest.fn(async () => [sampleRoom]),
      createRoom: jest.fn(async () => ({
        ...sampleRoom,
        id: 'room-created-99',
        name: 'Lake Tahoe Squad',
        inviteCode: 'TAHO-8899',
        memberCount: 1,
      })),
      getRoomDetails: jest.fn(async () => sampleDetails),
      leaveRoom: jest.fn(async () => undefined),
      deleteRoom: jest.fn(async () => undefined),
    },
  };
});

jest.mock('../services/api/invitationApi', () => {
  const { ApiRequestError } = jest.requireActual('../services/api/httpClient');
  const activeInvite = {
    id: 'inv-new-2',
    roomId: 'room-1001',
    roomName: 'College Friends',
    roomIconName: 'compass',
    roomAccentColor: '#789579',
    invitedByUserId: 'usr-auth-1',
    invitedByName: 'Alex Mercer',
    invitedUserId: null,
    invitationCode: 'NEWC-2244',
    invitationLink: 'https://findmycrew.app/join/NEWC-2244',
    expiresAt: '2026-12-17T09:00:00Z',
    status: 'ACTIVE',
    createdAt: '2026-12-10T09:00:00Z',
    maxUses: null,
    usageCount: 0,
  };
  return {
    invitationApiService: {
      joinRoomByCode: jest.fn(async ({ invitationCode }: { invitationCode: string }) => {
        if (invitationCode === 'BAD0-0000') {
          throw new ApiRequestError(
            'Invalid invitation code. Verify the code and try again.',
            400,
            false,
            undefined,
            'INVALID_INVITATION_CODE'
          );
        }
        return {
          room: {
            id: 'room-joined-55',
            name: 'Bay Cyclists',
            description: 'Bay Area rides',
            inviteCode: invitationCode,
            iconName: 'bicycle',
            accentColor: '#789579',
            createdByUserId: 'usr-2',
            createdByName: 'Maya Lin',
            currentUserRole: 'MEMBER',
            isActive: true,
            memberCount: 2,
            activeMemberCount: 0,
            createdAt: '2026-12-10T09:00:00Z',
            updatedAt: '2026-12-10T09:00:00Z',
          },
          members: [],
          invitations: [],
        };
      }),
      createInvitation: jest.fn(async () => activeInvite),
      listRoomInvitations: jest.fn(async () => [activeInvite]),
      revokeInvitation: jest.fn(async () => ({ ...activeInvite, status: 'REVOKED' })),
      listIncomingInvitations: jest.fn(async () => []),
      declineIncomingInvitation: jest.fn(async () => undefined),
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
        activeRoomIds: ['room-1001'],
        status: 'LIVE',
        lastUpdated: new Date().toISOString(),
        latestLocation: null,
      })),
      stopSharing: jest.fn(async () => ({
        sharingEnabled: false,
        activeRoomCount: 1,
        activeRoomIds: ['room-1001'],
        status: 'SHARING_DISABLED',
        lastUpdated: new Date().toISOString(),
        latestLocation: null,
      })),
      getSharingStatus: jest.fn(async () => ({
        sharingEnabled: false,
        activeRoomCount: 1,
        activeRoomIds: ['room-1001'],
        status: 'SHARING_DISABLED',
        lastUpdated: null,
        latestLocation: null,
      })),
      updateLocation: jest.fn(async () => ({
        userId: 'usr-auth-1',
        fullName: 'Alex Mercer',
        username: 'alex.mercer',
        avatarColor: '#789579',
        avatarInitials: 'AM',
        profileImageUrl: null,
        markerColor: '#789579',
        sharingEnabled: true,
        status: 'LIVE',
        online: true,
        latitude: 12.9716,
        longitude: 77.5946,
        accuracy: 10,
        quality: 'HIGH',
        altitude: null,
        speed: null,
        heading: null,
        deviceTimestamp: new Date().toISOString(),
        serverReceivedAt: new Date().toISOString(),
        updateSequence: 1,
      })),
      getRoomLocationsSnapshot: jest.fn(async (roomId: string) => ({
        roomId,
        roomName: 'College Friends',
        totalMembers: 2,
        sharingMemberCount: 0,
        liveMemberCount: 0,
        serverTime: new Date().toISOString(),
        members: [],
      })),
    },
  };
});

jest.mock('../services/websocket/locationWebSocketClient', () => ({
  locationWebSocketClient: {
    getState: jest.fn(() => 'CONNECTED'),
    isConnected: jest.fn(() => true),
    subscribeConnectionState: jest.fn((cb: (s: string) => void) => {
      cb('DISCONNECTED');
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
}));

jest.mock('../services/api/memberApi', () => ({
  memberApiService: {
    getRoomMembers: jest.fn(async () => []),
    removeMember: jest.fn(async () => undefined),
    updateMemberRole: jest.fn(async () => undefined),
    searchUsers: jest.fn(async () => [
      {
        id: 'usr-3',
        fullName: 'Sam Rivera',
        username: 'sam.r',
        email: 'sam@findmycrew.app',
        avatarColor: '#C78A3B',
        avatarInitials: 'SR',
        createdAt: '2026-12-10T08:00:00Z',
      },
    ]),
  },
}));

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      replace: mockReplace,
      goBack: mockGoBack,
      canGoBack: () => true,
      getParent: () => ({ reset: jest.fn() }),
    }),
    useRoute: () => ({
      params: {},
    }),
  };
});

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

const renderWithProviders = async (ui: React.ReactElement) => {
  return render(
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
};

const createNavMock = () =>
  ({
    navigate: mockNavigate,
    replace: mockReplace,
    goBack: mockGoBack,
    canGoBack: () => true,
  } as unknown as any);

const waitMs = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

describe('FindMyCrew Phase 3 UI & Room Management Flows', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await tokenStorage.saveToken('test-jwt', true);
  });

  it('renders Splash Screen and transitions to Onboarding when unauthenticated', async () => {
    await tokenStorage.clearToken();
    jest.useFakeTimers();
    try {
      const { getByText } = await renderWithProviders(
        <SplashScreen
          navigation={createNavMock()}
          route={{ key: 'Splash', name: 'Splash' }}
        />
      );

      expect(
        getByText('Stay Connected. Know Where Your Crew Is.')
      ).toBeTruthy();

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      await act(async () => {
        jest.advanceTimersByTime(1750);
      });

      expect(mockReplace).toHaveBeenCalledWith('Onboarding');
    } finally {
      jest.useRealTimers();
    }
  });

  it('renders Onboarding slides and supports skipping to Login', async () => {
    const { getByText, getByLabelText } = await renderWithProviders(
      <OnboardingScreen
        navigation={createNavMock()}
        route={{ key: 'Onboarding', name: 'Onboarding' }}
      />
    );

    expect(getByText('Your Friends, One Map')).toBeTruthy();
    await fireEvent.press(getByLabelText('Skip onboarding'));
    expect(mockReplace).toHaveBeenCalledWith('Login');
  });

  it('validates login and registration screens cleanly', async () => {
    const loginView = await renderWithProviders(
      <LoginScreen
        navigation={createNavMock()}
        route={{ key: 'Login', name: 'Login' }}
      />
    );

    await fireEvent.press(loginView.getByTestId('login-submit-btn'));
    expect(loginView.getByText('Email address is required.')).toBeTruthy();

    await fireEvent.changeText(
      loginView.getByPlaceholderText('alex@findmycrew.app'),
      'alex@findmycrew.app'
    );
    await fireEvent.changeText(
      loginView.getByPlaceholderText('Enter your password'),
      'crewpass123'
    );
    await fireEvent.press(loginView.getByTestId('login-submit-btn'));
    await waitMs(450);
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('MainTabs');
    });

    const regView = await renderWithProviders(
      <RegisterScreen
        navigation={createNavMock()}
        route={{ key: 'Register', name: 'Register' }}
      />
    );
    await fireEvent.press(regView.getByTestId('register-submit-btn'));
    expect(regView.getByText('Full name is required.')).toBeTruthy();
  });

  it('authenticates via Use Demo Account button and navigates to Home Dashboard', async () => {
    const loginView = await renderWithProviders(
      <LoginScreen
        navigation={createNavMock()}
        route={{ key: 'Login', name: 'Login' }}
      />
    );

    await fireEvent.press(loginView.getByTestId('demo-login-btn'));
    await waitMs(350);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('MainTabs');
    });
  });

  it('loads real user rooms on Home Dashboard and RoomsListScreen', async () => {
    const home = await renderWithProviders(<HomeScreen />);
    await waitFor(() => {
      expect(home.getByText('College Friends')).toBeTruthy();
    });

    await fireEvent.press(home.getByTestId('home-create-room-btn'));
    expect(mockNavigate).toHaveBeenCalledWith('CreateRoom');

    await fireEvent.press(home.getByTestId('home-join-room-btn'));
    expect(mockNavigate).toHaveBeenCalledWith('JoinRoom');

    const roomsScreen = await renderWithProviders(<RoomsListScreen />);
    await waitFor(() => {
      expect(roomsScreen.getByText('Your Rooms (1)')).toBeTruthy();
      expect(roomsScreen.getByText('College Friends')).toBeTruthy();
    });
  });

  it('validates CreateRoom form, calls API, copies code, and shares natively', async () => {
    const shareSpy = jest
      .spyOn(Share, 'share')
      .mockResolvedValueOnce({ action: Share.sharedAction, activityType: undefined });
    const prevPlatformOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });

    try {
      const { getByTestId, getByPlaceholderText, getByText } =
        await renderWithProviders(
          <CreateRoomScreen
            navigation={createNavMock()}
            route={{ key: 'CreateRoom', name: 'CreateRoom' }}
          />
        );

      await fireEvent.press(getByTestId('create-room-submit-btn'));
      expect(getByText('Room name is required.')).toBeTruthy();

      await fireEvent.changeText(
        getByPlaceholderText('e.g., Yosemite Weekend Squad'),
        'Lake Tahoe Squad'
      );
      await fireEvent.press(getByTestId('create-room-submit-btn'));

      await waitFor(() => {
        expect(roomApiService.createRoom).toHaveBeenCalled();
        expect(getByText('TAHO-8899')).toBeTruthy();
        expect(getByText(/Room ID: room-created-99/)).toBeTruthy();
      });

      await fireEvent.press(getByText('Copy Code'));
      expect(Clipboard.setStringAsync).toHaveBeenCalledWith('TAHO-8899');

      await fireEvent.press(getByText('Share Invite'));
      expect(shareSpy).toHaveBeenCalled();

      await fireEvent.press(getByText('Go to Room'));
      expect(mockReplace).toHaveBeenCalledWith('RoomDetails', {
        roomId: 'room-created-99',
      });
    } finally {
      Object.defineProperty(Platform, 'OS', {
        configurable: true,
        value: prevPlatformOS,
      });
      shareSpy.mockRestore();
    }
  });

  it('validates JoinRoom form, handles invalid invite error, and joins valid code', async () => {
    const { getByTestId, getByPlaceholderText, getByText, getAllByText } =
      await renderWithProviders(
        <JoinRoomScreen
          navigation={createNavMock()}
          route={{ key: 'JoinRoom', name: 'JoinRoom' }}
        />
      );

    await fireEvent.press(getByTestId('join-room-submit-btn'));
    expect(getByText('Invitation code is required.')).toBeTruthy();

    await fireEvent.changeText(getByPlaceholderText('ABCD-1234'), 'BAD0-0000');
    await fireEvent.press(getByTestId('join-room-submit-btn'));
    await waitFor(() => {
      expect(
        getAllByText('Invalid invitation code. Verify the code and try again.')
          .length
      ).toBeGreaterThan(0);
    });

    await fireEvent.changeText(getByPlaceholderText('ABCD-1234'), 'HIKE-2026');
    await fireEvent.press(getByTestId('join-room-submit-btn'));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('RoomDetails', {
        roomId: 'room-joined-55',
      });
    });
  });

  it('loads RoomDetails and handles Leave Room and Delete Room confirmations', async () => {
    const view = await renderWithProviders(
      <RoomDetailsScreen
        navigation={createNavMock()}
        route={{
          key: 'RoomDetails',
          name: 'RoomDetails',
          params: { roomId: 'room-1001' },
        }}
      />
    );

    await waitFor(() => {
      expect(view.getByText('College Friends')).toBeTruthy();
      expect(view.getByText('COLL-7492')).toBeTruthy();
      expect(view.getByText('Maya Lin')).toBeTruthy();
    });

    await fireEvent.press(view.getByLabelText('Room settings'));
    await fireEvent.press(view.getByText('Leave Room'));
    expect(view.getByText('Leave Room?')).toBeTruthy();
    await fireEvent.press(view.getByText('Leave'));

    await waitFor(() => {
      expect(roomApiService.leaveRoom).toHaveBeenCalledWith('room-1001');
      expect(mockNavigate).toHaveBeenCalledWith('MainTabs', {
        screen: 'RoomsTab',
      });
    });

    const view2 = await renderWithProviders(
      <RoomDetailsScreen
        navigation={createNavMock()}
        route={{
          key: 'RoomDetails',
          name: 'RoomDetails',
          params: { roomId: 'room-1001' },
        }}
      />
    );
    await waitFor(() => expect(view2.getByText('College Friends')).toBeTruthy());
    await fireEvent.press(view2.getByLabelText('Room settings'));
    await fireEvent.press(view2.getByText('Delete Room (Admin)'));
    expect(view2.getByText('Delete Room?')).toBeTruthy();
    await fireEvent.press(view2.getByText('Delete Room'));

    await waitFor(() => {
      expect(roomApiService.deleteRoom).toHaveBeenCalledWith('room-1001');
      expect(mockNavigate).toHaveBeenCalledWith('MainTabs', {
        screen: 'RoomsTab',
      });
    });
  });

  it('loads InviteFriends screen, searches users, generates codes, and copies invites', async () => {
    const inviteView = await renderWithProviders(
      <InviteFriendsScreen
        navigation={createNavMock()}
        route={{
          key: 'InviteFriends',
          name: 'InviteFriends',
          params: { roomId: 'room-1001' },
        }}
      />
    );

    await waitFor(() => {
      expect(inviteView.getByText('Find Crew by Email or Username')).toBeTruthy();
      expect(inviteView.getByText('Sam Rivera')).toBeTruthy();
    });

    await fireEvent.press(inviteView.getByText('Generate New Code'));
    await waitFor(() => {
      expect(invitationApiService.createInvitation).toHaveBeenCalled();
    });
  });

  it('renders Profile and Settings screens cleanly with Phase 5 GPS & sharing controls', async () => {
    const profile = await renderWithProviders(<ProfileScreen />);
    await waitFor(() => expect(profile.getByText('Alex Mercer')).toBeTruthy());
    expect(profile.getByText('Edit Profile')).toBeTruthy();

    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ExpoLocation.hasServicesEnabledAsync as jest.Mock).mockResolvedValueOnce(true);

    const { getByLabelText, getByText } = await renderWithProviders(
      <SettingsScreen />
    );
    await waitFor(() => {
      expect(getByText('Device GPS & Permissions')).toBeTruthy();
      expect(getByText('While Using App')).toBeTruthy();
    });
    const toggle = getByLabelText('Toggle live location sharing');
    expect(toggle.props.value).toBe(false);
    await fireEvent(toggle, 'valueChange', true);
    expect(getByText('Start Live Location Sharing?')).toBeTruthy();
  });

  it('requests foreground GPS after consent explanation on LiveMapScreen and renders Google Maps telemetry', async () => {
    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock)
      .mockResolvedValueOnce({
        status: 'undetermined',
        granted: false,
        canAskAgain: true,
      })
      .mockResolvedValue({
        status: 'granted',
        granted: true,
        canAskAgain: true,
      });
    (ExpoLocation.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ExpoLocation.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: {
        latitude: 12.9716,
        longitude: 77.5946,
        accuracy: 16,
        altitude: 920,
        altitudeAccuracy: 5,
        heading: 45,
        speed: 1.8,
      },
      timestamp: Date.now(),
      mocked: false,
    });

    const mapView = await renderWithProviders(<LiveMapScreen />);
    await waitFor(() => {
      expect(mapView.getByText('Allow Location Access?')).toBeTruthy();
      expect(mapView.getAllByText('Allow Location').length).toBeGreaterThan(0);
    });

    const allowButtons = mapView.getAllByText('Allow Location');
    await fireEvent.press(allowButtons[allowButtons.length - 1]);

    await waitFor(() => {
      expect(ExpoLocation.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
      expect(mapView.getByText('You (GPS)')).toBeTruthy();
      expect(mapView.getAllByText(/±16 meters/).length).toBeGreaterThan(0);
      expect(mapView.getByLabelText('Map marker for Alex Mercer').props.coordinate).toEqual({
        latitude: 12.9716,
        longitude: 77.5946,
      });
    });

    // Satellite View must be selected by default on Google Maps
    expect(mapView.getByTestId('mock-map-view').props.provider).toBe('google');
    expect(mapView.getByTestId('mock-map-view').props.mapType).toBe('satellite');

    // Tapping self marker opens telemetry card smoothly while keeping bottom panel collapsible
    await fireEvent.press(mapView.getByLabelText('Map marker for Alex Mercer'));
    await waitFor(() => {
      expect(mapView.getAllByText(/12\.97160° N/).length).toBeGreaterThan(0);
    });

    // Switch to Normal View and verify marker/coordinates remain intact
    await fireEvent.press(mapView.getByLabelText('Switch to Normal map view'));
    expect(mapView.getByTestId('mock-map-view').props.mapType).toBe('standard');
    expect(mapView.getAllByText(/12\.97160° N/).length).toBeGreaterThan(0);

    // Switch back to Satellite View
    await fireEvent.press(mapView.getByLabelText('Switch to Satellite map view'));
    expect(mapView.getByTestId('mock-map-view').props.mapType).toBe('satellite');

    // Recenter button centers on latest valid coordinates
    await fireEvent.press(
      mapView.getByLabelText('Recenter map to your current location')
    );

    (ExpoLocation.getCurrentPositionAsync as jest.Mock).mockResolvedValueOnce({
      coords: {
        latitude: 12.9784,
        longitude: 77.6408,
        accuracy: 10,
        altitude: 922,
        altitudeAccuracy: 4,
        heading: 60,
        speed: 2.2,
      },
      timestamp: Date.now(),
      mocked: false,
    });
    await fireEvent.press(mapView.getByLabelText('Refresh current GPS location'));
    await waitFor(() => {
      expect(mapView.getAllByText(/12\.97840° N/).length).toBeGreaterThan(0);
      expect(mapView.getAllByText(/±10 meters/).length).toBeGreaterThan(0);
    });

    const memberDetails = await renderWithProviders(
      <MemberDetailsScreen
        navigation={createNavMock()}
        route={{
          key: 'MemberDetails',
          name: 'MemberDetails',
          params: { roomId: 'room-1001', memberId: 'rm-1' },
        }}
      />
    );
    await waitFor(() => {
      expect(memberDetails.getByText('Device GPS Private to You')).toBeTruthy();
      expect(memberDetails.getByText('Refresh Current GPS')).toBeTruthy();
    });
  });

  it('displays GPS disabled and blocked-settings states on LiveMapScreen', async () => {
    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ExpoLocation.hasServicesEnabledAsync as jest.Mock).mockResolvedValueOnce(false);

    const disabledView = await renderWithProviders(<LiveMapScreen />);
    await waitFor(() => {
      expect(disabledView.getByText('Device GPS Disabled')).toBeTruthy();
      expect(
        disabledView.getByText(
          'Location services are disabled. Please enable GPS in your device settings.'
        )
      ).toBeTruthy();
    });

    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: 'denied',
      granted: false,
      canAskAgain: false,
    });
    (ExpoLocation.hasServicesEnabledAsync as jest.Mock).mockResolvedValueOnce(true);

    const blockedView = await renderWithProviders(<LiveMapScreen />);
    await waitFor(() => {
      expect(blockedView.getByText('Location Access Blocked')).toBeTruthy();
      expect(blockedView.getByText('Open Settings')).toBeTruthy();
    });
  });

  it('shows poor GPS accuracy guidance and cleans up foreground watcher when app backgrounds', async () => {
    const watchRemoveSpy = jest.fn();
    let appStateChangeHandler: ((state: AppStateStatus) => void) | null = null;
    const addEventSpy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((type, handler) => {
        if (type === 'change') {
          appStateChangeHandler = handler as (state: AppStateStatus) => void;
        }
        return { remove: jest.fn() };
      });

    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ExpoLocation.hasServicesEnabledAsync as jest.Mock).mockResolvedValue(true);
    (ExpoLocation.watchPositionAsync as jest.Mock).mockResolvedValue({
      remove: watchRemoveSpy,
    });
    (ExpoLocation.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: {
        latitude: 28.6139,
        longitude: 77.209,
        accuracy: 85,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
      },
      timestamp: Date.now(),
      mocked: false,
    });

    try {
      const view = await renderWithProviders(<LiveMapScreen />);
      await waitFor(
        () => {
          expect(
            view.getByText('Location Accuracy: ±85 meters • Low accuracy')
          ).toBeTruthy();
          expect(
            view.getByText(
              'Weak GPS signal or indoors. Move to an area with a clearer view of the sky.'
            )
          ).toBeTruthy();
          expect(ExpoLocation.watchPositionAsync).toHaveBeenCalled();
        },
        { timeout: 5000 }
      );

      await act(async () => {
        appStateChangeHandler?.('background');
      });
      await waitFor(() => {
        expect(watchRemoveSpy).toHaveBeenCalled();
      });

      const checksBeforeResume = (
        ExpoLocation.getForegroundPermissionsAsync as jest.Mock
      ).mock.calls.length;
      await act(async () => {
        appStateChangeHandler?.('active');
      });
      await waitFor(() => {
        expect(
          (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mock.calls.length
        ).toBeGreaterThan(checksBeforeResume);
      });
    } finally {
      addEventSpy.mockRestore();
    }
  });
});
