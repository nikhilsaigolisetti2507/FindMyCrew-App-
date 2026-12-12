import { APP_INFO } from '../../constants';
import {
  CreateRoomRequest,
  Room,
  RoomDetailsResponse,
  RoomIconName,
  RoomInvitation,
  RoomMember,
  User,
} from '../../types';
import { apiRequest } from './httpClient';

export interface BackendRoomMemberDto {
  id: string;
  roomId: string;
  userId: string;
  user: User;
  role: 'ADMIN' | 'MEMBER';
  membershipStatus: 'ACTIVE' | 'LEFT' | 'REMOVED';
  markerColor: string;
  joinedAt: string;
  locationShared?: boolean;
}

export interface BackendRoomInvitationDto {
  id: string;
  roomId: string;
  roomName: string;
  roomIconName: RoomIconName;
  roomAccentColor: string;
  invitedByUserId: string;
  invitedByName: string;
  invitedUserId: string | null;
  invitationCode: string;
  status: 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'FULL';
  expiresAt: string;
  createdAt: string;
  maxUses: number | null;
  usageCount: number;
}

interface BackendRoomDetailsDto {
  room: Room;
  members: BackendRoomMemberDto[];
  invitations: BackendRoomInvitationDto[];
}

export function mapRoomMemberDto(dto: BackendRoomMemberDto): RoomMember {
  return {
    id: dto.id,
    roomId: dto.roomId,
    userId: dto.userId,
    user: dto.user,
    role: dto.role,
    membershipStatus: dto.membershipStatus,
    joinedAt: dto.joinedAt,
    presenceStatus: 'SHARING_DISABLED',
    isSharingLocation: false,
    locationShared: dto.locationShared ?? true,
    markerColor: dto.markerColor || '#789579',
    lastSeenAt: dto.joinedAt,
  };
}

export function mapRoomInvitationDto(
  dto: BackendRoomInvitationDto
): RoomInvitation {
  return {
    ...dto,
    invitationLink: `${APP_INFO.inviteBaseUrl}/${dto.invitationCode}`,
  };
}

export function mapRoomDetailsDto(
  dto: BackendRoomDetailsDto
): RoomDetailsResponse {
  return {
    room: dto.room,
    members: (dto.members ?? []).map(mapRoomMemberDto),
    invitations: (dto.invitations ?? []).map(mapRoomInvitationDto),
  };
}

export const roomApiService = {
  async getRooms(): Promise<Room[]> {
    return apiRequest<Room[]>('/rooms', {
      method: 'GET',
      authenticated: true,
    });
  },

  async createRoom(payload: CreateRoomRequest): Promise<Room> {
    return apiRequest<Room>('/rooms', {
      method: 'POST',
      authenticated: true,
      body: {
        roomName: payload.roomName.trim(),
        description: payload.description?.trim() ?? '',
        iconName: payload.iconName,
        accentColor: payload.accentColor,
      },
    });
  },

  async getRoomDetails(roomId: string): Promise<RoomDetailsResponse> {
    const raw = await apiRequest<BackendRoomDetailsDto>(`/rooms/${roomId}`, {
      method: 'GET',
      authenticated: true,
    });
    return mapRoomDetailsDto(raw);
  },

  async leaveRoom(roomId: string): Promise<void> {
    await apiRequest(`/rooms/${roomId}/leave`, {
      method: 'DELETE',
      authenticated: true,
    });
  },

  async deleteRoom(roomId: string): Promise<void> {
    await apiRequest(`/rooms/${roomId}`, {
      method: 'DELETE',
      authenticated: true,
    });
  },

  async regenerateInviteCode(roomId: string): Promise<Room> {
    return apiRequest<Room>(`/rooms/${roomId}/invite-code/regenerate`, {
      method: 'POST',
      authenticated: true,
      body: {},
    });
  },

  async updateRoomLocationSharing(
    roomId: string,
    shared: boolean
  ): Promise<RoomMember> {
    const raw = await apiRequest<BackendRoomMemberDto>(
      `/rooms/${roomId}/location-sharing`,
      {
        method: 'PATCH',
        authenticated: true,
        body: { shared },
      }
    );
    return mapRoomMemberDto(raw);
  },
};
