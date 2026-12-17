import { Platform } from 'react-native';
import {
  Client,
  IFrame,
  IMessage,
  StompSubscription,
} from '@stomp/stompjs';
import {
  LocationBroadcastEventDto,
  LocationShareStartRequestDto,
  LocationUpdateRequestDto,
  NotificationItem,
  RoomChatEvent,
  SendRoomMessageRequest,
  WebSocketConnectionState,
} from '../../types';
import {
  refreshAccessTokenSingleFlight,
  resolveWsBaseUrl,
} from '../api/httpClient';
import { tokenStorage } from '../storage/tokenStorage';

export const WS_RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 16000, 30000] as const;
const WS_CONNECT_TIMEOUT_MS = 10000;

export type RoomLocationEventHandler = (event: LocationBroadcastEventDto) => void;
export type RoomChatEventHandler = (event: RoomChatEvent) => void;
export type ConnectionStateListener = (state: WebSocketConnectionState) => void;
export type StompErrorListener = (error: {
  code?: string;
  message: string;
}) => void;
export interface SessionReplacedEvent {
  eventType: 'SESSION_REPLACED';
  userId?: string;
  activeSessionId?: string;
  previousSessionId?: string;
  message: string;
  timestamp?: string;
}
export type SessionReplacedListener = (event: SessionReplacedEvent) => void;
export type UserNotificationListener = (notification: NotificationItem) => void;

export interface LocationWebSocketClientOptions {
  getBrokerUrl?: () => string;
  getAuthToken?: () => Promise<string | null>;
  refreshAuthToken?: () => Promise<string | null>;
  createClient?: (config: ConstructorParameters<typeof Client>[0]) => Client;
  reconnectDelaysMs?: readonly number[];
  connectTimeoutMs?: number;
}

const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64Ascii(input: string): string | null {
  if (typeof globalThis.atob === 'function') {
    return globalThis.atob(input);
  }
  const clean = input.replace(/=+$/, '');
  let output = '';
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE64_CHARS.indexOf(clean.charAt(i));
    if (idx === -1) return null;
    buffer = (buffer << 6) | idx;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      output += String.fromCharCode((buffer >> bits) & 0xff);
    }
  }
  return output;
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1]) {
      return null;
    }
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const jsonStr = decodeBase64Ascii(padded);
    if (!jsonStr) return null;
    const parsed = JSON.parse(jsonStr);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function isJwtExpiredOrExpiringSoon(
  token: string,
  leewaySeconds = 20
): boolean {
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload.exp !== 'number') {
    return false;
  }
  const nowSeconds = Math.floor(Date.now() / 1000);
  return payload.exp <= nowSeconds + leewaySeconds;
}

function isAuthRelatedStompError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('token_expired') ||
    lower.includes('invalid_token') ||
    lower.includes('expired') ||
    lower.includes('unauthorized') ||
    lower.includes('revoked') ||
    lower.includes('authentication')
  );
}

export class LocationWebSocketClient {
  private readonly getBrokerUrl: () => string;
  private readonly getAuthToken: () => Promise<string | null>;
  private readonly refreshAuthToken: () => Promise<string | null>;
  private readonly createClient: (
    config: ConstructorParameters<typeof Client>[0]
  ) => Client;
  private readonly reconnectDelaysMs: readonly number[];
  private readonly connectTimeoutMs: number;

  private client: Client | null = null;
  private connectionState: WebSocketConnectionState = 'DISCONNECTED';
  private connectPromise: Promise<void> | null = null;
  private activeConnectSeq = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private shouldAutoReconnect = false;
  private manualDisconnect = false;
  private isNetworkOnline = true;
  private refreshedDuringCurrentErrorChain = false;

