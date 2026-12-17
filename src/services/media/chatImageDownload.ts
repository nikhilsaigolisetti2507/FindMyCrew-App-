import {
  NativeEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
  Share,
} from 'react-native';
import { resolveMediaUrl } from '../api/httpClient';
import { tokenStorage } from '../storage/tokenStorage';

export interface ImageDimensions {
  width: number;
  height: number;
}

export interface ChatImageDisplayBounds {
  maxWidth?: number;
  maxHeight?: number;
  minLongSide?: number;
}

export interface GallerySavePermissionResult {
  granted: boolean;
  canAskAgain: boolean;
  message?: string;
}

export interface DownloadChatImageOptions {
  fileName?: string;
  onProgress?: (percent: number) => void;
}

export interface DownloadChatImageResult {
  success: boolean;
  fileName: string;
  locationLabel: string;
  uri?: string;
  sizeBytes?: number;
}

const DEFAULT_FALLBACK_SIZE: ImageDimensions = {
  width: 224,
  height: 168,
};

const MAX_CACHE_ENTRIES = 160;
const imageDimensionsCache = new Map<string, ImageDimensions>();

export function getCachedChatImageDimensions(
  uri: string | null | undefined
): ImageDimensions | null {
  if (!uri) return null;
  return imageDimensionsCache.get(uri) ?? null;
}

export function cacheChatImageDimensions(
  uri: string | null | undefined,
  width: number,
  height: number
): void {
  if (!uri || !Number.isFinite(width) || !Number.isFinite(height)) return;
  if (width <= 0 || height <= 0) return;

  if (imageDimensionsCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = imageDimensionsCache.keys().next().value;
    if (oldestKey) {
      imageDimensionsCache.delete(oldestKey);
    }
  }
  imageDimensionsCache.set(uri, { width, height });
}

/**
 * Computes rendered bubble dimensions for a chat photo while strictly preserving
 * its natural aspect ratio (portrait, landscape, or square — never cropping or stretching).
 */
export function computeChatImageDisplaySize(
  naturalWidth?: number | null,
  naturalHeight?: number | null,
  bounds?: ChatImageDisplayBounds
): ImageDimensions {
  const maxWidth = bounds?.maxWidth ?? 244;
  const maxHeight = bounds?.maxHeight ?? 310;
  const minLongSide = bounds?.minLongSide ?? 140;

  if (
    !naturalWidth ||
    !naturalHeight ||
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    naturalWidth <= 0 ||
    naturalHeight <= 0
  ) {
    return {
      width: Math.min(DEFAULT_FALLBACK_SIZE.width, maxWidth),
      height: Math.min(DEFAULT_FALLBACK_SIZE.height, maxHeight),
    };
  }

  const maxScale = Math.min(maxWidth / naturalWidth, maxHeight / naturalHeight);
  const currentLongSide = Math.max(naturalWidth, naturalHeight);
  const minDesiredScale = currentLongSide < minLongSide ? minLongSide / currentLongSide : maxScale;
  const scale = Math.min(maxScale, minDesiredScale);

  const renderedWidth = Math.max(72, Math.round(naturalWidth * scale));
  const renderedHeight = Math.max(72, Math.round(naturalHeight * scale));

  return {
    width: Math.min(maxWidth, renderedWidth),
    height: Math.min(maxHeight, renderedHeight),
  };
}

