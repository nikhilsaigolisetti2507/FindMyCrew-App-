import Constants from 'expo-constants';
import { Linking, Platform } from 'react-native';
import { APP_INFO } from '../../constants/app';
import { resolveApiBaseUrl } from '../api/httpClient';

export const DEFAULT_ANDROID_APK_FILENAME = 'FindMyCrew.apk';

export interface AndroidApkAvailability {
  available: boolean;
  downloadUrl: string | null;
  infoUrl: string | null;
  filename: string;
  version: string;
  sizeBytes: number | null;
  minAndroidSdk: number;
  updatedAt: string | null;
  source: 'env' | 'backend' | 'unavailable';
  message: string;
}

export interface TriggerAndroidDownloadResult {
  started: boolean;
  available: boolean;
  downloadUrl: string | null;
  filename: string;
  reason?: string;
}

function isDisallowedInstallUrl(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  if (!lower) return true;
  // Never link to Play Store fallback or private/debug build artifacts
  if (lower.includes('play.google.com') || lower.startsWith('market://')) {
    return true;
  }
  return (
    lower.endsWith('-debug.apk') ||
    lower.includes('/debug/') ||
    lower.includes('/build/outputs/apk/') ||
    lower.includes('/android/app/build/')
  );
}

function toAbsoluteUrlIfPossible(candidate: string): string {
  const trimmed = candidate.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    if (
      typeof window !== 'undefined' &&
      window.location?.origin &&
      /^https?:\/\//i.test(window.location.origin)
    ) {
      return `${window.location.origin}${trimmed}`;
    }
    return trimmed;
  }
  return trimmed;
}

function getExplicitEnvApkUrl(): string | null {
  const extra = Constants.expoConfig?.extra as
    | { androidDownload?: { apkUrl?: string } }
    | undefined;
  const candidates = [
    process.env.EXPO_PUBLIC_ANDROID_APK_URL,
    extra?.androidDownload?.apkUrl,
  ];
  for (const raw of candidates) {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed) continue;
    if (!/^https?:\/\//i.test(trimmed) && !trimmed.startsWith('/')) continue;
    if (isDisallowedInstallUrl(trimmed)) continue;
    return toAbsoluteUrlIfPossible(trimmed);
  }
  return null;
}

export function getBackendAndroidApkUrls(): {
  downloadUrl: string;
  infoUrl: string;
} {
  const apiBase = resolveApiBaseUrl().replace(/\/+$/, '');
  const downloadUrl = toAbsoluteUrlIfPossible(`${apiBase}/app/download/android`);
  const infoUrl = toAbsoluteUrlIfPossible(`${apiBase}/app/download/android/info`);
  return { downloadUrl, infoUrl };
}

function isBackendDownloadEndpoint(url: string): boolean {
  return /\/app\/download\/android\/?(\?.*)?$/i.test(url);
}

function deriveInfoUrlFromDownloadUrl(downloadUrl: string): string | null {
  if (!isBackendDownloadEndpoint(downloadUrl)) {
    return null;
  }
  return downloadUrl.replace(/(\/app\/download\/android)\/?(\?.*)?$/i, '$1/info$2');
}

/**
 * Resolves the configured or backend-hosted Android APK URL synchronously.
 * Returns null if an unsafe/Play Store URL was supplied or on unsupported cases.
 */
export function resolveAndroidInstallUrl(): string | null {
  const explicitUrl = getExplicitEnvApkUrl();
  if (explicitUrl) {
    return explicitUrl;
  }
  if (Platform.OS === 'web') {
    return getBackendAndroidApkUrls().downloadUrl;
  }
  return null;
}

/**
 * Verifies real APK availability via backend metadata endpoint (when hosted by FindMyCrew backend)
 * or validates explicit external release URLs.
 */