  private readonly ignoringCloseClients = new WeakSet<Client>();
  private readonly stateListeners = new Set<ConnectionStateListener>();
  private readonly errorListeners = new Set<StompErrorListener>();
  private readonly sessionReplacedListeners = new Set<SessionReplacedListener>();
  private readonly userNotificationListeners = new Set<UserNotificationListener>();
  private readonly roomListeners = new Map<string, Set<RoomLocationEventHandler>>();
  private readonly activeStompSubs = new Map<string, StompSubscription>();
  private readonly chatListeners = new Map<string, Set<RoomChatEventHandler>>();
  private readonly activeChatStompSubs = new Map<string, StompSubscription>();
  private userErrorSub: StompSubscription | null = null;
  private userSessionSub: StompSubscription | null = null;
  private userNotificationSub: StompSubscription | null = null;
  private currentUserId: string | null = null;
  private currentSessionId: string | null = null;

  constructor(options: LocationWebSocketClientOptions = {}) {
    this.getBrokerUrl = options.getBrokerUrl ?? resolveWsBaseUrl;
    this.getAuthToken = options.getAuthToken ?? (() => tokenStorage.getToken());
    this.refreshAuthToken =
      options.refreshAuthToken ?? (() => refreshAccessTokenSingleFlight());
    this.createClient = options.createClient ?? ((cfg) => new Client(cfg));
    this.reconnectDelaysMs =
      options.reconnectDelaysMs ?? WS_RECONNECT_DELAYS_MS;
    this.connectTimeoutMs = options.connectTimeoutMs ?? WS_CONNECT_TIMEOUT_MS;
  }

  getState(): WebSocketConnectionState {
    return this.connectionState;
  }

  getRetryAttempt(): number {
    return this.reconnectAttempt;
  }

  getMaxRetryAttempts(): number {
    return this.reconnectDelaysMs.length;
  }

  isConnected(): boolean {
    return Boolean(this.client?.connected) && this.connectionState === 'CONNECTED';
  }

  hasLocationListeners(): boolean {
    return this.roomListeners.size > 0;
  }

  setNetworkOnline(online: boolean): void {
    const prev = this.isNetworkOnline;
    this.isNetworkOnline = online;

    if (!online) {
      this.activeConnectSeq += 1;
      this.clearReconnectTimer();
      this.reconnectAttempt = 0;
      const stale = this.client;
      this.client = null;
      this.connectPromise = null;
      this.clearActiveSubscriptions();
      if (stale) {
        this.ignoringCloseClients.add(stale);
        stale.deactivate({ force: true }).catch(() => undefined);
      }
      if (
        this.shouldAutoReconnect ||
        this.roomListeners.size > 0 ||
        this.chatListeners.size > 0 ||
        this.connectionState !== 'DISCONNECTED'
      ) {
        this.setState('OFFLINE');
      }
      return;
    }

    if (!prev && online) {
      this.reconnectAttempt = 0;
      this.refreshedDuringCurrentErrorChain = false;
      if (
        !this.manualDisconnect &&
        (this.shouldAutoReconnect ||
          this.roomListeners.size > 0 ||
          this.chatListeners.size > 0 ||
          ((this.sessionReplacedListeners.size > 0 || this.userNotificationListeners.size > 0) &&
            this.currentUserId != null)) &&
        !this.isConnected()
      ) {
        this.connect().catch(() => undefined);
      }
    }
  }

  subscribeConnectionState(listener: ConnectionStateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.connectionState);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  subscribeErrors(listener: StompErrorListener): () => void {
    this.errorListeners.add(listener);
    return () => {
      this.errorListeners.delete(listener);
    };
  }

  subscribeSessionReplaced(listener: SessionReplacedListener): () => void {
    this.sessionReplacedListeners.add(listener);
    return () => {
      this.sessionReplacedListeners.delete(listener);
    };
  }

  subscribeUserNotifications(listener: UserNotificationListener): () => void {
    this.userNotificationListeners.add(listener);
    return () => {
      this.userNotificationListeners.delete(listener);
    };
  }

  private emitUserNotification(notification: NotificationItem) {
    this.userNotificationListeners.forEach((listener) => {
      try {
        listener(notification);
      } catch {
        // Isolate subscriber failures
      }
    });
  }

  private emitSessionReplaced(event: SessionReplacedEvent) {
    this.sessionReplacedListeners.forEach((listener) => {
      try {
        listener(event);
      } catch {
        // Isolate subscriber failures
      }
    });
  }

