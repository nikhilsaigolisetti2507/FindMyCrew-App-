import { Platform } from 'react-native';

const TOKEN_STORAGE_KEY = 'findmycrew_jwt_token';

let memoryToken: string | null = null;

interface SecureStoreModule {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
}

function getNativeSecureStore(): SecureStoreModule | null {
  if (Platform.OS === 'web') return null;
  try {
    // Dynamically resolved so Jest & Web remain decoupled from native Keychain/Keystore
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-secure-store') as SecureStoreModule;
    return mod ?? null;
  } catch {
    return null;
  }
}

export const tokenStorage = {
  async saveToken(token: string, rememberMe = true): Promise<void> {
    memoryToken = token;

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
        if (rememberMe) {
          window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
        } else {
          window.localStorage.removeItem(TOKEN_STORAGE_KEY);
        }
      } catch {
        // Fallback to memory token only if storage is restricted
      }
      return;
    }

    const secureStore = getNativeSecureStore();
    if (secureStore && rememberMe) {
      try {
        await secureStore.setItemAsync(TOKEN_STORAGE_KEY, token);
      } catch {
        // Fallback to in-memory token for current session
      }
    }
  },

  async getToken(): Promise<string | null> {
    if (memoryToken) return memoryToken;

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        const stored =
          window.sessionStorage.getItem(TOKEN_STORAGE_KEY) ??
          window.localStorage.getItem(TOKEN_STORAGE_KEY);
        if (stored) {
          memoryToken = stored;
          return stored;
        }
      } catch {
        return memoryToken;
      }
      return null;
    }

    const secureStore = getNativeSecureStore();
    if (secureStore) {
      try {
        const stored = await secureStore.getItemAsync(TOKEN_STORAGE_KEY);
        if (stored) {
          memoryToken = stored;
          return stored;
        }
      } catch {
        return memoryToken;
      }
    }

    return null;
  },

  async clearToken(): Promise<void> {
    memoryToken = null;

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
        window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      return;
    }

    const secureStore = getNativeSecureStore();
    if (secureStore) {
      try {
        await secureStore.deleteItemAsync(TOKEN_STORAGE_KEY);
      } catch {
        // Ignore keychain/keystore delete errors
      }
    }
  },
};
