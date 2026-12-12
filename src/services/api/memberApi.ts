import { RoomMember, RoomRole, User } from '../../types';
import { apiRequest } from './httpClient';
import { BackendRoomMemberDto, mapRoomMemberDto } from './roomApi';

export const memberApiService = {
  async getRoomMembers(roomId: string): Promise<RoomMember[]> {
    const list = await apiRequest<BackendRoomMemberDto[]>(
      `/rooms/${roomId}/members`,
      {
        method: 'GET',
        authenticated: true,
      }
    );
    return list.map(mapRoomMemberDto);
  },

  async removeMember(roomId: string, userId: string): Promise<void> {
    await apiRequest(`/rooms/${roomId}/members/${userId}`, {
      method: 'DELETE',
      authenticated: true,
    });
  },

  async updateMemberRole(
    roomId: string,
    userId: string,
    role: RoomRole
  ): Promise<RoomMember> {
    const updated = await apiRequest<BackendRoomMemberDto>(
      `/rooms/${roomId}/members/${userId}/role`,
      {
        method: 'PUT',
        authenticated: true,
        body: { role },
      }
    );
    return mapRoomMemberDto(updated);
  },

  async searchUsers(query: string, roomId?: string): Promise<User[]> {
    const params = new URLSearchParams();
    if (query.trim().length > 0) {
      params.set('q', query.trim());
    }
    if (roomId) {
      params.set('roomId', roomId);
    }
    const qs = params.toString();
    return apiRequest<User[]>(`/users/search${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      authenticated: true,
    });
  },
};