export async function checkAndroidApkAvailability(
  timeoutMs = 4500
): Promise<AndroidApkAvailability> {
  const explicitUrl = getExplicitEnvApkUrl();
  const backendUrls = getBackendAndroidApkUrls();
  const targetDownloadUrl = explicitUrl || backendUrls.downloadUrl;
  const infoUrl =
    (explicitUrl ? deriveInfoUrlFromDownloadUrl(explicitUrl) : null) ||
    (!explicitUrl ? backendUrls.infoUrl : null);

  if (explicitUrl && !infoUrl) {
    return {
      available: true,
      downloadUrl: explicitUrl,
      infoUrl: null,
      filename: DEFAULT_ANDROID_APK_FILENAME,
      version: APP_INFO.version,
      sizeBytes: null,
      minAndroidSdk: 24,
      updatedAt: null,
      source: 'env',
      message: 'Verified Android APK download link configured.',
    };
  }

  if (!infoUrl || typeof fetch !== 'function') {
    return {
      available: false,
      downloadUrl: null,
      infoUrl: null,
      filename: DEFAULT_ANDROID_APK_FILENAME,
      version: APP_INFO.version,
      sizeBytes: null,
      minAndroidSdk: 24,
      updatedAt: null,
      source: 'unavailable',
      message: 'Android APK download is currently unavailable.',
    };
  }

  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const response = await fetch(infoUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!response.ok) {
      return {
        available: false,
        downloadUrl: null,
        infoUrl,
        filename: DEFAULT_ANDROID_APK_FILENAME,
        version: APP_INFO.version,
        sizeBytes: null,
        minAndroidSdk: 24,
        updatedAt: null,
        source: 'unavailable',
        message: 'Android APK download is currently unavailable on this server.',
      };
    }
    const payload = (await response.json()) as {
      available?: boolean;
      version?: string;
      filename?: string;
      downloadPath?: string;
      sizeBytes?: number | null;
      minAndroidSdk?: number;
      updatedAt?: string | null;
      message?: string;
    };

    if (!payload?.available) {
      return {
        available: false,
        downloadUrl: null,
        infoUrl,
        filename: payload?.filename || DEFAULT_ANDROID_APK_FILENAME,
        version: payload?.version || APP_INFO.version,
        sizeBytes: null,
        minAndroidSdk: payload?.minAndroidSdk ?? 24,
        updatedAt: null,
        source: 'unavailable',
        message:
          payload?.message ||
          'Android APK download is currently unavailable. Please ask the host to publish FindMyCrew.apk.',
      };
    }

    return {
      available: true,
      downloadUrl: targetDownloadUrl,
      infoUrl,
      filename: payload.filename || DEFAULT_ANDROID_APK_FILENAME,
      version: payload.version || APP_INFO.version,
      sizeBytes: typeof payload.sizeBytes === 'number' ? payload.sizeBytes : null,
      minAndroidSdk: payload.minAndroidSdk ?? 24,
      updatedAt: payload.updatedAt ?? null,
      source: explicitUrl ? 'env' : 'backend',
      message: payload.message || 'FindMyCrew Android release APK ready to download.',
    };
  } catch {
    return {
      available: false,
      downloadUrl: null,
      infoUrl,
      filename: DEFAULT_ANDROID_APK_FILENAME,
      version: APP_INFO.version,
      sizeBytes: null,
      minAndroidSdk: 24,
      updatedAt: null,
      source: 'unavailable',
      message:
        'Unable to verify Android APK download from the server right now. Check server connection and try again.',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function triggerAndroidApkDownload(): Promise<TriggerAndroidDownloadResult> {
  const availability = await checkAndroidApkAvailability();
  if (!availability.available || !availability.downloadUrl) {
    return {
      started: false,
      available: false,
      downloadUrl: null,
      filename: availability.filename,
      reason: availability.message,
    };
  }

  const downloadUrl = availability.downloadUrl;
  const filename = availability.filename || DEFAULT_ANDROID_APK_FILENAME;

  if (
    Platform.OS === 'web' &&
    typeof document !== 'undefined' &&
    typeof document.createElement === 'function'
  ) {
    const anchor = document.createElement('a');
    anchor.href = downloadUrl;
    anchor.download = filename;
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body?.appendChild?.(anchor);
    anchor.click();
    document.body?.removeChild?.(anchor);
    return {
      started: true,
      available: true,
      downloadUrl,
      filename,
    };
  }

  try {
    const canOpen = await Linking.canOpenURL(downloadUrl);
    if (!canOpen) {
      return {
        started: false,
        available: true,
        downloadUrl,
        filename,
        reason: 'Unable to open the APK download link on this device.',
      };
    }
    await Linking.openURL(downloadUrl);
    return {
      started: true,
      available: true,
      downloadUrl,
      filename,
    };
  } catch {
    return {
      started: false,
      available: true,
      downloadUrl,
      filename,
      reason: 'Could not start APK download. Please check your connection and try again.',
    };
  }
}
