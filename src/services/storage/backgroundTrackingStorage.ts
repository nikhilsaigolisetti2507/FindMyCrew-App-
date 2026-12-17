import { Platform } from 'react-native';

const BACKGROUND_TRACKING_STORAGE_KEY = 'findmycrew_background_tracking_enabled';

let memoryEnabled: boolean | null = null;

interface AsyncStorageLike {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
}

interface SecureStoreLike {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
}

function getAsyncStorage(): AsyncStorageLike | null {
  if (Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@react-native-async-storage/async-storage') as {
      default?: AsyncStorageLike;
    } & AsyncStorageLike;
    const api = mod?.default ?? mod;
    if (api && typeof api.getItem === 'function' && typeof api.setItem === 'function') {
      return api;
    }
    return null;
  } catch {
    return null;
  }
}

function getSecureStore(): SecureStoreLike | null {
  if (Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-secure-store') as SecureStoreLike;
    if (mod && typeof mod.getItemAsync === 'function') {
      return mod;
    }
    return null;
  } catch {
    return null;
  }
}

export const backgroundTrackingStorage = {
  async getBackgroundTrackingEnabled(): Promise<boolean> {
    if (Platform.OS === 'web') {
      return false;
    }

    const asyncStorage = getAsyncStorage();
    if (asyncStorage) {
      try {
        const stored = await asyncStorage.getItem(BACKGROUND_TRACKING_STORAGE_KEY);
        if (stored === 'true' || stored === 'false') {
          memoryEnabled = stored === 'true';
          return memoryEnabled;
        }
      } catch {
        // Fallback below
      }
    }

    const secureStore = getSecureStore();
    if (secureStore) {
      try {
        const stored = await secureStore.getItemAsync(BACKGROUND_TRACKING_STORAGE_KEY);
        if (stored === 'true' || stored === 'false') {
          memoryEnabled = stored === 'true';
          return memoryEnabled;
        }
      } catch {
        // Ignore keystore failures
      }
    }

    return memoryEnabled ?? false;
  },

  async saveBackgroundTrackingEnabled(enabled: boolean): Promise<void> {
    memoryEnabled = enabled;
    const serialized = enabled ? 'true' : 'false';

    const asyncStorage = getAsyncStorage();
    if (asyncStorage) {
      try {
        await asyncStorage.setItem(BACKGROUND_TRACKING_STORAGE_KEY, serialized);
      } catch {
        // Non-fatal
      }
    }

    const secureStore = getSecureStore();
    if (secureStore) {
      try {
        await secureStore.setItemAsync(BACKGROUND_TRACKING_STORAGE_KEY, serialized);
      } catch {
        // Non-fatal
      }
    }
  },
};
