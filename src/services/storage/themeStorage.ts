import { Platform } from 'react-native';
import type { ThemePreference } from '../../theme';

const THEME_STORAGE_KEY = 'findmycrew_theme_preference';

let memoryPreference: ThemePreference | null = null;

interface AsyncStorageLike {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
}

interface SecureStoreLike {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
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

function isThemePreference(val: string | null): val is ThemePreference {
  return val === 'light' || val === 'dark' || val === 'system';
}

export const themeStorage = {
  async getThemePreference(): Promise<ThemePreference> {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
        if (isThemePreference(stored)) {
          memoryPreference = stored;
          return stored;
        }
      } catch {
        // Fallback safely to memory
      }
    }

    const asyncStorage = getAsyncStorage();
    if (asyncStorage) {
      try {
        const stored = await asyncStorage.getItem(THEME_STORAGE_KEY);
        if (isThemePreference(stored)) {
          memoryPreference = stored;
          return stored;
        }
      } catch {
        // Try secure store fallback
      }
    }

    const secureStore = getSecureStore();
    if (secureStore) {
      try {
        const stored = await secureStore.getItemAsync(THEME_STORAGE_KEY);
        if (isThemePreference(stored)) {
          memoryPreference = stored;
          return stored;
        }
      } catch {
        // Ignore keystore failures
      }
    }

    return memoryPreference ?? 'system';
  },

  async saveThemePreference(preference: ThemePreference): Promise<void> {
    memoryPreference = preference;

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, preference);
      } catch {
        // Ignore web storage failure
      }
      return;
    }

    let persisted = false;
    const asyncStorage = getAsyncStorage();
    if (asyncStorage) {
      try {
        await asyncStorage.setItem(THEME_STORAGE_KEY, preference);
        persisted = true;
      } catch {
        // Fallback to SecureStore below
      }
    }

    if (!persisted) {
      const secureStore = getSecureStore();
      if (secureStore) {
        try {
          await secureStore.setItemAsync(THEME_STORAGE_KEY, preference);
        } catch {
          // Keep memory fallback
        }
      }
    }
  },

  async clearThemePreferenceForTest(): Promise<void> {
    memoryPreference = null;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(THEME_STORAGE_KEY);
      } catch {
        // Ignore
      }
      return;
    }
    const asyncStorage = getAsyncStorage();
    if (asyncStorage) {
      try {
        await asyncStorage.removeItem(THEME_STORAGE_KEY);
      } catch {
        // Ignore
      }
    }
    const secureStore = getSecureStore();
    if (secureStore) {
      try {
        await secureStore.deleteItemAsync(THEME_STORAGE_KEY);
      } catch {
        // Ignore
      }
    }
  },
};
