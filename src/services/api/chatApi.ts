import {
  ChatRoomSummary,
  RoomChatHistoryResponse,
  RoomChatMessage,
  RoomChatReadAck,
  RoomMember,
  SendRoomMessageRequest,
} from '../../types';
import { apiRequest } from './httpClient';
import { BackendRoomMemberDto, mapRoomMemberDto } from './roomApi';

export const chatApiService = {
  async getChatRooms(): Promise<ChatRoomSummary[]> {
    return apiRequest<ChatRoomSummary[]>('/chat/rooms', {
      method: 'GET',
      authenticated: true,
    });
  },

  async getRoomMessages(
    roomId: string,
    options: { beforeSeq?: number | null; limit?: number } = {}
  ): Promise<RoomChatHistoryResponse> {
    const limit = options.limit ?? 35;
    const query =
      options.beforeSeq != null
        ? `?beforeSeq=${encodeURIComponent(String(options.beforeSeq))}&limit=${encodeURIComponent(String(limit))}`
        : `?limit=${encodeURIComponent(String(limit))}`;

    return apiRequest<RoomChatHistoryResponse>(
      `/rooms/${roomId}/messages${query}`,
      {
        method: 'GET',
        authenticated: true,
      }
    );
  },

  async sendMessage(
    roomId: string,
    payload: SendRoomMessageRequest
  ): Promise<RoomChatMessage> {
    return apiRequest<RoomChatMessage>(`/rooms/${roomId}/messages`, {
      method: 'POST',
      authenticated: true,
      body: {
        content: payload.content,
        clientMessageId: payload.clientMessageId,
        ...(payload.messageType ? { messageType: payload.messageType } : {}),
        ...(payload.mediaUrl ? { mediaUrl: payload.mediaUrl } : {}),
        ...(typeof payload.latitude === 'number' ? { latitude: payload.latitude } : {}),
        ...(typeof payload.longitude === 'number' ? { longitude: payload.longitude } : {}),
        ...(typeof payload.locationAccuracy === 'number'
          ? { locationAccuracy: payload.locationAccuracy }
          : {}),
        ...(payload.placeLabel ? { placeLabel: payload.placeLabel } : {}),
      },
    });
  },

  async markRoomAsRead(
    roomId: string,
    upToSeq?: number
  ): Promise<RoomChatReadAck> {
    return apiRequest<RoomChatReadAck>(`/rooms/${roomId}/messages/read`, {
      method: 'POST',
      authenticated: true,
      body: upToSeq != null ? { upToSeq } : {},
    });
  },

  async getRoomMembers(roomId: string): Promise<RoomMember[]> {
    const raw = await apiRequest<BackendRoomMemberDto[]>(
      `/rooms/${roomId}/members`,
      {
        method: 'GET',
        authenticated: true,
      }
    );
    return (raw ?? []).map(mapRoomMemberDto);
  },
};
