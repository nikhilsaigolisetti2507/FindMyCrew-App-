import {
  AuthResponseDto,
  CreateRoomRequestDto,
  DEFAULT_API_CONFIG,
  IAuthApiService,
  IInvitationApiService,
  ILocationApiService,
  IRealtimeLocationSocket,
  IRoomApiService,
  LocationUpdatePayloadDto,
  LoginRequestDto,
  RealtimeLocationListener,
  RegisterRequestDto,
} from './apiContracts';
import {
  ALL_MOCK_USERS,
  MOCK_CURRENT_USER,
  MOCK_INITIAL_INVITATIONS,
  MOCK_INITIAL_ROOMS,
  MOCK_INITIAL_ROOM_MEMBERS,
  MOCK_INITIAL_SETTINGS,
  MOCK_SAMPLE_LOCATIONS,
} from '../../mock';
import { Invitation, Location, Room, User, UserSettings } from '../../types';
import { generateMockInviteCode, getInitials } from '../../utils';
import { APP_INFO } from '../../constants';
import { colors } from '../../theme';

const delay = (ms = 350): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Phase 1 placeholder service implementing the API contracts over in-memory mock data.
 * No HTTP requests, PostgreSQL queries, JWT tokens, or WebSocket sockets are executed here.
 */
export const mockAuthApiService: IAuthApiService = {
  async login(payload: LoginRequestDto): Promise<AuthResponseDto> {
    await delay(300);
    const matched =
      ALL_MOCK_USERS.find(
        (u) => u.email.toLowerCase() === payload.email.trim().toLowerCase()
      ) ?? {
        ...MOCK_CURRENT_USER,
        email: payload.email.trim(),
      };
    return {
      user: matched,
      accessTokenPlaceholder: null,
      expiresAt: null,
    };
  },

  async demoLogin(): Promise<AuthResponseDto> {
    await delay(250);
    return {
      user: MOCK_CURRENT_USER,
      accessToken: 'mock-demo-jwt',
      accessTokenPlaceholder: null,
      expiresAt: null,
    };
  },

  async register(payload: RegisterRequestDto): Promise<AuthResponseDto> {
    await delay(350);
    const createdUser: User = {
      id: `usr-${Date.now()}`,
      fullName: payload.fullName.trim(),
      username: payload.username.trim().toLowerCase(),
      email: payload.email.trim().toLowerCase(),
      avatarColor: colors.crewPalette[0],
      avatarInitials: getInitials(payload.fullName),
      profileImageUrl: payload.profileImageUrl ?? null,
      createdAt: new Date().toISOString(),
    };
    return {
      user: createdUser,
      accessTokenPlaceholder: null,
      expiresAt: null,
    };
  },

  async requestPasswordReset(email: string) {
    await delay(300);
    return {
      message: `Mock reset instructions simulated for ${email.trim()}.`,
      devResetToken: null,
    };
  },

  async resetPassword() {
    await delay(250);
    return { message: 'Password reset simulated in mock mode.' };
  },

  async getCurrentUser(): Promise<User> {
    await delay(150);
    return MOCK_CURRENT_USER;
  },

  async updateProfile(payload): Promise<User> {
    await delay(200);
    return {
      ...MOCK_CURRENT_USER,
      fullName: payload.fullName.trim(),
      username: payload.username.trim().toLowerCase(),
      bio: payload.bio?.trim(),
      avatarColor: payload.avatarColor ?? MOCK_CURRENT_USER.avatarColor,
      avatarInitials: getInitials(payload.fullName),
      profileImageUrl: payload.profileImageUrl ?? MOCK_CURRENT_USER.profileImageUrl,
    };
  },

  async logout(): Promise<void> {
    await delay(150);
  },

  async checkHealth() {
    return {
      reachable: true,
      baseUrl: DEFAULT_API_CONFIG.restBaseUrl,
      message: 'FindMyCrew Backend is Running!',
      demoEnabled: true,
      databaseConnected: true,
    };
  },
};

