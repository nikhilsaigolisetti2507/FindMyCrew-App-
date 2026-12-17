import {
  JoinRoomRequest,
  RoomDetailsResponse,
  RoomInvitation,
  RoomMember,
} from '../../types';
import { apiRequest } from './httpClient';
import {
  BackendRoomInvitationDto,
  BackendRoomMemberDto,
  mapRoomDetailsDto,
  mapRoomInvitationDto,
  mapRoomMemberDto,
} from './roomApi';

export interface CreateInvitationPayload {
  expiresInHours?: number;
  maxUses?: number | null;
  invitedUserId?: string;
  rotateRoomCode?: boolean;
}

export const invitationApiService = {
  async joinRoomByCode(payload: JoinRoomRequest): Promise<RoomDetailsResponse> {
    const raw = await apiRequest<Parameters<typeof mapRoomDetailsDto>[0]>(
      '/rooms/join-by-code',
      {
        method: 'POST',
        authenticated: true,
        body: { invitationCode: payload.invitationCode.trim() },
      }
    );
    return mapRoomDetailsDto(raw);
  },

  async joinRoomByQr(qrPayload: string): Promise<RoomDetailsResponse> {
    const raw = await apiRequest<Parameters<typeof mapRoomDetailsDto>[0]>(
      '/rooms/join-by-qr',
      {
        method: 'POST',
        authenticated: true,
        body: { invitationCode: qrPayload.trim() },
      }
    );
    return mapRoomDetailsDto(raw);
  },

  async createInvitation(
    roomId: string,
    payload: CreateInvitationPayload = {}
  ): Promise<RoomInvitation> {
    const raw = await apiRequest<BackendRoomInvitationDto>(
      `/rooms/${roomId}/invitations`,
      {
        method: 'POST',
        authenticated: true,
        body: payload,
      }
    );
    return mapRoomInvitationDto(raw);
  },

  async listRoomInvitations(roomId: string): Promise<RoomInvitation[]> {
    const list = await apiRequest<BackendRoomInvitationDto[]>(
      `/rooms/${roomId}/invitations`,
      {
        method: 'GET',
        authenticated: true,
      }
    );
    return list.map(mapRoomInvitationDto);
  },

  async listIncomingInvitations(): Promise<RoomInvitation[]> {
    const list = await apiRequest<BackendRoomInvitationDto[]>(
      '/invitations/incoming',
      {
        method: 'GET',
        authenticated: true,
      }
    );
    return list.map(mapRoomInvitationDto);
  },

  async acceptIncomingInvitation(invitationId: string): Promise<RoomDetailsResponse> {
    const raw = await apiRequest<Parameters<typeof mapRoomDetailsDto>[0]>(
      `/invitations/${invitationId}/accept`,
      {
        method: 'POST',
        authenticated: true,
        body: {},
      }
    );
    return mapRoomDetailsDto(raw);
  },

  async declineIncomingInvitation(invitationId: string): Promise<void> {
    await apiRequest(`/invitations/${invitationId}/decline`, {
      method: 'POST',
      authenticated: true,
    });
  },

  async listPendingJoinRequests(roomId: string): Promise<RoomMember[]> {
    const raw = await apiRequest<BackendRoomMemberDto[]>(
      `/rooms/${roomId}/join-requests`,
      {
        method: 'GET',
        authenticated: true,
      }
    );
    return (raw ?? []).map(mapRoomMemberDto);
  },

  async approveJoinRequest(roomId: string, userId: string): Promise<RoomMember> {
    const raw = await apiRequest<BackendRoomMemberDto>(
      `/rooms/${roomId}/join-requests/${userId}/approve`,
      {
        method: 'POST',
        authenticated: true,
        body: {},
      }
    );
    return mapRoomMemberDto(raw);
  },

  async declineJoinRequest(roomId: string, userId: string): Promise<void> {
    await apiRequest(`/rooms/${roomId}/join-requests/${userId}/decline`, {
      method: 'POST',
      authenticated: true,
      body: {},
    });
  },
};
