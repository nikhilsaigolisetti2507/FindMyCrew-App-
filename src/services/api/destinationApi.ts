import {
  RoomDestination,
  RoomDestinationShareResponse,
  ShareDestinationRequest,
} from '../../types';
import { apiRequest } from './httpClient';

export const destinationApiService = {
  async getRoomDestination(roomId: string): Promise<RoomDestination | null> {
    try {
      const data = await apiRequest<RoomDestination | null>(
        `/rooms/${roomId}/destination`,
        {
          method: 'GET',
          authenticated: true,
        }
      );
      return data ?? null;
    } catch (err) {
      const maybe = err as { status?: number };
      if (maybe?.status === 204 || maybe?.status === 404) {
        return null;
      }
      throw err;
    }
  },

  async shareRoomDestination(
    roomId: string,
    payload: ShareDestinationRequest
  ): Promise<RoomDestinationShareResponse> {
    return apiRequest<RoomDestinationShareResponse>(
      `/rooms/${roomId}/destination`,
      {
        method: 'POST',
        authenticated: true,
        body: payload,
      }
    );
  },

  async clearRoomDestination(roomId: string): Promise<void> {
    await apiRequest(`/rooms/${roomId}/destination`, {
      method: 'DELETE',
      authenticated: true,
    });
  },
};
