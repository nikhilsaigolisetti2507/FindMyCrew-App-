import { Platform } from 'react-native';
import {
  Client,
  IFrame,
  IMessage,
  ReconnectionTimeMode,
  StompSubscription,
} from '@stomp/stompjs';
import {
  LocationBroadcastEventDto,
  LocationShareStartRequestDto,
  LocationUpdateRequestDto,
  WebSocketConnectionState,
} from '../../types';
import { resolveWsBaseUrl } from '../api/httpClient';
import { tokenStorage } from '../storage/tokenStorage';

export type RoomLocationEventHandler = (event: LocationBroadcastEventDto) => void;
export type ConnectionStateListener = (state: WebSocketConnectionState) => void;
export type StompErrorListener = (error: {
  code?: string;
  message: string;
}) => void;

export interface LocationWebSocketClientOptions {
  getBrokerUrl?: () => string;
  getAuthToken?: () => Promise<string | null>;
  createClient?: (config: ConstructorParameters<typeof Client>[0]) => Client;
}

export class LocationWebSocketClient {
  private readonly getBrokerUrl: () => string;
  private readonly getAuthToken: () => Promise<string | null>;
  private readonly createClient: (
    config: ConstructorParameters<typeof Client>[0]
  ) => Client;

  private client: Client | null = null;
  private connectionState: WebSocketConnectionState = 'DISCONNECTED';
  private connectPromise: Promise<void> | null = null;

  private readonly stateListeners = new Set<ConnectionStateListener>();
  private readonly errorListeners = new Set<StompErrorListener>();
  private readonly roomListeners = new Map<string, Set<RoomLocationEventHandler>>();
  private readonly activeStompSubs = new Map<string, StompSubscription>();
  private userErrorSub: StompSubscription | null = null;

  constructor(options: LocationWebSocketClientOptions = {}) {
    this.getBrokerUrl = options.getBrokerUrl ?? resolveWsBaseUrl;
    this.getAuthToken = options.getAuthToken ?? (() => tokenStorage.getToken());
    this.createClient = options.createClient ?? ((cfg) => new Client(cfg));
  }

  getState(): WebSocketConnectionState {
    return this.connectionState;
  }

  isConnected(): boolean {
    return Boolean(this.client?.connected) && this.connectionState === 'CONNECTED';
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

  async connect(): Promise<void> {
    if (this.isConnected()) {
      return;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    const token = await this.getAuthToken();
    if (!token) {
      this.setState('DISCONNECTED');
      return;
    }

    const connectTask = new Promise<void>((resolve, reject) => {
      let settled = false;
      const settleResolve = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      const settleReject = (err: Error) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      };

      if (this.client) {
        this.client.deactivate().catch(() => undefined);
        this.client = null;
      }

      const client = this.createClient({
        brokerURL: this.getBrokerUrl(),
        reconnectDelay: 1500,
        maxReconnectDelay: 30000,
        reconnectTimeMode: ReconnectionTimeMode.EXPONENTIAL,
        heartbeatIncoming: 10000,
        heartbeatOutgoing: 10000,
        forceBinaryWSFrames: Platform.OS !== 'web',
        appendMissingNULLonIncoming: Platform.OS !== 'web',
        beforeConnect: async () => {
          const freshToken = await this.getAuthToken();
          if (!freshToken) {
            this.setState('DISCONNECTED');
            throw new Error('Authentication token missing for WebSocket.');
          }
          client.brokerURL = this.getBrokerUrl();
          client.connectHeaders = {
            Authorization: `Bearer ${freshToken}`,
          };
          this.setState(
            this.connectionState === 'RECONNECTING' ? 'RECONNECTING' : 'CONNECTING'
          );
        },
        onConnect: () => {
          this.setState('CONNECTED');
          this.attachActiveSubscriptions(client);
          settleResolve();
        },
        onStompError: (frame: IFrame) => {
          const msg =
            frame.headers?.message ||
            frame.body ||
            'WebSocket authorization or protocol error.';
          this.activeStompSubs.clear();
          this.userErrorSub = null;
          this.setState('ERROR');
          this.emitError({ code: 'STOMP_ERROR', message: msg });
          settleReject(new Error(msg));
        },
        onWebSocketError: () => {
          this.activeStompSubs.clear();
          this.userErrorSub = null;
          if (client.active) {
            this.setState('RECONNECTING');
          } else {
            this.setState('ERROR');
          }
        },
        onWebSocketClose: () => {
          this.activeStompSubs.clear();
          this.userErrorSub = null;
          if (client.active) {
            this.setState('RECONNECTING');
          } else {
            this.setState('DISCONNECTED');
          }
        },
        onDisconnect: () => {
          this.activeStompSubs.clear();
          this.userErrorSub = null;
          this.setState('DISCONNECTED');
        },
      });

      this.client = client;
      this.setState('CONNECTING');
      client.activate();

      setTimeout(() => {
        settleResolve();
      }, 6000);
    }).finally(() => {
      this.connectPromise = null;
    });

    this.connectPromise = connectTask;
    return connectTask;
  }

  async disconnect(clearSubscriptions = false): Promise<void> {
    this.connectPromise = null;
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

    if (clearSubscriptions) {
      this.roomListeners.clear();
    }

    const activeClient = this.client;
    this.client = null;
    if (activeClient) {
      try {
        await activeClient.deactivate({ force: true });
      } catch {
        // ignore teardown errors
      }
    }
    this.setState('DISCONNECTED');
  }

  async reconnectKeepingSubscriptions(): Promise<void> {
    if (this.roomListeners.size === 0) {
      return;
    }
    await this.disconnect(false);
    await this.connect();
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

    this.activeStompSubs.clear();
    Array.from(this.roomListeners.keys()).forEach((roomId) => {
      this.subscribeSingleRoom(client, roomId);
    });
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
