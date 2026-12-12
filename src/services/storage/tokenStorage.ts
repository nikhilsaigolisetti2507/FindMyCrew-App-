import { Platform } from 'react-native';

const TOKEN_STORAGE_KEY = 'findmycrew_jwt_token';
const REFRESH_TOKEN_STORAGE_KEY = 'findmycrew_refresh_token';

let memoryToken: string | null = null;
let memoryRefreshToken: string | null = null;
let rememberSessionPref = true;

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

async function persistValue(key: string, value: string, rememberMe: boolean): Promise<void> {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(key, value);
      if (rememberMe) {
        window.localStorage.setItem(key, value);
      } else {
        window.localStorage.removeItem(key);
      }
    } catch {
      // Fallback safely to memory when web storage is unavailable
    }
    return;
  }

  const secureStore = getNativeSecureStore();
  if (secureStore && rememberMe) {
    try {
      await secureStore.setItemAsync(key, value);
    } catch {
      // Keep session alive via in-memory reference if keystore is locked
    }
  }
}

async function readValue(key: string): Promise<string | null> {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      return (
        window.sessionStorage.getItem(key) ??
        window.localStorage.getItem(key) ??
        null
      );
    } catch {
      return null;
    }
  }

  const secureStore = getNativeSecureStore();
  if (secureStore) {
    try {
      return await secureStore.getItemAsync(key);
    } catch {
      return null;
    }
  }

  return null;
}

async function deleteValue(key: string): Promise<void> {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(key);
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage errors
    }
    return;
  }

  const secureStore = getNativeSecureStore();
  if (secureStore) {
    try {
      await secureStore.deleteItemAsync(key);
    } catch {
      // Ignore keystore delete errors
    }
  }
}

export const tokenStorage = {
  async saveToken(token: string, rememberMe = true): Promise<void> {
    memoryToken = token;
    rememberSessionPref = rememberMe;
    await persistValue(TOKEN_STORAGE_KEY, token, rememberMe);
  },

  async saveTokens(
    accessToken: string,
    refreshToken?: string | null,
    rememberMe?: boolean
  ): Promise<void> {
    const persist = rememberMe ?? rememberSessionPref;
    rememberSessionPref = persist;
    memoryToken = accessToken;
    await persistValue(TOKEN_STORAGE_KEY, accessToken, persist);
    if (refreshToken) {
      memoryRefreshToken = refreshToken;
      await persistValue(REFRESH_TOKEN_STORAGE_KEY, refreshToken, persist);
    }
  },

  async getToken(): Promise<string | null> {
    if (memoryToken) return memoryToken;
    const stored = await readValue(TOKEN_STORAGE_KEY);
    if (stored) {
      memoryToken = stored;
      return stored;
    }
    return null;
  },

  async getRefreshToken(): Promise<string | null> {
    if (memoryRefreshToken) return memoryRefreshToken;
    const stored = await readValue(REFRESH_TOKEN_STORAGE_KEY);
    if (stored) {
      memoryRefreshToken = stored;
      return stored;
    }
    return null;
  },

  getRememberSession(): boolean {
    return rememberSessionPref;
  },

  async clearToken(): Promise<void> {
    memoryToken = null;
    memoryRefreshToken = null;
    await deleteValue(TOKEN_STORAGE_KEY);
    await deleteValue(REFRESH_TOKEN_STORAGE_KEY);
  },
};