export function buildDownloadFileName(
  imageUrl: string,
  preferredName?: string | null
): string {
  const cleanPreferred = preferredName
    ?.trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  if (cleanPreferred && /\.(jpe?g|png|webp|gif)$/i.test(cleanPreferred)) {
    return cleanPreferred;
  }

  let ext = 'jpg';
  const cleanPath = imageUrl.split('?')[0]?.toLowerCase() ?? '';
  if (cleanPath.endsWith('.png') || imageUrl.startsWith('data:image/png')) {
    ext = 'png';
  } else if (cleanPath.endsWith('.webp') || imageUrl.startsWith('data:image/webp')) {
    ext = 'webp';
  } else if (cleanPath.endsWith('.gif') || imageUrl.startsWith('data:image/gif')) {
    ext = 'gif';
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `FindMyCrew_${stamp}.${ext}`;
}

export async function requestGallerySavePermission(): Promise<GallerySavePermissionResult> {
  if (Platform.OS !== 'android') {
    return { granted: true, canAskAgain: true };
  }

  if (!PermissionsAndroid || typeof PermissionsAndroid.request !== 'function') {
    return { granted: true, canAskAgain: true };
  }

  const apiLevel = Number(Platform.Version) || 0;
  // Android 10–12 (API 29-32) writes into MediaStore Pictures/FindMyCrew via scoped storage without READ_EXTERNAL_STORAGE;
  // API 33+ uses READ_MEDIA_IMAGES and API < 29 uses legacy WRITE_EXTERNAL_STORAGE.
  const permission =
    apiLevel >= 33
      ? PermissionsAndroid.PERMISSIONS.READ_MEDIA_IMAGES
      : apiLevel >= 29
      ? null
      : PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE;

  if (!permission) {
    return { granted: true, canAskAgain: true };
  }

  try {
    if (typeof PermissionsAndroid.check === 'function') {
      const alreadyGranted = await PermissionsAndroid.check(permission);
      if (alreadyGranted) {
        return { granted: true, canAskAgain: true };
      }
    }

    const status = await PermissionsAndroid.request(permission, {
      title: 'Photos & Storage Access',
      message:
        'FindMyCrew needs permission to save downloaded crew photos into Pictures/FindMyCrew.',
      buttonNeutral: 'Ask Me Later',
      buttonNegative: 'Deny',
      buttonPositive: 'Allow',
    });

    if (status === PermissionsAndroid.RESULTS.GRANTED) {
      return { granted: true, canAskAgain: true };
    }

    const canAskAgain = status !== PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN;
    return {
      granted: false,
      canAskAgain,
      message: canAskAgain
        ? 'Storage/photo permission was denied. Allow access to save images to Pictures/FindMyCrew.'
        : 'Storage/photo permission is disabled in Android Settings. Enable Photos access to save images to Pictures/FindMyCrew.',
    };
  } catch {
    return {
      granted: false,
      canAskAgain: true,
      message: 'Unable to verify photo storage permission on this device.',
    };
  }
}

interface FindMyCrewMediaNativeInterface {
  saveImageToPictures?: (
    imageUrl: string,
    requestedFileName: string,
    authToken: string | null
  ) => Promise<{
    uri?: string;
    fileName?: string;
    album?: string;
    sizeBytes?: number;
  }>;
  addListener?: (eventName: string) => void;
  removeListeners?: (count: number) => void;
}

export async function downloadChatImageToGallery(
  imageUrl: string,
  options?: DownloadChatImageOptions
): Promise<DownloadChatImageResult> {
  const trimmed = imageUrl?.trim();
  if (!trimmed) {
    throw new Error('No image URL available to download.');
  }

  const resolvedUrl = resolveMediaUrl(trimmed) ?? trimmed;
  const safeName = buildDownloadFileName(resolvedUrl, options?.fileName);
  const reportProgress = (value: number) => {
    options?.onProgress?.(Math.max(0, Math.min(100, Math.round(value))));
  };

  reportProgress(4);

  const permission = await requestGallerySavePermission();
  if (!permission.granted) {
    throw new Error(
      permission.message ||
        'Storage or photo media permission is required to download images.'
    );
  }

  const token = await tokenStorage.getToken().catch(() => null);

  if (Platform.OS === 'web') {
    const response = await fetch(resolvedUrl, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (!response.ok) {
      throw new Error(`Image download failed (HTTP ${response.status}).`);
    }

    let blob: Blob;
    const contentLengthHeader = response.headers?.get?.('content-length');
    const totalBytes = contentLengthHeader ? Number(contentLengthHeader) : 0;
    const reader = response.body?.getReader?.();

    if (reader) {
      const chunks: Uint8Array[] = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          if (totalBytes > 0) {
            reportProgress(10 + Math.round((received / totalBytes) * 85));
          } else {
            reportProgress(Math.min(90, 20 + chunks.length * 10));
          }
        }
      }
      const mimeType =
        response.headers?.get?.('content-type')?.split(';')[0] || 'image/jpeg';
      blob = new Blob(chunks as unknown as BlobPart[], { type: mimeType });
    } else {
      reportProgress(60);
      blob = await response.blob();
    }

    if (
      typeof document !== 'undefined' &&
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function'
    ) {
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = safeName;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => {
        URL.revokeObjectURL(objectUrl);
      }, 1500);
    }

    reportProgress(100);
    return {
      success: true,
      fileName: safeName,
      locationLabel: 'Downloads',
      sizeBytes: blob.size,
    };
  }

  if (Platform.OS === 'android') {
    const mediaModule = NativeModules?.FindMyCrewMediaModule as
      | FindMyCrewMediaNativeInterface
      | undefined;

    if (mediaModule?.saveImageToPictures) {
      const emitter = new NativeEventEmitter(
        mediaModule as unknown as {
          addListener: (eventType: string) => void;
          removeListeners: (count: number) => void;
        }
      );
      const sub = emitter.addListener(
        'onChatImageDownloadProgress',
        (evt: { url?: string; progress?: number }) => {
          if (
            evt &&
            typeof evt.progress === 'number' &&
            (!evt.url || evt.url === resolvedUrl)
          ) {
            reportProgress(evt.progress);
          }
        }
      );

      try {
        const saved = await mediaModule.saveImageToPictures(
          resolvedUrl,
          safeName,
          token ?? null
        );
        reportProgress(100);
        return {
          success: true,
          fileName: saved?.fileName || safeName,
          locationLabel: saved?.album || 'Pictures/FindMyCrew',
          uri: saved?.uri,
          sizeBytes: saved?.sizeBytes,
        };
      } finally {
        sub.remove();
      }
    }
  }

  // Fallback for iOS or Expo Go runtime without custom Android native module
  reportProgress(75);
  await Share.share({
    url: resolvedUrl,
    message: resolvedUrl,
    title: safeName,
  });
  reportProgress(100);
  return {
    success: true,
    fileName: safeName,
    locationLabel: Platform.OS === 'ios' ? 'Photos / Share Sheet' : 'Device Share',
    uri: resolvedUrl,
  };
}
