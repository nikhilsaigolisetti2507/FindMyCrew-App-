import { Platform } from 'react-native';
import type { RoomChatMessage } from '../../types';

export interface RoomReadingPosition {
  roomId: string;
  lastVisibleMessageId: string | null;
  lastVisibleMessageSeq: number | null;
  scrollOffset: number;
  atBottom: boolean;
  updatedAt: string;
}

export interface CachedRoomThreadState {
  messages: RoomChatMessage[];
  hasMore: boolean;
  nextCursorSeq: number | null;
  updatedAt: string;
}

interface PersistedUserChatState {
  readingPositions: Record<string, RoomReadingPosition>;
  cachedThreads: Record<string, CachedRoomThreadState>;
}

const CHAT_STATE_KEY_PREFIX = 'findmycrew_chat_state_v1_';
const MAX_CACHED_MESSAGES_PER_ROOM = 60;

interface AsyncStorageLike {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
}

function getAsyncStorage(): AsyncStorageLike | null {
  if (Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@react-native-async-storage/async-storage') as {
      default?: AsyncStorageLike;
    } & AsyncStorageLike;
    const api = mod?.default ?? mod;
    if (
      api &&
      typeof api.getItem === 'function' &&
      typeof api.setItem === 'function' &&
      typeof api.removeItem === 'function'
    ) {
      return api;
    }
    return null;
  } catch {
    return null;
  }
}

const memoryFallbackByUserId = new Map<string, PersistedUserChatState>();

function normalizeEmptyState(): PersistedUserChatState {
  return {
    readingPositions: {},
    cachedThreads: {},
  };
}

function sanitizeCachedMessages(messages: RoomChatMessage[]): RoomChatMessage[] {
  const clean = messages.filter(
    (m) =>
      Boolean(m?.id) &&
      Boolean(m?.roomId) &&
      (!m.mediaUrl || !m.mediaUrl.startsWith('data:'))
  );
  if (clean.length <= MAX_CACHED_MESSAGES_PER_ROOM) {
    return clean;
  }
  return clean.slice(clean.length - MAX_CACHED_MESSAGES_PER_ROOM);
}

async function readRawState(userId: string): Promise<string | null> {
  const key = `${CHAT_STATE_KEY_PREFIX}${userId}`;
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  const asyncStorage = getAsyncStorage();
  if (asyncStorage) {
    try {
      return await asyncStorage.getItem(key);
    } catch {
      return null;
    }
  }
  return null;
}

async function writeRawState(
  userId: string,
  state: PersistedUserChatState
): Promise<void> {
  const key = `${CHAT_STATE_KEY_PREFIX}${userId}`;
  const serialized = JSON.stringify(state);
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(key, serialized);
    } catch {
      // Ignore browser quota errors gracefully
    }
    return;
  }
  const asyncStorage = getAsyncStorage();
  if (asyncStorage) {
    try {
      await asyncStorage.setItem(key, serialized);
    } catch {
      // Ignore storage write errors gracefully
    }
  }
}

function cloneState(state: PersistedUserChatState): PersistedUserChatState {
  return {
    readingPositions: { ...state.readingPositions },
    cachedThreads: { ...state.cachedThreads },
  };
}

export const chatStateStorage = {
  async loadUserChatState(userId: string): Promise<PersistedUserChatState> {
    if (!userId) return normalizeEmptyState();
    const raw = await readRawState(userId);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<PersistedUserChatState>;
        const state: PersistedUserChatState = {
          readingPositions:
            parsed &&
            typeof parsed.readingPositions === 'object' &&
            parsed.readingPositions !== null
              ? parsed.readingPositions
              : {},
          cachedThreads:
            parsed &&
            typeof parsed.cachedThreads === 'object' &&
            parsed.cachedThreads !== null
              ? parsed.cachedThreads
              : {},
        };
        memoryFallbackByUserId.set(userId, cloneState(state));
        return cloneState(state);
      } catch {
        // Ignore malformed cache
      }
    }
    return cloneState(memoryFallbackByUserId.get(userId) ?? normalizeEmptyState());
  },

  async saveReadingPosition(
    userId: string,
    roomId: string,
    position: RoomReadingPosition
  ): Promise<void> {
    if (!userId || !roomId) return;
    const base = cloneState(
      memoryFallbackByUserId.get(userId) ?? (await this.loadUserChatState(userId))
    );
    base.readingPositions[roomId] = position;
    memoryFallbackByUserId.set(userId, cloneState(base));
    await writeRawState(userId, base);
  },

  async saveRoomThreadCache(
    userId: string,
    roomId: string,
    thread: CachedRoomThreadState
  ): Promise<void> {
    if (!userId || !roomId) return;
    const base = cloneState(
      memoryFallbackByUserId.get(userId) ?? (await this.loadUserChatState(userId))
    );
    const cleanRetained = sanitizeCachedMessages(thread.messages);
    const firstRetainedSeq =
      cleanRetained.length > 0 && cleanRetained[0].messageSeq > 0
        ? cleanRetained[0].messageSeq
        : null;
    const trimmedOlderMessages =
      firstRetainedSeq != null &&
      thread.messages.some(
        (m) => m.messageSeq > 0 && m.messageSeq < firstRetainedSeq
      );
    base.cachedThreads[roomId] = {
      messages: cleanRetained,
      // Backend fetches beforeSeq strictly (< beforeSeq), so firstRetainedSeq loads immediately preceding page without gaps.
      hasMore: trimmedOlderMessages ? true : Boolean(thread.hasMore),
      nextCursorSeq: trimmedOlderMessages
        ? firstRetainedSeq
        : thread.nextCursorSeq ?? null,
      updatedAt: thread.updatedAt,
    };
    memoryFallbackByUserId.set(userId, cloneState(base));
    await writeRawState(userId, base);
  },

  async clearRoomChatCache(userId: string, roomId: string): Promise<void> {
    if (!userId || !roomId) return;
    const base = cloneState(
      memoryFallbackByUserId.get(userId) ?? (await this.loadUserChatState(userId))
    );
    delete base.readingPositions[roomId];
    delete base.cachedThreads[roomId];
    memoryFallbackByUserId.set(userId, cloneState(base));
    await writeRawState(userId, base);
  },

  async clearUserChatState(userId: string): Promise<void> {
    if (!userId) return;
    memoryFallbackByUserId.delete(userId);
    const key = `${CHAT_STATE_KEY_PREFIX}${userId}`;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // Ignore storage failures
      }
      return;
    }
    const asyncStorage = getAsyncStorage();
    if (asyncStorage) {
      try {
        await asyncStorage.removeItem(key);
      } catch {
        // Ignore storage failures
      }
    }
  },
};
