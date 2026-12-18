import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ChatMessageDeliveryStatus,
  ChatRoomSummary,
  RoomChatEvent,
  RoomChatMessage,
  RoomChatMessageReply,
  RoomMessageDeleteScope,
  RoomMessageInfo,
  WebSocketConnectionState,
} from '../types';
import {
  ApiRequestError,
  chatApiService,
  chatStateStorage,
  locationWebSocketClient,
  RoomReadingPosition,
  smartNotificationService,
} from '../services';
import { useAuth } from './AuthContext';
import { useCrew } from './CrewContext';
import { useOptionalLocationContext } from './LocationContext';

export type ChatConnectionNotice =
  | 'OFFLINE'
  | 'CONNECTING'
  | 'RECONNECTING'
  | 'CONNECTED'
  | 'FAILED'
  | null;

export interface ChatErrorDetails {
  title: string;
  message: string;
  isAuthError: boolean;
}

interface RoomPaginationState {
  hasMore: boolean;
  nextCursorSeq: number | null;
}

export interface SendChatAttachmentOptions {
  messageType?: 'TEXT' | 'IMAGE' | 'LOCATION_PIN' | 'DESTINATION';
  mediaUrl?: string;
  thumbnailUrl?: string;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  mediaSizeBytes?: number | null;
  latitude?: number;
  longitude?: number;
  locationAccuracy?: number | null;
  placeLabel?: string;
  replyToMessageId?: string;
  replyTo?: RoomChatMessageReply | null;
}

interface ChatContextValue {
  chatRooms: ChatRoomSummary[];
  messagesByRoomId: Record<string, RoomChatMessage[]>;
  paginationByRoomId: Record<string, RoomPaginationState>;
  readingPositionByRoomId: Record<string, RoomReadingPosition>;
  isLoadingRooms: boolean;
  roomsError: Error | null;
  roomsErrorDetails: ChatErrorDetails | null;
  isLoadingMessagesByRoomId: Record<string, boolean>;
  isLoadingMoreByRoomId: Record<string, boolean>;
  messagesErrorByRoomId: Record<string, string | null>;
  totalUnreadCount: number;
  activeChatRoomId: string | null;
  wsState: WebSocketConnectionState;
  wsRetryAttempt: number;
  wsMaxRetries: number;
  isNetworkConnected: boolean;
  connectionNotice: ChatConnectionNotice;
  refreshChatRooms: () => Promise<void>;
  loadRoomMessages: (
    roomId: string,
    options?: { silent?: boolean }
  ) => Promise<void>;
  loadOlderMessages: (roomId: string) => Promise<boolean>;
  sendRoomMessage: (
    roomId: string,
    content: string,
    attachment?: SendChatAttachmentOptions
  ) => Promise<RoomChatMessage | null>;
  retryFailedMessage: (roomId: string, clientMessageId: string) => Promise<void>;
  retryWebSocketConnection: () => Promise<void>;
  markRoomRead: (roomId: string, upToSeq?: number) => Promise<void>;
  deleteRoomMessage: (
    roomId: string,
    messageId: string,
    scope: RoomMessageDeleteScope
  ) => Promise<void>;
  clearRoomChat: (roomId: string) => Promise<void>;
  getRoomMessageInfo: (
    roomId: string,
    messageId: string
  ) => Promise<RoomMessageInfo>;
  subscribeRoomChatEvents: (
    roomId: string,
    listener: (event: RoomChatEvent) => void
  ) => () => void;
  setActiveChatRoomId: (roomId: string | null) => void;
  saveRoomReadingPosition: (
    roomId: string,
    pos: {
      lastVisibleMessageId: string | null;
      lastVisibleMessageSeq: number | null;
      scrollOffset: number;
      atBottom: boolean;
    }
  ) => void;
  enterChatScreen: () => void;
  leaveChatScreen: () => void;
}

const DEFAULT_CHAT_CONTEXT: ChatContextValue = {
  chatRooms: [],
  messagesByRoomId: {},
  paginationByRoomId: {},
  readingPositionByRoomId: {},
  isLoadingRooms: false,
  roomsError: null,
  roomsErrorDetails: null,
  isLoadingMessagesByRoomId: {},
  isLoadingMoreByRoomId: {},
  messagesErrorByRoomId: {},
  totalUnreadCount: 0,
  activeChatRoomId: null,
  wsState: 'DISCONNECTED',
  wsRetryAttempt: 0,
  wsMaxRetries: 6,
  isNetworkConnected: true,
  connectionNotice: null,
  refreshChatRooms: async () => undefined,
  loadRoomMessages: async () => undefined,
  loadOlderMessages: async () => false,
  sendRoomMessage: async () => null,
  retryFailedMessage: async () => undefined,
  retryWebSocketConnection: async () => undefined,
  markRoomRead: async () => undefined,
  deleteRoomMessage: async () => undefined,
  clearRoomChat: async () => undefined,
  getRoomMessageInfo: async () => {
    throw new Error('ChatProvider is not mounted.');
  },
  subscribeRoomChatEvents: () => () => undefined,
  setActiveChatRoomId: () => undefined,
  saveRoomReadingPosition: () => undefined,
  enterChatScreen: () => undefined,
  leaveChatScreen: () => undefined,
};

const ChatContext = createContext<ChatContextValue | undefined>(undefined);

const STATUS_RANK: Record<ChatMessageDeliveryStatus, number> = {
  FAILED: 0,
  SENDING: 1,
  SENT: 2,
  DELIVERED: 3,
  READ: 4,
};

function pickHigherDeliveryStatus(
  a: ChatMessageDeliveryStatus,
  b: ChatMessageDeliveryStatus
): ChatMessageDeliveryStatus {
  return STATUS_RANK[b] >= STATUS_RANK[a] ? b : a;
}

export function formatChatError(
  err: unknown,
  isNetworkConnected: boolean,
  fallbackMessage = 'Unable to load group chats. Tap Retry to try again.'
): ChatErrorDetails {
  if (!isNetworkConnected) {
    return {
      title: 'Offline',
      message: "You're offline. Check your internet connection.",
      isAuthError: false,
    };
  }

  if (err instanceof ApiRequestError) {
    switch (err.errorType) {
      case 'TOKEN_EXPIRED':
      case 'TOKEN_REVOKED':
      case 'INVALID_TOKEN':
      case 'UNAUTHORIZED':
        return {
          title: 'Session Expired',
          message: 'Your session has expired. Please sign in again.',
          isAuthError: true,
        };
      case 'BACKEND_UNAVAILABLE':
      case 'TUNNEL_UNAVAILABLE':
      case 'DATABASE_UNAVAILABLE':
      case 'TIMEOUT':
        return {
          title: 'Server Unavailable',
          message: 'Unable to connect to the server.',
          isAuthError: false,
        };
      case 'FORBIDDEN':
        return {
          title: 'Access Restricted',
          message:
            err.message ||
            'You do not have permission to access this group conversation.',
          isAuthError: false,
        };
      case 'NOT_FOUND':
        return {
          title: 'Room Not Found',
          message: err.message || 'This crew room could not be found.',
          isAuthError: false,
        };
      case 'INTERNAL_ERROR':
        return {
          title: 'Temporary Server Error',
          message:
            'The chat server encountered an error. Tap Retry to try again.',
          isAuthError: false,
        };
      default:
        return {
          title: 'Chat Sync Error',
          message: err.message || fallbackMessage,
          isAuthError: false,
        };
    }
  }

  if (err instanceof Error) {
    const raw = err.message || '';
    const lower = raw.toLowerCase();
    if (
      lower.includes('network request failed') ||
      lower.includes('failed to fetch') ||
      lower.includes('timed out')
    ) {
      return {
        title: 'Server Unavailable',
        message: 'Unable to connect to the server.',
        isAuthError: false,
      };
    }
    if (lower.includes('offline') || lower.includes('no network connection')) {
      return {
        title: 'Offline',
        message: "You're offline. Check your internet connection.",
        isAuthError: false,
      };
    }
    if (
      lower.includes('an unexpected error occurred') ||
      lower.includes('internal server error') ||
      lower.includes('server internal error')
    ) {
      return {
        title: 'Temporary Server Error',
        message:
          'The chat server encountered an error. Tap Retry to try again.',
        isAuthError: false,
      };
    }
    return {
      title: 'Chat Sync Error',
      message: raw || fallbackMessage,
      isAuthError: false,
    };
  }

  return {
    title: 'Chat Sync Error',
    message: fallbackMessage,
    isAuthError: false,
  };
}