  private updateIdentityFromToken(token: string | null) {
    if (!token) {
      return;
    }
    const payload = decodeJwtPayload(token);
    if (!payload) {
      return;
    }
    if (typeof payload.sub === 'string' && payload.sub) {
      this.currentUserId = payload.sub;
    }
    if (typeof payload.sid === 'string' && payload.sid) {
      this.currentSessionId = payload.sid;
    } else {
      this.currentSessionId = null;
    }
  }

  private setState(next: WebSocketConnectionState) {
    if (this.connectionState === next) return;
    this.connectionState = next;
    this.stateListeners.forEach((listener) => {
      try {
        listener(next);
      } catch {
        // Guard listener errors from breaking socket state propagation
      }
    });
  }

  private emitError(error: { code?: string; message: string }) {
    this.errorListeners.forEach((listener) => {
      try {
        listener(error);
      } catch {
        // Ignore subscriber error
      }
    });
  }

  private clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearActiveSubscriptions() {
    if (this.userSessionSub) {
      try {
        this.userSessionSub.unsubscribe();
      } catch {
        // ignore unsubscribe during teardown
      }
      this.userSessionSub = null;
    }

    if (this.userNotificationSub) {
      try {
        this.userNotificationSub.unsubscribe();
      } catch {
        // ignore unsubscribe during teardown
      }
      this.userNotificationSub = null;
    }

    if (this.userErrorSub) {
      try {
        this.userErrorSub.unsubscribe();
      } catch {
        // ignore unsubscribe during teardown
      }
      this.userErrorSub = null;
    }

    this.activeStompSubs.forEach((sub) => {
      try {
        sub.unsubscribe();
      } catch {
        // ignore unsubscribe during teardown
      }
    });
    this.activeStompSubs.clear();

    this.activeChatStompSubs.forEach((sub) => {
      try {
        sub.unsubscribe();
      } catch {
        // ignore unsubscribe during teardown
      }
    });
    this.activeChatStompSubs.clear();
  }

  private async resolveUsableToken(forceRefresh = false): Promise<string | null> {
    const currentToken = await this.getAuthToken();
    if (!forceRefresh && currentToken && !isJwtExpiredOrExpiringSoon(currentToken)) {
      this.updateIdentityFromToken(currentToken);
      return currentToken;
    }
    try {
      const refreshed = await this.refreshAuthToken();
      if (refreshed) {
        this.updateIdentityFromToken(refreshed);
        return refreshed;
      }
    } catch {
      // Ignore refresh throw; return fallback below
    }
    if (!forceRefresh && currentToken) {
      this.updateIdentityFromToken(currentToken);
    }
    return forceRefresh ? null : currentToken;
  }

