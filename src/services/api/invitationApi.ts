import {
  JoinRoomRequest,
  RoomDetailsResponse,
  RoomInvitation,
} from '../../types';
import { apiRequest } from './httpClient';
import {
  BackendRoomInvitationDto,
  mapRoomDetailsDto,
  mapRoomInvitationDto,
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

  async revokeInvitation(
    roomId: string,
    invitationId: string
  ): Promise<RoomInvitation> {
    const raw = await apiRequest<BackendRoomInvitationDto>(
      `/rooms/${roomId}/invitations/${invitationId}`,
      {
        method: 'DELETE',
        authenticated: true,
      }
    );
    return mapRoomInvitationDto(raw);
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

  async declineIncomingInvitation(invitationId: string): Promise<void> {
    await apiRequest(`/invitations/${invitationId}/decline`, {
      method: 'POST',
      authenticated: true,
    });
  },
};