export function mergeChatMessages(
  existing: RoomChatMessage[],
  incoming: RoomChatMessage[]
): RoomChatMessage[] {
  const result = [...existing];

  incoming.forEach((nextMsg) => {
    const idx = result.findIndex(
      (item) =>
        item.id === nextMsg.id ||
        (nextMsg.messageSeq > 0 &&
          item.messageSeq > 0 &&
          item.messageSeq === nextMsg.messageSeq) ||
        (Boolean(item.clientMessageId) &&
          Boolean(nextMsg.clientMessageId) &&
          item.clientMessageId === nextMsg.clientMessageId)
    );

    if (idx >= 0) {
      const current = result[idx];
      const mergedStatus =
        nextMsg.messageSeq > 0
          ? current.messageSeq > 0
            ? pickHigherDeliveryStatus(
                current.deliveryStatus,
                nextMsg.deliveryStatus
              )
            : nextMsg.deliveryStatus
          : nextMsg.deliveryStatus;

      const isDeletedForEveryone =
        Boolean(nextMsg.deletedForEveryone) ||
        Boolean(current.deletedForEveryone);

      result[idx] = {
        ...current,
        ...nextMsg,
        deliveryStatus: mergedStatus,
        ...(isDeletedForEveryone
          ? {
              deletedForEveryone: true,
              deletedAt: nextMsg.deletedAt ?? current.deletedAt ?? null,
              messageType: 'TEXT' as const,
              content: 'This message was deleted',
              mediaUrl: null,
              thumbnailUrl: null,
              mediaWidth: null,
              mediaHeight: null,
              mediaSizeBytes: null,
              latitude: null,
              longitude: null,
              locationAccuracy: null,
              placeLabel: null,
            }
          : {}),
      };
    } else {
      result.push(nextMsg);
    }
  });

  result.sort((a, b) => {
    const aConfirmed = a.messageSeq > 0;
    const bConfirmed = b.messageSeq > 0;
    if (aConfirmed && bConfirmed && a.messageSeq !== b.messageSeq) {
      return a.messageSeq - b.messageSeq;
    }
    if (aConfirmed !== bConfirmed) {
      return aConfirmed ? -1 : 1;
    }
    const ta = new Date(a.createdAt).getTime();
    const tb = new Date(b.createdAt).getTime();
    if (ta !== tb) {
      return ta - tb;
    }
    return a.id.localeCompare(b.id);
  });

  return result;
}

function sortChatRoomSummaries(list: ChatRoomSummary[]): ChatRoomSummary[] {
  return [...list].sort((a, b) => {
    const ta = new Date(a.latestActivityAt).getTime();
    const tb = new Date(b.latestActivityAt).getTime();
    if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) {
      return tb - ta;
    }
    return a.roomName.localeCompare(b.roomName);
  });
}

