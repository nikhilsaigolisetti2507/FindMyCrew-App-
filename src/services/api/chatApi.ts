import {
  ChatRoomSummary,
  RoomChatClearResult,
  RoomChatDeleteResult,
  RoomChatDeliveryAck,
  RoomChatHistoryResponse,
  RoomChatMessage,
  RoomChatReadAck,
  RoomMember,
  RoomMessageDeleteScope,
  RoomMessageInfo,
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
        ...(payload.thumbnailUrl ? { thumbnailUrl: payload.thumbnailUrl } : {}),
        ...(typeof payload.mediaWidth === 'number' ? { mediaWidth: payload.mediaWidth } : {}),
        ...(typeof payload.mediaHeight === 'number' ? { mediaHeight: payload.mediaHeight } : {}),
        ...(typeof payload.mediaSizeBytes === 'number'
          ? { mediaSizeBytes: payload.mediaSizeBytes }
          : {}),
        ...(typeof payload.latitude === 'number' ? { latitude: payload.latitude } : {}),
        ...(typeof payload.longitude === 'number' ? { longitude: payload.longitude } : {}),
        ...(typeof payload.locationAccuracy === 'number'
          ? { locationAccuracy: payload.locationAccuracy }
          : {}),
        ...(payload.placeLabel ? { placeLabel: payload.placeLabel } : {}),
        ...(payload.replyToMessageId ? { replyToMessageId: payload.replyToMessageId } : {}),
      },
    });
  },

  async clearRoomChat(roomId: string): Promise<RoomChatClearResult> {
    return apiRequest<RoomChatClearResult>(`/rooms/${roomId}/messages`, {
      method: 'DELETE',
      authenticated: true,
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

  async markRoomAsDelivered(
    roomId: string,
    upToSeq?: number
  ): Promise<RoomChatDeliveryAck> {
    return apiRequest<RoomChatDeliveryAck>(
      `/rooms/${roomId}/messages/delivered`,
      {
        method: 'POST',
        authenticated: true,
        body: upToSeq != null ? { upToSeq } : {},
      }
    );
  },

  async getMessageInfo(
    roomId: string,
    messageId: string
  ): Promise<RoomMessageInfo> {
    return apiRequest<RoomMessageInfo>(
      `/rooms/${roomId}/messages/${messageId}/info`,
      {
        method: 'GET',
        authenticated: true,
      }
    );
  },

  async deleteMessage(
    roomId: string,
    messageId: string,
    scope: RoomMessageDeleteScope
  ): Promise<RoomChatDeleteResult> {
    return apiRequest<RoomChatDeleteResult>(
      `/rooms/${roomId}/messages/${messageId}?scope=${encodeURIComponent(scope)}`,
      {
        method: 'DELETE',
        authenticated: true,
      }
    );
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