export const mockRoomApiService: IRoomApiService = {
  async getRooms(): Promise<Room[]> {
    await delay(200);
    return [...MOCK_INITIAL_ROOMS];
  },

  async getRoomDetails(roomId: string) {
    await delay(200);
    const room =
      MOCK_INITIAL_ROOMS.find((r) => r.id === roomId) ?? MOCK_INITIAL_ROOMS[0];
    return {
      room,
      members: MOCK_INITIAL_ROOM_MEMBERS[room.id] ?? [],
    };
  },

  async createRoom(payload: CreateRoomRequestDto): Promise<Room> {
    await delay(350);
    return {
      id: `room-${Date.now()}`,
      name: payload.name.trim(),
      description: payload.description.trim(),
      inviteCode: generateMockInviteCode(payload.name),
      iconName: payload.iconName,
      accentColor: payload.accentColor,
      createdByUserId: MOCK_CURRENT_USER.id,
      createdAt: new Date().toISOString(),
      memberCount: 1,
      activeMemberCount: 0,
    };
  },

  async joinRoomByCode(inviteCode: string): Promise<Room> {
    await delay(350);
    const found = MOCK_INITIAL_ROOMS.find(
      (r) => r.inviteCode.toUpperCase() === inviteCode.trim().toUpperCase()
    );
    if (!found) {
      throw new Error('Room code not found in mock catalog.');
    }
    return found;
  },

  async leaveRoom(): Promise<void> {
    await delay(250);
  },

  async deleteRoom(): Promise<void> {
    await delay(250);
  },
};

export const mockInvitationApiService: IInvitationApiService = {
  async getIncomingInvitations(): Promise<Invitation[]> {
    await delay(200);
    return [...MOCK_INITIAL_INVITATIONS];
  },

  async searchUsers(query: string): Promise<User[]> {
    await delay(150);
    const q = query.trim().toLowerCase();
    if (!q) return ALL_MOCK_USERS;
    return ALL_MOCK_USERS.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
    );
  },

  async sendInvitation(roomId: string, recipientUserId: string): Promise<Invitation> {
    await delay(250);
    const room =
      MOCK_INITIAL_ROOMS.find((r) => r.id === roomId) ?? MOCK_INITIAL_ROOMS[0];
    const code = room.inviteCode;
    return {
      id: `inv-${Date.now()}`,
      roomId: room.id,
      roomName: room.name,
      roomIconName: room.iconName,
      roomAccentColor: room.accentColor,
      invitedByUserId: MOCK_CURRENT_USER.id,
      invitedByName: MOCK_CURRENT_USER.fullName,
      invitedUserId: recipientUserId,
      invitationCode: code,
      invitationLink: `${APP_INFO.inviteBaseUrl}/${code}`,
      expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
      status: 'PENDING',
      createdAt: new Date().toISOString(),
    };
  },

  async respondToInvitation(): Promise<void> {
    await delay(200);
  },
};

export const mockLocationApiService: ILocationApiService = {
  async enableSharing(): Promise<UserSettings> {
    await delay(200);
    return {
      ...MOCK_INITIAL_SETTINGS,
      isLocationSharingEnabled: true,
      lastUpdated: new Date().toISOString(),
    };
  },

  async disableSharing(): Promise<UserSettings> {
    await delay(200);
    return {
      ...MOCK_INITIAL_SETTINGS,
      isLocationSharingEnabled: false,
      lastUpdated: new Date().toISOString(),
    };
  },

  async publishLocationUpdate(_payload: LocationUpdatePayloadDto): Promise<void> {
    // Intentionally a no-op in Phase 1.
  },

  async getRoomLocations(): Promise<Location[]> {
    await delay(200);
    return Object.values(MOCK_SAMPLE_LOCATIONS);
  },
};

export const placeholderRealtimeSocket: IRealtimeLocationSocket = {
  async connect(): Promise<void> {
    // Phase 5 WebSocket connection placeholder.
  },
  async disconnect(): Promise<void> {
    // Phase 5 WebSocket disconnection placeholder.
  },
  subscribeToRoom(
    _roomId: string,
    _onLocationUpdate: RealtimeLocationListener
  ): () => void {
    // Phase 5 STOMP/WebSocket subscription placeholder.
    return () => {};
  },
};