export const ChatProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, isAuthenticated } = useAuth();
  const { rooms, refreshRooms } = useCrew();
  const locationCtx = useOptionalLocationContext();
  const isNetworkConnected = locationCtx?.isNetworkConnected ?? true;

  const [chatRooms, setChatRooms] = useState<ChatRoomSummary[]>([]);
  const [messagesByRoomId, setMessagesByRoomId] = useState<
    Record<string, RoomChatMessage[]>
  >({});
  const [paginationByRoomId, setPaginationByRoomId] = useState<
    Record<string, RoomPaginationState>
  >({});
  const [readingPositionByRoomId, setReadingPositionByRoomId] = useState<
    Record<string, RoomReadingPosition>
  >({});
  const [isLoadingRooms, setIsLoadingRooms] = useState(false);
  const [roomsError, setRoomsError] = useState<Error | null>(null);
  const [roomsErrorDetails, setRoomsErrorDetails] =
    useState<ChatErrorDetails | null>(null);
  const [isLoadingMessagesByRoomId, setIsLoadingMessagesByRoomId] = useState<
    Record<string, boolean>
  >({});
  const [isLoadingMoreByRoomId, setIsLoadingMoreByRoomId] = useState<
    Record<string, boolean>
  >({});
  const [messagesErrorByRoomId, setMessagesErrorByRoomId] = useState<
    Record<string, string | null>
  >({});
  const [activeChatRoomId, setActiveChatRoomIdState] = useState<string | null>(
    null
  );
  const [wsState, setWsState] = useState<WebSocketConnectionState>('DISCONNECTED');
  const [wsRetryAttempt, setWsRetryAttempt] = useState(0);
  const [wsMaxRetries, setWsMaxRetries] = useState(
    () => locationWebSocketClient.getMaxRetryAttempts?.() ?? 6
  );
  const [connectionNotice, setConnectionNotice] =
    useState<ChatConnectionNotice>(null);

  const isMountedRef = useRef(true);
  const activeChatRoomIdRef = useRef<string | null>(null);
  const chatSurfaceCountRef = useRef(0);
  const paginationRef = useRef(paginationByRoomId);
  paginationRef.current = paginationByRoomId;
  const messagesRef = useRef(messagesByRoomId);
  messagesRef.current = messagesByRoomId;
  const readingPositionRef = useRef(readingPositionByRoomId);
  readingPositionRef.current = readingPositionByRoomId;
  const threadPersistTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );
  const userRef = useRef(user);
  userRef.current = user;
  const isAuthenticatedRef = useRef(isAuthenticated);
  isAuthenticatedRef.current = isAuthenticated;
  const chatRoomsRef = useRef<ChatRoomSummary[]>(chatRooms);
  chatRoomsRef.current = chatRooms;
  const isNetworkConnectedRef = useRef(isNetworkConnected);
  isNetworkConnectedRef.current = isNetworkConnected;
  const wsStateRef = useRef(wsState);
  wsStateRef.current = wsState;
  const previousNetworkRef = useRef<boolean>(isNetworkConnected);
  const previousWsStateRef = useRef<WebSocketConnectionState>('DISCONNECTED');
  const previousCrewRoomIdsKeyRef = useRef<string>('');
  const connectedBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const inFlightRefreshRoomsRef = useRef<Promise<void> | null>(null);
  const inFlightLoadMessagesRef = useRef<Map<string, Promise<void>>>(new Map());
  const inFlightLoadMoreRef = useRef<Map<string, Promise<boolean>>>(new Map());
  const pendingClientAcksRef = useRef<
    Map<
      string,
      {
        timer: ReturnType<typeof setTimeout>;
        resolve: (msg: RoomChatMessage) => void;
      }
    >
  >(new Map());
  const chatUnsubByRoomRef = useRef<Map<string, () => void>>(new Map());
  const hiddenMessageIdsRef = useRef<Set<string>>(new Set());
  const roomEventListenersRef = useRef<
    Map<string, Set<(event: RoomChatEvent) => void>>
  >(new Map());

  const clearConnectedBannerTimer = useCallback(() => {
    if (connectedBannerTimerRef.current) {
      clearTimeout(connectedBannerTimerRef.current);
      connectedBannerTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearConnectedBannerTimer();
      threadPersistTimersRef.current.forEach((timer) => clearTimeout(timer));
      threadPersistTimersRef.current.clear();
      pendingClientAcksRef.current.forEach((entry) => {
        clearTimeout(entry.timer);
      });
      pendingClientAcksRef.current.clear();
      chatUnsubByRoomRef.current.forEach((unsub) => unsub());
      chatUnsubByRoomRef.current.clear();
    };
  }, [clearConnectedBannerTimer]);

  const schedulePersistThread = useCallback((roomId: string) => {
    const uid = userRef.current?.id;
    if (!uid || !roomId) return;
    const prevTimer = threadPersistTimersRef.current.get(roomId);
    if (prevTimer) {
      clearTimeout(prevTimer);
    }
    const timer = setTimeout(() => {
      threadPersistTimersRef.current.delete(roomId);
      const latestUid = userRef.current?.id;
      if (!latestUid) return;
      const roomMsgs = messagesRef.current[roomId] ?? [];
      const roomPage = paginationRef.current[roomId] ?? {
        hasMore: false,
        nextCursorSeq: null,
      };
      chatStateStorage
        .saveRoomThreadCache(latestUid, roomId, {
          messages: roomMsgs,
          hasMore: roomPage.hasMore,
          nextCursorSeq: roomPage.nextCursorSeq,
          updatedAt: new Date().toISOString(),
        })
        .catch(() => undefined);
    }, 180);
    threadPersistTimersRef.current.set(roomId, timer);
  }, []);

  const saveRoomReadingPosition = useCallback(
    (
      roomId: string,
      pos: {
        lastVisibleMessageId: string | null;
        lastVisibleMessageSeq: number | null;
        scrollOffset: number;
        atBottom: boolean;
      }
    ) => {
      if (!roomId) return;
      const fullPos: RoomReadingPosition = {
        roomId,
        lastVisibleMessageId: pos.lastVisibleMessageId,
        lastVisibleMessageSeq: pos.lastVisibleMessageSeq,
        scrollOffset: Math.max(0, Math.round(pos.scrollOffset)),
        atBottom: Boolean(pos.atBottom),
        updatedAt: new Date().toISOString(),
      };
      readingPositionRef.current = {
        ...readingPositionRef.current,
        [roomId]: fullPos,
      };
      setReadingPositionByRoomId((prev) => ({
        ...prev,
        [roomId]: fullPos,
      }));
      const uid = userRef.current?.id;
      if (uid) {
        chatStateStorage
          .saveReadingPosition(uid, roomId, fullPos)
          .catch(() => undefined);
      }
    },
    []
  );

  const setActiveChatRoomId = useCallback((roomId: string | null) => {
    activeChatRoomIdRef.current = roomId;
    smartNotificationService?.setActiveChatRoomId?.(roomId);
    setActiveChatRoomIdState(roomId);
  }, []);

  const refreshChatRooms = useCallback(async () => {
    if (!isAuthenticated || !userRef.current) {
      if (isMountedRef.current) {
        setChatRooms([]);
        setRoomsError(null);
        setRoomsErrorDetails(null);
      }
      return;
    }

    if (inFlightRefreshRoomsRef.current) {
      return inFlightRefreshRoomsRef.current;
    }

    const task = (async () => {
      if (isMountedRef.current) {
        setIsLoadingRooms(true);
      }

      try {
        const summaries = await chatApiService.getChatRooms();
        if (!isMountedRef.current) return;
        setChatRooms(sortChatRoomSummaries(summaries));
        setRoomsError(null);
        setRoomsErrorDetails(null);
      } catch (err) {
        if (!isMountedRef.current) return;
        const details = formatChatError(
          err,
          isNetworkConnectedRef.current,
          'Unable to load group chats.'
        );
        setRoomsError(new Error(details.message));
        setRoomsErrorDetails(details);
      } finally {
        if (isMountedRef.current) {
          setIsLoadingRooms(false);
        }
      }
    })().finally(() => {
      inFlightRefreshRoomsRef.current = null;
    });

    inFlightRefreshRoomsRef.current = task;
    return task;
  }, [isAuthenticated]);

  const markRoomRead = useCallback(
    async (roomId: string, upToSeq?: number): Promise<void> => {
      if (!isAuthenticated || !userRef.current) return;

      setChatRooms((prev) =>
        prev.map((summary) =>
          summary.roomId === roomId
            ? {
                ...summary,
                unreadCount: 0,
                lastReadSeq:
                  upToSeq != null
                    ? Math.max(summary.lastReadSeq, upToSeq)
                    : Math.max(
                        summary.lastReadSeq,
                        summary.lastMessage?.messageSeq ?? 0
                      ),
              }
            : summary
        )
      );

      try {
        const ack = await chatApiService.markRoomAsRead(roomId, upToSeq);
        if (!isMountedRef.current) return;
        setChatRooms((prev) =>
          prev.map((summary) =>
            summary.roomId === roomId
              ? {
                  ...summary,
                  unreadCount: ack.unreadCount,
                  lastReadSeq: Math.max(summary.lastReadSeq, ack.lastReadSeq),
                }
              : summary
          )
        );
      } catch {
        // Fallback STOMP read notification if connected
        locationWebSocketClient.publishChatRead?.(roomId, upToSeq);
      }
    },
    [isAuthenticated]
  );

  const loadRoomMessages = useCallback(
    async (roomId: string, options: { silent?: boolean } = {}) => {
      if (!isAuthenticated || !userRef.current) return;

      const existing = inFlightLoadMessagesRef.current.get(roomId);
      if (existing) {
        return existing;
      }

      const hasCached = (messagesRef.current[roomId]?.length ?? 0) > 0;
      const silentMode = Boolean(options.silent) || hasCached;

      const task = (async () => {
        if (!silentMode && isMountedRef.current) {
          setIsLoadingMessagesByRoomId((prev) => ({ ...prev, [roomId]: true }));
          setMessagesErrorByRoomId((prev) => ({ ...prev, [roomId]: null }));
        }

        try {
          const history = await chatApiService.getRoomMessages(roomId, {
            limit: 35,
          });
          if (!isMountedRef.current) return;

          const visibleIncoming = history.messages.filter(
            (m) => !hiddenMessageIdsRef.current.has(m.id)
          );
          const mergedRoomMsgs = mergeChatMessages(
            (messagesRef.current[roomId] ?? []).filter(
              (m) => !hiddenMessageIdsRef.current.has(m.id)
            ),
            visibleIncoming
          );
          messagesRef.current = {
            ...messagesRef.current,
            [roomId]: mergedRoomMsgs,
          };
          setMessagesByRoomId((prev) => ({
            ...prev,
            [roomId]: mergeChatMessages(
              (prev[roomId] ?? []).filter(
                (m) => !hiddenMessageIdsRef.current.has(m.id)
              ),
              visibleIncoming
            ),
          }));
          setPaginationByRoomId((prev) => {
            const existingPage = prev[roomId];
            // If user already paginated older messages in this room, keep their earlier cursor so older pages aren't lost
            const earliestLoadedSeq = mergedRoomMsgs.find((m) => m.messageSeq > 0)?.messageSeq ?? null;
            const keepOlderCursor =
              existingPage &&
              existingPage.nextCursorSeq != null &&
              earliestLoadedSeq != null &&
              history.nextCursorSeq != null &&
              existingPage.nextCursorSeq <= history.nextCursorSeq;
            return {
              ...prev,
              [roomId]: keepOlderCursor
                ? existingPage
                : {
                    hasMore: history.hasMore,
                    nextCursorSeq: history.nextCursorSeq,
                  },
            };
          });
          schedulePersistThread(roomId);
          setMessagesErrorByRoomId((prev) => ({ ...prev, [roomId]: null }));
          setChatRooms((prev) =>
            prev.map((summary) =>
              summary.roomId === roomId
                ? {
                    ...summary,
                    unreadCount: history.unreadCount,
                    lastReadSeq: Math.max(
                      summary.lastReadSeq,
                      history.lastReadSeq
                    ),
                  }
                : summary
            )
          );

          if (activeChatRoomIdRef.current === roomId && history.unreadCount > 0) {
            const highestSeq = history.messages.reduce(
              (max, m) => (m.messageSeq > max ? m.messageSeq : max),
              0
            );
            if (highestSeq > 0) {
              markRoomRead(roomId, highestSeq).catch(() => undefined);
            }
          }
        } catch (err) {
          if (!isMountedRef.current) return;
          const details = formatChatError(
            err,
            isNetworkConnectedRef.current,
            'Unable to load conversation history.'
          );
          setMessagesErrorByRoomId((prev) => ({
            ...prev,
            [roomId]: details.message,
          }));
        } finally {
          if (!silentMode && isMountedRef.current) {
            setIsLoadingMessagesByRoomId((prev) => ({
              ...prev,
              [roomId]: false,
            }));
          }
        }
      })().finally(() => {
        inFlightLoadMessagesRef.current.delete(roomId);
      });

      inFlightLoadMessagesRef.current.set(roomId, task);
      return task;
    },
    [isAuthenticated, markRoomRead, schedulePersistThread]
  );

  const loadOlderMessages = useCallback(
    async (roomId: string): Promise<boolean> => {
      if (!isAuthenticated || !userRef.current) return false;

      const existing = inFlightLoadMoreRef.current.get(roomId);
      if (existing) {
        return existing;
      }

      const pageState = paginationRef.current[roomId];
      if (!pageState || !pageState.hasMore || pageState.nextCursorSeq == null) {
        return false;
      }

      const task = (async () => {
        if (isMountedRef.current) {
          setIsLoadingMoreByRoomId((prev) => ({ ...prev, [roomId]: true }));
        }

        try {
          const older = await chatApiService.getRoomMessages(roomId, {
            beforeSeq: pageState.nextCursorSeq,
            limit: 35,
          });
          if (!isMountedRef.current) return false;

          setMessagesByRoomId((prev) => ({
            ...prev,
            [roomId]: mergeChatMessages(prev[roomId] ?? [], older.messages),
          }));
          setPaginationByRoomId((prev) => ({
            ...prev,
            [roomId]: {
              hasMore: older.hasMore,
              nextCursorSeq: older.nextCursorSeq,
            },
          }));
          schedulePersistThread(roomId);
          setMessagesErrorByRoomId((prev) => ({ ...prev, [roomId]: null }));
          return older.messages.length > 0;
        } catch (err) {
          if (isMountedRef.current) {
            const details = formatChatError(
              err,
              isNetworkConnectedRef.current,
              'Unable to load older messages.'
            );
            setMessagesErrorByRoomId((prev) => ({
              ...prev,
              [roomId]: details.message,
            }));
          }
          return false;
        } finally {
          if (isMountedRef.current) {
            setIsLoadingMoreByRoomId((prev) => ({ ...prev, [roomId]: false }));
          }
        }
      })().finally(() => {
        inFlightLoadMoreRef.current.delete(roomId);
      });

      inFlightLoadMoreRef.current.set(roomId, task);
      return task;
    },
    [isAuthenticated]
  );

  const handleRoomChatEvent = useCallback(
    (event: RoomChatEvent) => {
      if (!isMountedRef.current || !event?.roomId) return;
      const roomId = event.roomId;
      const currentUserId = userRef.current?.id;

      const roomListeners = roomEventListenersRef.current.get(roomId);
      if (roomListeners && roomListeners.size > 0) {
        roomListeners.forEach((listener) => {
          try {
            listener(event);
          } catch {
            // Listener error should not break shared room event handling
          }
        });
      }

      if (event.eventType === 'MESSAGE_CREATED' && event.message) {
        const incoming = event.message;
        if (incoming.clientMessageId) {
          const pending = pendingClientAcksRef.current.get(
            incoming.clientMessageId
          );
          if (pending) {
            clearTimeout(pending.timer);
            pendingClientAcksRef.current.delete(incoming.clientMessageId);
            pending.resolve(incoming);
          }
        }

        if (!hiddenMessageIdsRef.current.has(incoming.id)) {
          setMessagesByRoomId((prev) => ({
            ...prev,
            [roomId]: mergeChatMessages(prev[roomId] ?? [], [incoming]),
          }));
          schedulePersistThread(roomId);
        }

        const isViewingRoom = activeChatRoomIdRef.current === roomId;
        const isOwnMessage = incoming.senderId === currentUserId;

        if (isViewingRoom || isOwnMessage) {
          smartNotificationService?.markMessageNotified?.(incoming.id);
        }

        if (!isOwnMessage && incoming.messageSeq > 0) {
          if (isViewingRoom) {
            markRoomRead(roomId, incoming.messageSeq).catch(() => undefined);
          } else {
            // App/background received message over WebSocket: mark DELIVERED only, never SEEN
            locationWebSocketClient.publishChatDelivered?.(
              roomId,
              incoming.messageSeq
            );
          }
        }

        const matchedExistingSummary = chatRoomsRef.current.some(
          (s) => s.roomId === roomId
        );
        setChatRooms((prev) => {
          const next = prev.map((summary) => {
            if (summary.roomId !== roomId) return summary;
            const prevSeq = summary.lastMessage?.messageSeq ?? 0;
            const isNewer =
              incoming.messageSeq >= prevSeq &&
              !hiddenMessageIdsRef.current.has(incoming.id);
            return {
              ...summary,
              lastMessage: isNewer ? incoming : summary.lastMessage,
              latestActivityAt: isNewer
                ? incoming.createdAt
                : summary.latestActivityAt,
              unreadCount:
                isViewingRoom || isOwnMessage
                  ? 0
                  : Math.max(0, summary.unreadCount) + 1,
              lastReadSeq:
                isViewingRoom || isOwnMessage
                  ? Math.max(summary.lastReadSeq, incoming.messageSeq)
                  : summary.lastReadSeq,
            };
          });
          return sortChatRoomSummaries(next);
        });

        if (!matchedExistingSummary) {
          refreshChatRooms().catch(() => undefined);
        }
        return;
      }

      if (event.eventType === 'DELIVERY_RECEIPT' && event.deliveryAck) {
        const ack = event.deliveryAck;
        const deliveredIdSet = new Set(ack.deliveredMessageIds ?? []);
        setMessagesByRoomId((prev) => {
          const current = prev[roomId];
          if (!current || current.length === 0) return prev;
          let changed = false;
          const updated = current.map((msg) => {
            const seqMatch =
              ack.deliveredUpToSeq > 0 &&
              msg.messageSeq > 0 &&
              msg.messageSeq <= ack.deliveredUpToSeq;
            const idMatch = deliveredIdSet.has(msg.id);
            if (
              msg.senderId === currentUserId &&
              msg.senderId !== ack.userId &&
              msg.deliveryStatus === 'SENT' &&
              (seqMatch || idMatch)
            ) {
              changed = true;
              return { ...msg, deliveryStatus: 'DELIVERED' as const };
            }
            return msg;
          });
          return changed ? { ...prev, [roomId]: updated } : prev;
        });

        setChatRooms((prev) =>
          prev.map((summary) => {
            if (summary.roomId !== roomId || !summary.lastMessage) {
              return summary;
            }
            const last = summary.lastMessage;
            const seqMatch =
              ack.deliveredUpToSeq > 0 &&
              last.messageSeq > 0 &&
              last.messageSeq <= ack.deliveredUpToSeq;
            if (
              last.senderId === currentUserId &&
              last.senderId !== ack.userId &&
              last.deliveryStatus === 'SENT' &&
              (seqMatch || deliveredIdSet.has(last.id))
            ) {
              return {
                ...summary,
                lastMessage: { ...last, deliveryStatus: 'DELIVERED' },
              };
            }
            return summary;
          })
        );
        return;
      }

      if (event.eventType === 'READ_RECEIPT' && event.readAck) {
        const ack = event.readAck;
        setMessagesByRoomId((prev) => {
          const current = prev[roomId];
          if (!current || current.length === 0) return prev;
          let changed = false;
          const updated = current.map((msg) => {
            if (
              msg.senderId === currentUserId &&
              msg.senderId !== ack.userId &&
              msg.messageSeq > 0 &&
              msg.messageSeq <= ack.lastReadSeq &&
              msg.deliveryStatus !== 'READ'
            ) {
              changed = true;
              return { ...msg, deliveryStatus: 'READ' as const };
            }
            return msg;
          });
          return changed ? { ...prev, [roomId]: updated } : prev;
        });

        setChatRooms((prev) =>
          prev.map((summary) => {
            if (summary.roomId !== roomId) return summary;
            let updatedLast = summary.lastMessage;
            if (
              updatedLast &&
              updatedLast.senderId === currentUserId &&
              updatedLast.senderId !== ack.userId &&
              updatedLast.messageSeq > 0 &&
              updatedLast.messageSeq <= ack.lastReadSeq &&
              updatedLast.deliveryStatus !== 'READ'
            ) {
              updatedLast = { ...updatedLast, deliveryStatus: 'READ' };
            }
            return ack.userId === currentUserId
              ? {
                  ...summary,
                  lastMessage: updatedLast,
                  unreadCount: ack.unreadCount,
                  lastReadSeq: Math.max(summary.lastReadSeq, ack.lastReadSeq),
                }
              : {
                  ...summary,
                  lastMessage: updatedLast,
                };
          })
        );
        return;
      }

      if (event.eventType === 'MESSAGE_DELETED' && event.messageDeleted) {
        const deleted = event.messageDeleted;
        const placeholderMessage = deleted.updatedMessage;
        setMessagesByRoomId((prev) => {
          const current = prev[roomId];
          if (!current || current.length === 0) return prev;
          let changed = false;
          const updated = current.map((msg) => {
            if (msg.id !== deleted.messageId) return msg;
            changed = true;
            return placeholderMessage
              ? {
                  ...msg,
                  ...placeholderMessage,
                  deletedForEveryone: true,
                  messageType: 'TEXT' as const,
                  content: 'This message was deleted',
                  mediaUrl: null,
                  latitude: null,
                  longitude: null,
                  locationAccuracy: null,
                  placeLabel: null,
                }
              : {
                  ...msg,
                  deletedForEveryone: true,
                  deletedAt: deleted.deletedAt,
                  messageType: 'TEXT' as const,
                  content: 'This message was deleted',
                  mediaUrl: null,
                  latitude: null,
                  longitude: null,
                  locationAccuracy: null,
                  placeLabel: null,
                };
          });
          return changed ? { ...prev, [roomId]: updated } : prev;
        });

        setChatRooms((prev) =>
          prev.map((summary) => {
            if (
              summary.roomId !== roomId ||
              !summary.lastMessage ||
              summary.lastMessage.id !== deleted.messageId
            ) {
              return summary;
            }
            const nextLast: RoomChatMessage = placeholderMessage
              ? {
                  ...summary.lastMessage,
                  ...placeholderMessage,
                  deletedForEveryone: true,
                  messageType: 'TEXT',
                  content: 'This message was deleted',
                  mediaUrl: null,
                  latitude: null,
                  longitude: null,
                  locationAccuracy: null,
                  placeLabel: null,
                }
              : {
                  ...summary.lastMessage,
                  deletedForEveryone: true,
                  deletedAt: deleted.deletedAt,
                  messageType: 'TEXT',
                  content: 'This message was deleted',
                  mediaUrl: null,
                  latitude: null,
                  longitude: null,
                  locationAccuracy: null,
                  placeLabel: null,
                };
            return {
              ...summary,
              lastMessage: nextLast,
            };
          })
        );
        return;
      }

      if (event.eventType === 'MEMBER_PRESENCE' && event.userId) {
        const nextOnline = Boolean(event.actorOnline);
        setChatRooms((prev) =>
          prev.map((summary) => {
            if (summary.roomId !== roomId) return summary;
            const currentCount = Math.max(0, summary.onlineMemberCount);
            const nextCount = nextOnline
              ? Math.min(Math.max(summary.memberCount, currentCount + 1), currentCount + 1)
              : Math.max(1, currentCount - 1);
            return nextCount === summary.onlineMemberCount
              ? summary
              : { ...summary, onlineMemberCount: nextCount };
          })
        );
        return;
      }

      if (
        event.eventType === 'ROOM_DELETED' ||
        (event.eventType === 'MEMBER_REMOVED' && event.userId === currentUserId)
      ) {
        setChatRooms((prev) => prev.filter((s) => s.roomId !== roomId));
        refreshRooms().catch(() => undefined);
        return;
      }

      if (
        event.eventType === 'MEMBER_REMOVED' ||
        event.eventType === 'MEMBER_LEFT_ROOM'
      ) {
        refreshChatRooms().catch(() => undefined);
      }
    },
    [markRoomRead, refreshChatRooms, refreshRooms]
  );

  const subscribeRoomChatEvents = useCallback(
    (roomId: string, listener: (event: RoomChatEvent) => void) => {
      if (!roomEventListenersRef.current.has(roomId)) {
        roomEventListenersRef.current.set(roomId, new Set());
      }
      const set = roomEventListenersRef.current.get(roomId)!;
      set.add(listener);
      return () => {
        const currentSet = roomEventListenersRef.current.get(roomId);
        if (!currentSet) return;
        currentSet.delete(listener);
        if (currentSet.size === 0) {
          roomEventListenersRef.current.delete(roomId);
        }
      };
    },
    []
  );

  const getRoomMessageInfo = useCallback(
    async (roomId: string, messageId: string): Promise<RoomMessageInfo> => {
      return chatApiService.getMessageInfo(roomId, messageId);
    },
    []
  );

  const deleteRoomMessage = useCallback(
    async (
      roomId: string,
      messageId: string,
      scope: RoomMessageDeleteScope
    ): Promise<void> => {
      const result = await chatApiService.deleteMessage(
        roomId,
        messageId,
        scope
      );
      if (!isMountedRef.current) return;

      if (scope === 'EVERYONE') {
        const updatedPlaceholder = result.updatedMessage;
        setMessagesByRoomId((prev) => {
          const list = prev[roomId];
          if (!list) return prev;
          return {
            ...prev,
            [roomId]: list.map((msg) => {
              if (msg.id !== messageId) return msg;
              return updatedPlaceholder
                ? {
                    ...msg,
                    ...updatedPlaceholder,
                    deletedForEveryone: true,
                    messageType: 'TEXT' as const,
                    content: 'This message was deleted',
                    mediaUrl: null,
                    latitude: null,
                    longitude: null,
                    locationAccuracy: null,
                    placeLabel: null,
                  }
                : {
                    ...msg,
                    deletedForEveryone: true,
                    deletedAt: result.deletedAt,
                    messageType: 'TEXT' as const,
                    content: 'This message was deleted',
                    mediaUrl: null,
                    latitude: null,
                    longitude: null,
                    locationAccuracy: null,
                    placeLabel: null,
                  };
            }),
          };
        });

        setChatRooms((prev) =>
          prev.map((summary) => {
            if (
              summary.roomId !== roomId ||
              summary.lastMessage?.id !== messageId
            ) {
              return summary;
            }
            return {
              ...summary,
              lastMessage: updatedPlaceholder ?? {
                ...summary.lastMessage,
                deletedForEveryone: true,
                deletedAt: result.deletedAt,
                messageType: 'TEXT',
                content: 'This message was deleted',
                mediaUrl: null,
                latitude: null,
                longitude: null,
                locationAccuracy: null,
                placeLabel: null,
              },
            };
          })
        );
        schedulePersistThread(roomId);
        return;
      }

      // Delete for me: hide locally immediately & refresh room summaries
      hiddenMessageIdsRef.current.add(messageId);
      let nextLastMessage: RoomChatMessage | null = null;
      setMessagesByRoomId((prev) => {
        const list = prev[roomId] ?? [];
        const filtered = list.filter((m) => m.id !== messageId);
        nextLastMessage =
          filtered.length > 0 ? filtered[filtered.length - 1] : null;
        return {
          ...prev,
          [roomId]: filtered,
        };
      });
      setChatRooms((prev) =>
        prev.map((summary) =>
          summary.roomId === roomId && summary.lastMessage?.id === messageId
            ? {
                ...summary,
                lastMessage: nextLastMessage,
              }
            : summary
        )
      );
      schedulePersistThread(roomId);
      refreshChatRooms().catch(() => undefined);
    },
    [refreshChatRooms, schedulePersistThread]
  );

  const clearRoomChat = useCallback(
    async (roomId: string): Promise<void> => {
      await chatApiService.clearRoomChat(roomId);
      if (!isMountedRef.current) return;

      setMessagesByRoomId((prev) => ({
        ...prev,
        [roomId]: [],
      }));
      setPaginationByRoomId((prev) => ({
        ...prev,
        [roomId]: {
          hasMore: false,
          nextCursorSeq: null,
        },
      }));
      setReadingPositionByRoomId((prev) => {
        if (!prev[roomId]) return prev;
        const clone = { ...prev };
        delete clone[roomId];
        return clone;
      });
      if (userRef.current?.id) {
        chatStateStorage
          .clearRoomChatCache(userRef.current.id, roomId)
          .catch(() => undefined);
      }
      setChatRooms((prev) =>
        prev.map((summary) =>
          summary.roomId === roomId
            ? {
                ...summary,
                lastMessage: null,
                unreadCount: 0,
              }
            : summary
        )
      );
      refreshChatRooms().catch(() => undefined);
    },
    [refreshChatRooms]
  );

  const sendMessageWithClientId = useCallback(
    async (
      roomId: string,
      trimmed: string,
      clientMessageId: string,
      attachment?: SendChatAttachmentOptions
    ): Promise<RoomChatMessage | null> => {
      const currentUser = userRef.current;
      const msgType = attachment?.messageType ?? 'TEXT';
      const fallbackContent =
        msgType === 'IMAGE'
          ? 'Shared a photo'
          : msgType === 'DESTINATION'
          ? attachment?.placeLabel || 'Shared a destination'
          : msgType === 'LOCATION_PIN'
          ? attachment?.placeLabel || 'Shared a meetup pin'
          : '';
      const resolvedContent = trimmed || fallbackContent;
      if (!isAuthenticated || !currentUser || !resolvedContent) {
        return null;
      }

      const optimisticMsg: RoomChatMessage = {
        id: clientMessageId,
        roomId,
        senderId: currentUser.id,
        senderName: currentUser.fullName,
        senderUsername: currentUser.username,
        senderAvatarColor: currentUser.avatarColor,
        senderAvatarInitials: currentUser.avatarInitials,
        senderProfileImageUrl: currentUser.profileImageUrl ?? null,
        messageType: msgType,
        content: resolvedContent,
        messageSeq: 0,
        clientMessageId,
        deliveryStatus: 'SENDING',
        mediaUrl: attachment?.mediaUrl ?? null,
        thumbnailUrl: attachment?.thumbnailUrl ?? null,
        mediaWidth: attachment?.mediaWidth ?? null,
        mediaHeight: attachment?.mediaHeight ?? null,
        mediaSizeBytes: attachment?.mediaSizeBytes ?? null,
        latitude: attachment?.latitude ?? null,
        longitude: attachment?.longitude ?? null,
        locationAccuracy: attachment?.locationAccuracy ?? null,
        placeLabel: attachment?.placeLabel ?? null,
        replyTo: attachment?.replyTo ?? null,
        createdAt: new Date().toISOString(),
      };

      setMessagesByRoomId((prev) => ({
        ...prev,
        [roomId]: mergeChatMessages(prev[roomId] ?? [], [optimisticMsg]),
      }));

      const applyConfirmedMessage = (confirmed: RoomChatMessage) => {
        if (!isMountedRef.current) return;
        setMessagesByRoomId((prev) => ({
          ...prev,
          [roomId]: mergeChatMessages(prev[roomId] ?? [], [confirmed]),
        }));
        schedulePersistThread(roomId);
        setChatRooms((prev) => {
          const next = prev.map((summary) => {
            if (summary.roomId !== roomId) return summary;
            const prevSeq = summary.lastMessage?.messageSeq ?? 0;
            const isNewer = confirmed.messageSeq >= prevSeq;
            return {
              ...summary,
              lastMessage: isNewer ? confirmed : summary.lastMessage,
              latestActivityAt: isNewer
                ? confirmed.createdAt
                : summary.latestActivityAt,
              unreadCount: 0,
              lastReadSeq: Math.max(summary.lastReadSeq, confirmed.messageSeq),
            };
          });
          return sortChatRoomSummaries(next);
        });
      };

      const markLocalFailed = () => {
        if (!isMountedRef.current) return;
        setMessagesByRoomId((prev) => {
          const list = prev[roomId];
          if (!list) return prev;
          return {
            ...prev,
            [roomId]: list.map((m) =>
              m.clientMessageId === clientMessageId
                ? { ...m, deliveryStatus: 'FAILED' as const }
                : m
            ),
          };
        });
      };

      if (!isNetworkConnectedRef.current) {
        markLocalFailed();
        return null;
      }

      const outgoingPayload = {
        content: resolvedContent,
        clientMessageId,
        ...(msgType !== 'TEXT' ? { messageType: msgType } : {}),
        ...(attachment?.mediaUrl ? { mediaUrl: attachment.mediaUrl } : {}),
        ...(attachment?.thumbnailUrl ? { thumbnailUrl: attachment.thumbnailUrl } : {}),
        ...(typeof attachment?.mediaWidth === 'number'
          ? { mediaWidth: attachment.mediaWidth }
          : {}),
        ...(typeof attachment?.mediaHeight === 'number'
          ? { mediaHeight: attachment.mediaHeight }
          : {}),
        ...(typeof attachment?.mediaSizeBytes === 'number'
          ? { mediaSizeBytes: attachment.mediaSizeBytes }
          : {}),
        ...(typeof attachment?.latitude === 'number'
          ? { latitude: attachment.latitude }
          : {}),
        ...(typeof attachment?.longitude === 'number'
          ? { longitude: attachment.longitude }
          : {}),
        ...(typeof attachment?.locationAccuracy === 'number'
          ? { locationAccuracy: attachment.locationAccuracy }
          : {}),
        ...(attachment?.placeLabel ? { placeLabel: attachment.placeLabel } : {}),
        ...(attachment?.replyToMessageId
          ? { replyToMessageId: attachment.replyToMessageId }
          : {}),
      };

      const canPublishWs =
        Boolean(locationWebSocketClient.isConnected?.()) &&
        Boolean(locationWebSocketClient.publishChatMessage);

      if (canPublishWs) {
        const wsSent = locationWebSocketClient.publishChatMessage(
          roomId,
          outgoingPayload
        );

        if (wsSent) {
          const wsAck = await new Promise<RoomChatMessage | null>((resolve) => {
            const timer = setTimeout(() => {
              pendingClientAcksRef.current.delete(clientMessageId);
              resolve(null);
            }, 2600);
            pendingClientAcksRef.current.set(clientMessageId, {
              timer,
              resolve: (msg) => resolve(msg),
            });
          });

          if (wsAck) {
            return wsAck;
          }
        }
      }

      try {
        const persisted = await chatApiService.sendMessage(roomId, outgoingPayload);
        applyConfirmedMessage(persisted);
        return persisted;
      } catch {
        markLocalFailed();
        return null;
      }
    },
    [isAuthenticated]
  );

  const sendRoomMessage = useCallback(
    async (
      roomId: string,
      content: string,
      attachment?: SendChatAttachmentOptions
    ): Promise<RoomChatMessage | null> => {
      const trimmed = content.trim();
      const currentUser = userRef.current;
      const msgType = attachment?.messageType ?? 'TEXT';
      if (!currentUser) return null;
      if (msgType === 'TEXT' && !trimmed) return null;

      const compactUid = String(currentUser.id).replace(/[^A-Za-z0-9]/g, '').slice(0, 12);
      const clientMessageId = `cmsg-${compactUid}-${Date.now().toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 8)}`.slice(0, 64);
      return sendMessageWithClientId(roomId, trimmed, clientMessageId, attachment);
    },
    [sendMessageWithClientId]
  );

  const retryFailedMessage = useCallback(
    async (roomId: string, clientMessageId: string): Promise<void> => {
      const target = (messagesByRoomId[roomId] ?? []).find(
        (m) => m.clientMessageId === clientMessageId || m.id === clientMessageId
      );
      if (!target) return;
      const hasAttachment =
        target.messageType !== 'TEXT' || Boolean(target.replyTo?.messageId);
      const attachment: SendChatAttachmentOptions | undefined = hasAttachment
        ? {
            messageType:
              target.messageType === 'SYSTEM' ? 'TEXT' : target.messageType,
            mediaUrl: target.mediaUrl ?? undefined,
            thumbnailUrl: target.thumbnailUrl ?? undefined,
            mediaWidth: target.mediaWidth ?? undefined,
            mediaHeight: target.mediaHeight ?? undefined,
            mediaSizeBytes: target.mediaSizeBytes ?? undefined,
            latitude: target.latitude ?? undefined,
            longitude: target.longitude ?? undefined,
            locationAccuracy: target.locationAccuracy ?? undefined,
            placeLabel: target.placeLabel ?? undefined,
            replyToMessageId: target.replyTo?.messageId,
            replyTo: target.replyTo ?? null,
          }
        : undefined;
      await sendMessageWithClientId(roomId, target.content, clientMessageId, attachment);
    },
    [messagesByRoomId, sendMessageWithClientId]
  );

  const retryWebSocketConnection = useCallback(async () => {
    if (!isAuthenticatedRef.current || !userRef.current) return;
    if (!isNetworkConnectedRef.current) {
      setConnectionNotice('OFFLINE');
      return;
    }
    if (locationWebSocketClient.retryConnection) {
      await locationWebSocketClient.retryConnection().catch(() => undefined);
    } else {
      await locationWebSocketClient.connect?.().catch(() => undefined);
    }
  }, []);

  const enterChatScreen = useCallback(() => {
    chatSurfaceCountRef.current += 1;
    if (!isAuthenticatedRef.current || !userRef.current) return;
    if (!isNetworkConnectedRef.current) {
      setConnectionNotice('OFFLINE');
      return;
    }
    const curWs = wsStateRef.current;
    if (
      !locationWebSocketClient.isConnected?.() &&
      (curWs === 'FAILED' || curWs === 'ERROR' || curWs === 'DISCONNECTED')
    ) {
      if (locationWebSocketClient.retryConnection) {
        locationWebSocketClient.retryConnection().catch(() => undefined);
      } else {
        locationWebSocketClient.connect?.().catch(() => undefined);
      }
    } else if (locationWebSocketClient.ensureConnected) {
      locationWebSocketClient.ensureConnected().catch(() => undefined);
    } else {
      locationWebSocketClient.connect?.().catch(() => undefined);
    }
  }, []);

  const leaveChatScreen = useCallback(() => {
    chatSurfaceCountRef.current = Math.max(0, chatSurfaceCountRef.current - 1);
    if (chatSurfaceCountRef.current === 0) {
      const hasLocation = Boolean(locationWebSocketClient.hasLocationListeners?.());
      const curWs = wsStateRef.current;
      if (
        !hasLocation &&
        (curWs === 'RECONNECTING' ||
          curWs === 'CONNECTING' ||
          curWs === 'FAILED' ||
          curWs === 'ERROR')
      ) {
        locationWebSocketClient.disconnect?.(false).catch(() => undefined);
      }
    }
  }, []);

  // Maintain room chat subscriptions & initial chat room summaries across joined rooms
  const roomIdsKey = useMemo(() => {
    const ids = new Set<string>(rooms.map((r) => r.id));
    chatRooms.forEach((c) => ids.add(c.roomId));
    return Array.from(ids).sort().join(',');
  }, [chatRooms, rooms]);

  const crewRoomIdsKey = useMemo(
    () =>
      rooms
        .map((r) => r.id)
        .sort()
        .join(','),
    [rooms]
  );

  useEffect(() => {
    if (!isAuthenticated || !user) {
      smartNotificationService?.setActiveChatRoomId?.(null);
      previousCrewRoomIdsKeyRef.current = '';
      setChatRooms([]);
      setMessagesByRoomId({});
      setPaginationByRoomId({});
      setReadingPositionByRoomId({});
      readingPositionRef.current = {};
      setIsLoadingMessagesByRoomId({});
      setIsLoadingMoreByRoomId({});
      setMessagesErrorByRoomId({});
      setRoomsError(null);
      setRoomsErrorDetails(null);
      hiddenMessageIdsRef.current.clear();
      clearConnectedBannerTimer();
      threadPersistTimersRef.current.forEach((timer) => clearTimeout(timer));
      threadPersistTimersRef.current.clear();
      setConnectionNotice(null);
      pendingClientAcksRef.current.forEach((entry) => clearTimeout(entry.timer));
      pendingClientAcksRef.current.clear();
      locationWebSocketClient.disconnect?.(true).catch(() => undefined);
      return;
    }

    let cancelled = false;
    chatStateStorage
      .loadUserChatState(user.id)
      .then((persisted) => {
        if (cancelled || !isMountedRef.current) return;
        if (
          persisted.readingPositions &&
          Object.keys(persisted.readingPositions).length > 0
        ) {
          setReadingPositionByRoomId((prev) => ({
            ...persisted.readingPositions,
            ...prev,
          }));
        }
        if (
          persisted.cachedThreads &&
          Object.keys(persisted.cachedThreads).length > 0
        ) {
          setMessagesByRoomId((prev) => {
            const next = { ...prev };
            Object.entries(persisted.cachedThreads).forEach(([rid, snap]) => {
              if (!snap?.messages?.length) return;
              const visible = snap.messages.filter(
                (m) => !hiddenMessageIdsRef.current.has(m.id)
              );
              next[rid] = next[rid]?.length
                ? mergeChatMessages(visible, next[rid])
                : visible;
            });
            return next;
          });
          setPaginationByRoomId((prev) => {
            const next = { ...prev };
            Object.entries(persisted.cachedThreads).forEach(([rid, snap]) => {
              if (!next[rid] && snap) {
                next[rid] = {
                  hasMore: Boolean(snap.hasMore),
                  nextCursorSeq: snap.nextCursorSeq ?? null,
                };
              }
            });
            return next;
          });
        }
      })
      .catch(() => undefined);

    refreshChatRooms().catch(() => undefined);
    if (locationWebSocketClient.ensureConnected) {
      locationWebSocketClient.ensureConnected().catch(() => undefined);
    } else {
      locationWebSocketClient.connect?.().catch(() => undefined);
    }

    return () => {
      cancelled = true;
    };
  }, [
    clearConnectedBannerTimer,
    isAuthenticated,
    refreshChatRooms,
    user,
  ]);

  useEffect(() => {
    if (!isAuthenticated || !user) {
      smartNotificationService?.setActiveChatRoomId?.(null);
      previousCrewRoomIdsKeyRef.current = '';
      return;
    }
    const prevKey = previousCrewRoomIdsKeyRef.current;
    previousCrewRoomIdsKeyRef.current = crewRoomIdsKey;

    if (prevKey === crewRoomIdsKey) {
      return;
    }

    if (prevKey !== '') {
      refreshChatRooms().catch(() => undefined);
    }
  }, [crewRoomIdsKey, isAuthenticated, refreshChatRooms, user]);

  useEffect(() => {
    if (!isAuthenticated || !user) {
      chatUnsubByRoomRef.current.forEach((unsub) => unsub());
      chatUnsubByRoomRef.current.clear();
      return;
    }

    const activeIds = roomIdsKey ? roomIdsKey.split(',').filter(Boolean) : [];
    const activeSet = new Set(activeIds);

    // Unsubscribe rooms no longer in membership
    Array.from(chatUnsubByRoomRef.current.entries()).forEach(
      ([rid, unsub]) => {
        if (!activeSet.has(rid)) {
          unsub();
          chatUnsubByRoomRef.current.delete(rid);
        }
      }
    );

    // Subscribe newly added rooms without duplicating
    activeIds.forEach((rid) => {
      if (!chatUnsubByRoomRef.current.has(rid)) {
        const unsub = locationWebSocketClient.subscribeRoomChat?.(
          rid,
          handleRoomChatEvent
        );
        if (unsub) {
          chatUnsubByRoomRef.current.set(rid, unsub);
        }
      }
    });
  }, [handleRoomChatEvent, isAuthenticated, roomIdsKey, user]);

  // Sync network connectivity status with shared WebSocket client
  useEffect(() => {
    locationWebSocketClient.setNetworkOnline?.(isNetworkConnected);
  }, [isNetworkConnected]);

  // Monitor WebSocket state & terminal errors
  useEffect(() => {
    const unsubState = locationWebSocketClient.subscribeConnectionState?.(
      (next) => {
        if (!isMountedRef.current) return;
        setWsState(next);
        setWsRetryAttempt(locationWebSocketClient.getRetryAttempt?.() ?? 0);
        setWsMaxRetries(locationWebSocketClient.getMaxRetryAttempts?.() ?? 6);
      }
    );

    const unsubErrors = locationWebSocketClient.subscribeErrors?.((wsErr) => {
      if (!isMountedRef.current) return;
      if (wsErr.code === 'CONNECTION_FAILED') {
        clearConnectedBannerTimer();
        setConnectionNotice('FAILED');
      }
    });

    return () => {
      unsubState?.();
      unsubErrors?.();
    };
  }, [clearConnectedBannerTimer]);

  // Connection banner state machine ("Connected" briefly, then auto-disappears)
  useEffect(() => {
    const prevNet = previousNetworkRef.current;
    const prevWs = previousWsStateRef.current;
    previousNetworkRef.current = isNetworkConnected;
    previousWsStateRef.current = wsState;

    if (!isAuthenticated || !user) {
      clearConnectedBannerTimer();
      setConnectionNotice(null);
      return;
    }

    if (!isNetworkConnected || wsState === 'OFFLINE') {
      clearConnectedBannerTimer();
      setConnectionNotice('OFFLINE');
      return;
    }

    if (wsState === 'FAILED' || wsState === 'ERROR') {
      clearConnectedBannerTimer();
      setConnectionNotice('FAILED');
      return;
    }

    if (wsState === 'RECONNECTING') {
      clearConnectedBannerTimer();
      setConnectionNotice('RECONNECTING');
      return;
    }

    if (wsState === 'CONNECTING') {
      clearConnectedBannerTimer();
      setConnectionNotice('CONNECTING');
      return;
    }

    const netRestored = !prevNet && isNetworkConnected;
    const cameFromDisconnected = prevWs !== 'CONNECTED';

    if (wsState === 'CONNECTED' && (netRestored || cameFromDisconnected)) {
      const recoveredFromFailure =
        netRestored ||
        prevWs === 'RECONNECTING' ||
        prevWs === 'FAILED' ||
        prevWs === 'ERROR' ||
        prevWs === 'OFFLINE';

      if (recoveredFromFailure) {
        refreshChatRooms().catch(() => undefined);
        if (activeChatRoomIdRef.current) {
          loadRoomMessages(activeChatRoomIdRef.current, { silent: true }).catch(
            () => undefined
          );
        }
      }

      setConnectionNotice('CONNECTED');
      clearConnectedBannerTimer();
      connectedBannerTimerRef.current = setTimeout(() => {
        if (isMountedRef.current) {
          setConnectionNotice((cur) => (cur === 'CONNECTED' ? null : cur));
        }
      }, 2400);
      return;
    }

    if (wsState === 'DISCONNECTED') {
      clearConnectedBannerTimer();
      setConnectionNotice(null);
    }
  }, [
    clearConnectedBannerTimer,
    isAuthenticated,
    isNetworkConnected,
    loadRoomMessages,
    refreshChatRooms,
    user,
    wsState,
  ]);

  const totalUnreadCount = useMemo(
    () =>
      chatRooms.reduce(
        (sum, summary) => sum + Math.max(0, summary.unreadCount || 0),
        0
      ),
    [chatRooms]
  );

  const value = useMemo<ChatContextValue>(
    () => ({
      chatRooms,
      messagesByRoomId,
      paginationByRoomId,
      readingPositionByRoomId,
      isLoadingRooms,
      roomsError,
      roomsErrorDetails,
      isLoadingMessagesByRoomId,
      isLoadingMoreByRoomId,
      messagesErrorByRoomId,
      totalUnreadCount,
      activeChatRoomId,
      wsState,
      wsRetryAttempt,
      wsMaxRetries,
      isNetworkConnected,
      connectionNotice,
      refreshChatRooms,
      loadRoomMessages,
      loadOlderMessages,
      sendRoomMessage,
      retryFailedMessage,
      retryWebSocketConnection,
      markRoomRead,
      deleteRoomMessage,
      clearRoomChat,
      getRoomMessageInfo,
      subscribeRoomChatEvents,
      setActiveChatRoomId,
      saveRoomReadingPosition,
      enterChatScreen,
      leaveChatScreen,
    }),
    [
      activeChatRoomId,
      chatRooms,
      clearRoomChat,
      connectionNotice,
      deleteRoomMessage,
      enterChatScreen,
      getRoomMessageInfo,
      isLoadingMessagesByRoomId,
      isLoadingMoreByRoomId,
      isLoadingRooms,
      isNetworkConnected,
      leaveChatScreen,
      loadOlderMessages,
      loadRoomMessages,
      markRoomRead,
      messagesByRoomId,
      messagesErrorByRoomId,
      paginationByRoomId,
      readingPositionByRoomId,
      refreshChatRooms,
      retryFailedMessage,
      retryWebSocketConnection,
      roomsError,
      roomsErrorDetails,
      saveRoomReadingPosition,
      sendRoomMessage,
      setActiveChatRoomId,
      subscribeRoomChatEvents,
      totalUnreadCount,
      wsMaxRetries,
      wsRetryAttempt,
      wsState,
    ]
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
};

export function useChat(): ChatContextValue {
  return useContext(ChatContext) ?? DEFAULT_CHAT_CONTEXT;
}