  private scheduleReconnect(immediate = false) {
    this.clearReconnectTimer();

    if (this.manualDisconnect || !this.shouldAutoReconnect) {
      return;
    }

    if (!this.isNetworkOnline) {
      this.setState('OFFLINE');
      return;
    }

    if (this.reconnectAttempt >= this.reconnectDelaysMs.length) {
      this.shouldAutoReconnect = false;
      this.setState('FAILED');
      this.emitError({
        code: 'CONNECTION_FAILED',
        message: 'Unable to establish live chat connection after multiple attempts.',
      });
      return;
    }

    const delayMs = immediate ? 150 : this.reconnectDelaysMs[this.reconnectAttempt];
    this.reconnectAttempt += 1;
    this.setState('RECONNECTING');

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.manualDisconnect || !this.shouldAutoReconnect || !this.isNetworkOnline) {
        return;
      }
      this.connect({ isReconnectAttempt: true }).catch(() => undefined);
    }, delayMs);
  }

  async ensureConnected(): Promise<void> {
    if (this.isConnected() || this.connectPromise) {
      return this.connectPromise ?? Promise.resolve();
    }
    if (this.reconnectTimer || this.connectionState === 'FAILED') {
      return;
    }
    return this.connect();
  }

  async retryConnection(): Promise<void> {
    this.clearReconnectTimer();
    this.reconnectAttempt = 0;
    this.refreshedDuringCurrentErrorChain = false;
    this.manualDisconnect = false;
    this.shouldAutoReconnect = true;
    await this.connect({ resetRetries: true });
  }

  async connect(
    options: { resetRetries?: boolean; isReconnectAttempt?: boolean } = {}
  ): Promise<void> {
    if (this.isConnected()) {
      return;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    if (options.resetRetries) {
      this.reconnectAttempt = 0;
      this.refreshedDuringCurrentErrorChain = false;
    }

    if (!this.isNetworkOnline) {
      this.setState('OFFLINE');
      return;
    }

    this.clearReconnectTimer();
    this.manualDisconnect = false;
    this.shouldAutoReconnect = true;

    const mySeq = (this.activeConnectSeq += 1);
    const connectTask = (async () => {
      const initialToken = await this.resolveUsableToken(false);
      if (this.activeConnectSeq !== mySeq || this.manualDisconnect) {
        return;
      }
      if (!this.isNetworkOnline) {
        this.setState('OFFLINE');
        return;
      }
      if (!initialToken) {
        this.shouldAutoReconnect = false;
        this.setState('DISCONNECTED');
        return;
      }

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let timeoutHandle: ReturnType<typeof setTimeout> | null = null;

        const clearConnectTimeout = () => {
          if (timeoutHandle) {
            clearTimeout(timeoutHandle);
            timeoutHandle = null;
          }
        };

        const settleResolve = () => {
          clearConnectTimeout();
          if (!settled) {
            settled = true;
            resolve();
          }
        };

        const settleReject = (err: Error) => {
          clearConnectTimeout();
          if (!settled) {
            settled = true;
            reject(err);
          }
        };

        if (this.client) {
          const previous = this.client;
          this.ignoringCloseClients.add(previous);
          this.client = null;
          previous.deactivate({ force: true }).catch(() => undefined);
        }

        let clientRef: Client | null = null;
        let handledTerminalFrame = false;

        const client = this.createClient({
          brokerURL: this.getBrokerUrl(),
          // Reconnection is orchestrated deterministically by LocationWebSocketClient
          reconnectDelay: 0,
          heartbeatIncoming: 10000,
          heartbeatOutgoing: 10000,
          forceBinaryWSFrames: Platform.OS !== 'web',
          appendMissingNULLonIncoming: Platform.OS !== 'web',
          beforeConnect: async () => {
            const freshToken = await this.resolveUsableToken(false);
            if (!freshToken) {
              this.shouldAutoReconnect = false;
              this.setState('DISCONNECTED');
              throw new Error('Authentication token missing for WebSocket.');
            }
            client.brokerURL = this.getBrokerUrl();
            client.connectHeaders = {
              Authorization: `Bearer ${freshToken}`,
            };
            this.setState(
              options.isReconnectAttempt || this.reconnectAttempt > 0
                ? 'RECONNECTING'
                : 'CONNECTING'
            );
          },
          onConnect: () => {
            if (this.client !== client || this.manualDisconnect) {
              return;
            }
            handledTerminalFrame = false;
            this.reconnectAttempt = 0;
            this.refreshedDuringCurrentErrorChain = false;
            this.clearReconnectTimer();
            this.setState('CONNECTED');
            this.attachActiveSubscriptions(client);
            settleResolve();
          },
          onStompError: (frame: IFrame) => {
            if (this.client !== client || this.manualDisconnect) {
              return;
            }
            handledTerminalFrame = true;
            const msg =
              frame.headers?.message ||
              frame.body ||
              'WebSocket authorization or protocol error.';
            this.clearActiveSubscriptions();
            this.ignoringCloseClients.add(client);
            this.client = null;
            client.deactivate({ force: true }).catch(() => undefined);

            if (msg.toLowerCase().includes('session_replaced')) {
              this.manualDisconnect = true;
              this.shouldAutoReconnect = false;
              this.setState('FAILED');
              const sessionMsg =
                'Your account was logged in on another device. You have been logged out.';
              this.emitError({ code: 'SESSION_REPLACED', message: sessionMsg });
              this.emitSessionReplaced({
                eventType: 'SESSION_REPLACED',
                message: sessionMsg,
              });
              settleReject(new Error(sessionMsg));
              return;
            }

            if (isAuthRelatedStompError(msg)) {
              if (!this.refreshedDuringCurrentErrorChain) {
                this.refreshedDuringCurrentErrorChain = true;
                this.setState('RECONNECTING');
                this.resolveUsableToken(true)
                  .then((newToken) => {
                    if (newToken && !this.manualDisconnect && this.shouldAutoReconnect) {
                      this.connect({ isReconnectAttempt: true }).catch(() => undefined);
                    } else {
                      this.shouldAutoReconnect = false;
                      this.setState('FAILED');
                      this.emitError({ code: 'TOKEN_EXPIRED', message: msg });
                    }
                  })
                  .catch(() => {
                    this.shouldAutoReconnect = false;
                    this.setState('FAILED');
                    this.emitError({ code: 'TOKEN_EXPIRED', message: msg });
                  });
                settleReject(new Error(msg));
                return;
              }

              this.shouldAutoReconnect = false;
              this.setState('FAILED');
              this.emitError({ code: 'TOKEN_EXPIRED', message: msg });
              settleReject(new Error(msg));
              return;
            }

            this.emitError({ code: 'STOMP_ERROR', message: msg });
            settleReject(new Error(msg));
            this.scheduleReconnect();
          },
          onWebSocketError: () => {
            if (this.client !== client || this.manualDisconnect) {
              return;
            }
            this.clearActiveSubscriptions();
          },
          onWebSocketClose: () => {
            if (
              this.ignoringCloseClients.has(client) ||
              this.client !== client ||
              this.manualDisconnect
            ) {
              return;
            }
            this.clearActiveSubscriptions();
            this.client = null;
            if (handledTerminalFrame) {
              return;
            }
            settleReject(new Error('WebSocket connection closed.'));
            this.scheduleReconnect();
          },
          onDisconnect: () => {
            if (this.client !== client) {
              return;
            }
            this.clearActiveSubscriptions();
            if (this.manualDisconnect) {
              this.setState('DISCONNECTED');
            }
          },
        });

        clientRef = client;
        this.client = client;
        this.setState(
          options.isReconnectAttempt || this.reconnectAttempt > 0
            ? 'RECONNECTING'
            : 'CONNECTING'
        );

        timeoutHandle = setTimeout(() => {
          if (settled || this.client !== clientRef || this.isConnected()) {
            return;
          }
          this.ignoringCloseClients.add(client);
          this.client = null;
          this.clearActiveSubscriptions();
          client.deactivate({ force: true }).catch(() => undefined);
          settleReject(new Error('WebSocket connection timed out.'));
          this.scheduleReconnect();
        }, this.connectTimeoutMs);

        client.activate();
      });
    })().finally(() => {
      if (this.activeConnectSeq === mySeq) {
        this.connectPromise = null;
      }
    });

    this.connectPromise = connectTask;
    return connectTask;
  }

  async disconnect(clearSubscriptions = false): Promise<void> {
    this.activeConnectSeq += 1;
    this.manualDisconnect = true;
    this.shouldAutoReconnect = false;
    this.reconnectAttempt = 0;
    this.refreshedDuringCurrentErrorChain = false;
    this.clearReconnectTimer();
    this.connectPromise = null;
    this.clearActiveSubscriptions();

    if (clearSubscriptions) {
      this.roomListeners.clear();
      this.chatListeners.clear();
      this.currentUserId = null;
      this.currentSessionId = null;
    }

    const activeClient = this.client;
    this.client = null;
    if (activeClient) {
      this.ignoringCloseClients.add(activeClient);
      try {
        await activeClient.deactivate({ force: true });
      } catch {
        // ignore teardown errors
      }
    }
    this.setState('DISCONNECTED');
  }

  async reconnectKeepingSubscriptions(): Promise<void> {
    if (
      this.roomListeners.size === 0 &&
      this.chatListeners.size === 0 &&
      !((this.sessionReplacedListeners.size > 0 || this.userNotificationListeners.size > 0) &&
        this.currentUserId != null)
    ) {
      return;
    }
    await this.disconnect(false);
    this.manualDisconnect = false;
    this.shouldAutoReconnect = true;
    await this.connect({ resetRetries: true });
  }

  subscribeRoomLocations(
    roomId: string,
    handler: RoomLocationEventHandler
  ): () => void {
    let handlers = this.roomListeners.get(roomId);
    if (!handlers) {
      handlers = new Set();
      this.roomListeners.set(roomId, handlers);
    }
    handlers.add(handler);

    if (this.isConnected() && this.client && !this.activeStompSubs.has(roomId)) {
      this.subscribeSingleRoom(this.client, roomId);
    }

    return () => {
      const currentHandlers = this.roomListeners.get(roomId);
      if (!currentHandlers) return;
      currentHandlers.delete(handler);
      if (currentHandlers.size === 0) {
        this.roomListeners.delete(roomId);
        const sub = this.activeStompSubs.get(roomId);
        if (sub) {
          this.activeStompSubs.delete(roomId);
          try {
            sub.unsubscribe();
          } catch {
            // ignore
          }
        }
      }
    };
  }

  subscribeRoomChat(
    roomId: string,
    handler: RoomChatEventHandler
  ): () => void {
    let handlers = this.chatListeners.get(roomId);
    if (!handlers) {
      handlers = new Set();
      this.chatListeners.set(roomId, handlers);
    }
    handlers.add(handler);

    if (
      this.isConnected() &&
      this.client &&
      !this.activeChatStompSubs.has(roomId)
    ) {
      this.subscribeSingleRoomChat(this.client, roomId);
    }

    return () => {
      const currentHandlers = this.chatListeners.get(roomId);
      if (!currentHandlers) return;
      currentHandlers.delete(handler);
      if (currentHandlers.size === 0) {
        this.chatListeners.delete(roomId);
        const sub = this.activeChatStompSubs.get(roomId);
        if (sub) {
          this.activeChatStompSubs.delete(roomId);
          try {
            sub.unsubscribe();
          } catch {
            // ignore
          }
        }
      }
    };
  }

  publishChatMessage(
    roomId: string,
    payload: SendRoomMessageRequest
  ): boolean {
    return this.publishJson(`/app/rooms/${roomId}/chat/send`, payload);
  }

  publishChatRead(roomId: string, upToSeq?: number): boolean {
    return this.publishJson(
      `/app/rooms/${roomId}/chat/read`,
      upToSeq != null ? { upToSeq } : {}
    );
  }

  publishChatDelivered(roomId: string, upToSeq?: number): boolean {
    return this.publishJson(
      `/app/rooms/${roomId}/chat/delivered`,
      upToSeq != null ? { upToSeq } : {}
    );
  }

  publishLocationUpdate(
    roomId: string,
    payload: LocationUpdateRequestDto
  ): boolean {
    return this.publishJson(`/app/rooms/${roomId}/location/update`, payload);
  }

  publishStartSharing(
    roomId: string,
    payload: LocationShareStartRequestDto = {}
  ): boolean {
    return this.publishJson(`/app/rooms/${roomId}/location/start`, payload);
  }

  publishStopSharing(roomId: string): boolean {
    return this.publishJson(`/app/rooms/${roomId}/location/stop`, {});
  }

  private publishJson(destination: string, payload: unknown): boolean {
    if (!this.client || !this.client.connected) {
      return false;
    }
    try {
      this.client.publish({
        destination,
        body: JSON.stringify(payload),
      });
      return true;
    } catch {
      return false;
    }
  }

  private attachActiveSubscriptions(client: Client) {
    if (!client.connected) return;

    try {
      this.userErrorSub?.unsubscribe();
    } catch {
      // ignore
    }
    this.userErrorSub = client.subscribe('/user/queue/errors', (msg: IMessage) => {
      try {
        const parsed = JSON.parse(msg.body) as { code?: string; message?: string };
        this.emitError({
          code: parsed.code,
          message: parsed.message ?? 'WebSocket request error.',
        });
      } catch {
        this.emitError({ message: msg.body || 'WebSocket request error.' });
      }
    });

    try {
      this.userSessionSub?.unsubscribe();
    } catch {
      // ignore
    }
    this.userSessionSub = null;
    if (this.currentUserId) {
      const sessionTopic = `/topic/users/${this.currentUserId}/session`;
      this.userSessionSub = client.subscribe(sessionTopic, (msg: IMessage) => {
        try {
          const parsed = JSON.parse(msg.body) as SessionReplacedEvent;
          if (parsed?.eventType !== 'SESSION_REPLACED') {
            return;
          }
          if (
            parsed.activeSessionId &&
            this.currentSessionId &&
            parsed.activeSessionId === this.currentSessionId
          ) {
            return;
          }
          this.manualDisconnect = true;
          this.shouldAutoReconnect = false;
          this.clearReconnectTimer();
          this.clearActiveSubscriptions();
          this.ignoringCloseClients.add(client);
          this.client = null;
          client.deactivate({ force: true }).catch(() => undefined);
          this.setState('DISCONNECTED');
          this.emitSessionReplaced({
            ...parsed,
            message:
              parsed.message ||
              'Your account was logged in on another device. You have been logged out.',
          });
        } catch {
          // Ignore malformed session frames
        }
      });

      try {
        this.userNotificationSub?.unsubscribe();
      } catch {
        // ignore
      }
      const notifTopic = `/topic/users/${this.currentUserId}/notifications`;
      this.userNotificationSub = client.subscribe(notifTopic, (msg: IMessage) => {
        try {
          const parsed = JSON.parse(msg.body) as NotificationItem;
          if (parsed && parsed.id) {
            this.emitUserNotification(parsed);
          }
        } catch {
          // Ignore malformed notification frames
        }
      });
    } else {
      try {
        this.userNotificationSub?.unsubscribe();
      } catch {
        // ignore
      }
      this.userNotificationSub = null;
    }

    this.activeStompSubs.clear();
    Array.from(this.roomListeners.keys()).forEach((roomId) => {
      this.subscribeSingleRoom(client, roomId);
    });

    this.activeChatStompSubs.clear();
    Array.from(this.chatListeners.keys()).forEach((roomId) => {
      this.subscribeSingleRoomChat(client, roomId);
    });
  }

  private subscribeSingleRoomChat(client: Client, roomId: string) {
    if (!client.connected || this.activeChatStompSubs.has(roomId)) {
      return;
    }
    const destination = `/topic/rooms/${roomId}/chat`;
    const subscription = client.subscribe(destination, (msg: IMessage) => {
      try {
        const event = JSON.parse(msg.body) as RoomChatEvent;
        const listeners = this.chatListeners.get(roomId);
        if (!listeners) return;
        listeners.forEach((cb) => {
          try {
            cb(event);
          } catch {
            // Isolate callback errors
          }
        });
      } catch {
        // Ignore malformed chat frames
      }
    });
    this.activeChatStompSubs.set(roomId, subscription);
  }

  private subscribeSingleRoom(client: Client, roomId: string) {
    if (!client.connected || this.activeStompSubs.has(roomId)) {
      return;
    }
    const destination = `/topic/rooms/${roomId}/locations`;
    const subscription = client.subscribe(destination, (msg: IMessage) => {
      try {
        const event = JSON.parse(msg.body) as LocationBroadcastEventDto;
        const listeners = this.roomListeners.get(roomId);
        if (!listeners) return;
        listeners.forEach((cb) => {
          try {
            cb(event);
          } catch {
            // Isolate callback errors
          }
        });
      } catch {
        // Ignore malformed broadcast frames
      }
    });
    this.activeStompSubs.set(roomId, subscription);
  }
}

export const locationWebSocketClient = new LocationWebSocketClient();
