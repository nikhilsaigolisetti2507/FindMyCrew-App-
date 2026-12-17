import {
  Invitation,
  Location,
  Room,
  RoomIconName,
  RoomMember,
  User,
  UserSettings,
} from '../../types';

/**
 * Spring Boot REST & WebSocket endpoint configuration.
 * Phase 2 connects Authentication & User Management to the real REST backend.
 */
export interface ApiClientConfig {
  restBaseUrl: string;
  wsBaseUrl: string;
  timeoutMs: number;
}

export const DEFAULT_API_CONFIG: ApiClientConfig = {
  restBaseUrl: 'http://localhost:8080/api',
  wsBaseUrl: 'ws://localhost:8080/ws',
  timeoutMs: 10000,
};

export interface RegisterRequestDto {
  fullName: string;
  username: string;
  email: string;
  password: string;
  avatarColor?: string;
  profileImageUrl?: string | null;
  bio?: string;
  termsAccepted?: boolean;
}

export interface LoginRequestDto {
  email: string;
  password: string;
  rememberMe?: boolean;
}

export interface ForgotPasswordResponseDto {
  message: string;
  devResetToken?: string | null;
}

export interface ResetPasswordRequestDto {
  token: string;
  newPassword: string;
}

export interface UpdateProfileRequestDto {
  fullName: string;
  username: string;
  bio?: string;
  avatarColor?: string;
  profileImageUrl?: string | null;
  sharingPrecision?: 'PRECISE' | 'APPROXIMATE';
}

export interface AuthResponseDto {
  user: User;
  accessToken?: string | null;
  tokenType?: string;
  accessTokenPlaceholder?: string | null;
  expiresAt: string | null;
  refreshToken?: string | null;
  refreshExpiresAt?: string | null;
}

export interface CreateRoomRequestDto {
  name: string;
  description: string;
  iconName: RoomIconName;
  accentColor: string;
  requireApproval?: boolean;
}

export interface LocationUpdatePayloadDto {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  speedMps: number | null;
  updatedAt: string;
}

export interface BackendHealthResult {
  reachable: boolean;
  baseUrl: string;
  message: string;
  errorType?: string;
  demoEnabled?: boolean;
  databaseConnected?: boolean;
}

export interface ForgotPasswordResponseDto {
  message: string;
  devResetToken?: string | null;
}

export interface ChangePasswordRequestDto {
  currentPassword: string;
  newPassword: string;
}

export interface RequestEmailChangeDto {
  currentPassword: string;
  newEmail: string;
}

export interface ConfirmEmailChangeDto {
  code: string;
}

export interface IAuthApiService {
  login(payload: LoginRequestDto): Promise<AuthResponseDto>;
  demoLogin(rememberMe?: boolean): Promise<AuthResponseDto>;
  register(payload: RegisterRequestDto): Promise<AuthResponseDto>;
  requestPasswordReset(email: string): Promise<ForgotPasswordResponseDto>;
  validateResetToken?: (token: string) => Promise<{ message: string }>;
  resetPassword(payload: ResetPasswordRequestDto): Promise<{ message: string }>;
  changePassword?: (payload: ChangePasswordRequestDto) => Promise<{ message: string }>;
  requestEmailChange?: (payload: RequestEmailChangeDto) => Promise<ForgotPasswordResponseDto>;
  confirmEmailChange?: (payload: ConfirmEmailChangeDto) => Promise<AuthResponseDto>;
  refreshSession?: (refreshToken: string) => Promise<AuthResponseDto>;
  getCurrentUser(): Promise<User>;
  updateProfile(payload: UpdateProfileRequestDto): Promise<User>;
  logout(): Promise<void>;
  checkHealth?: () => Promise<BackendHealthResult>;
}

export interface IRoomApiService {
  getRooms(): Promise<Room[]>;
  getRoomDetails(roomId: string): Promise<{ room: Room; members: RoomMember[] }>;
  createRoom(payload: CreateRoomRequestDto): Promise<Room>;
  joinRoomByCode(inviteCode: string): Promise<Room>;
  leaveRoom(roomId: string): Promise<void>;
  deleteRoom(roomId: string): Promise<void>;
}

export interface IInvitationApiService {
  getIncomingInvitations(): Promise<Invitation[]>;
  searchUsers(query: string): Promise<User[]>;
  sendInvitation(roomId: string, recipientUserId: string): Promise<Invitation>;
  respondToInvitation(invitationId: string, accept: boolean): Promise<void>;
}

export interface ILocationApiService {
  enableSharing(): Promise<UserSettings>;
  disableSharing(): Promise<UserSettings>;
  publishLocationUpdate(payload: LocationUpdatePayloadDto): Promise<void>;
  getRoomLocations(roomId: string): Promise<Location[]>;
}

export type RealtimeLocationListener = (location: Location) => void;

export interface IRealtimeLocationSocket {
  connect(tokenPlaceholder: string): Promise<void>;
  disconnect(): Promise<void>;
  subscribeToRoom(roomId: string, onLocationUpdate: RealtimeLocationListener): () => void;
}
