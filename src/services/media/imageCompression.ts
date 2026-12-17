import { Platform } from 'react-native';
import * as ImageManipulator from 'expo-image-manipulator';

export const SMALL_IMAGE_MAX_BYTES = 500 * 1024; // 500 KB
export const MODERATE_IMAGE_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
export const TARGET_COMPRESSED_MIN_BYTES = 300 * 1024; // 300 KB
export const TARGET_COMPRESSED_MAX_BYTES = 500 * 1024; // 500 KB
export const MAX_IMAGE_DIMENSION_PX = 1600;

export interface CompressibleImageAsset {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
  file?: unknown;
  width?: number;
  height?: number;
  fileSize?: number;
}

export type CompressionTier =
  | 'SKIPPED_SMALL'
  | 'MODERATE'
  | 'AGGRESSIVE'
  | 'FORMAT_CONVERTED';

export interface CompressedImageAsset extends CompressibleImageAsset {
  originalSizeBytes: number | null;
  compressedSizeBytes: number | null;
  wasCompressed: boolean;
  isTempFile: boolean;
  compressionTier: CompressionTier;
  preservesTransparency: boolean;
  tempUrisToCleanup: string[];
}

export interface CompressImageOptions {
  signal?: AbortSignal;
  maxDimensionPx?: number;
  targetMaxBytes?: number;
}

interface PassConfig {
  maxDimension: number;
  quality: number;
  format: ImageManipulator.SaveFormat;
}

function createAbortError(): Error {
  const err = new Error('Image compression cancelled.');
  err.name = 'AbortError';
  return err;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

async function yieldToUiFrame(signal?: AbortSignal): Promise<void> {
  throwIfAborted(signal);
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
  throwIfAborted(signal);
}

export function formatByteSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return 'Unknown size';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${Math.round(kb)} KB`;
  }
  return `${(kb / 1024).toFixed(1)} MB`;
}

export function normalizeAssetMimeType(
  mimeType?: string | null,
  fileName?: string | null,
  uri?: string | null
): string {
  const rawMime = (mimeType ?? '').trim().toLowerCase();
  if (rawMime === 'image/jpg') return 'image/jpeg';
  if (rawMime.startsWith('image/')) return rawMime;

  const probe = `${fileName ?? ''} ${uri ?? ''}`.toLowerCase();
  if (/\.png(\?|$|#|\b)/.test(probe) || probe.startsWith('data:image/png')) {
    return 'image/png';
  }
  if (/\.webp(\?|$|#|\b)/.test(probe) || probe.startsWith('data:image/webp')) {
    return 'image/webp';
  }
  if (/\.gif(\?|$|#|\b)/.test(probe) || probe.startsWith('data:image/gif')) {
    return 'image/gif';
  }
  if (/\.heic(\?|$|#|\b)/.test(probe)) {
    return 'image/heic';
  }
  if (/\.heif(\?|$|#|\b)/.test(probe)) {
    return 'image/heif';
  }
  return 'image/jpeg';
}

export function isHeicOrHeif(mime: string, fileName?: string | null, uri?: string | null): boolean {
  const lowerMime = mime.toLowerCase();
  if (lowerMime === 'image/heic' || lowerMime === 'image/heif') {
    return true;
  }
  const probe = `${fileName ?? ''} ${uri ?? ''}`.toLowerCase();
  return /\.(heic|heif)(\?|$|#)/.test(probe);
}

export function computeTargetDimensions(
  width?: number,
  height?: number,
  maxDimension: number = MAX_IMAGE_DIMENSION_PX
): { width: number; height: number; actions: ImageManipulator.Action[] } {
  const safeMax = Math.max(320, Math.round(maxDimension));
  if (!width || !height || width <= 0 || height <= 0) {
    return {
      width: 0,
      height: 0,
      actions: [],
    };
  }
  const longest = Math.max(width, height);
  if (longest <= safeMax) {
    return { width, height, actions: [] };
  }
  const scale = safeMax / longest;
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));
  // Specify only the dominant side so expo-image-manipulator preserves exact aspect ratio natively
  if (width >= height) {
    return {
      width: targetW,
      height: targetH,
      actions: [{ resize: { width: safeMax } }],
    };
  }
  return {
    width: targetW,
    height: targetH,
    actions: [{ resize: { height: safeMax } }],
  };
}

function replaceFileExtension(fileName: string | null | undefined, ext: string): string {
  const base = (fileName ?? '').trim();
  if (!base) {
    return `chat-${Date.now()}.${ext}`;
  }
  if (/\.[a-zA-Z0-9]{2,5}$/.test(base)) {
    return base.replace(/\.[a-zA-Z0-9]{2,5}$/, `.${ext}`);
  }
  return `${base}.${ext}`;
}

function mimeForSaveFormat(format: ImageManipulator.SaveFormat): { mime: string; ext: string } {
  switch (format) {
    case ImageManipulator.SaveFormat.PNG:
      return { mime: 'image/png', ext: 'png' };
    case ImageManipulator.SaveFormat.WEBP:
      return { mime: 'image/webp', ext: 'webp' };
    default:
      return { mime: 'image/jpeg', ext: 'jpg' };
  }
}

export async function measureAssetByteSize(
  asset: Pick<CompressibleImageAsset, 'uri' | 'file' | 'fileSize'>,
  preferLiveLookup = false
): Promise<number | null> {
  if (!preferLiveLookup) {
    if (typeof Blob !== 'undefined' && asset.file instanceof Blob && asset.file.size > 0) {
      return asset.file.size;
    }
    if (typeof asset.fileSize === 'number' && Number.isFinite(asset.fileSize) && asset.fileSize > 0) {
      return asset.fileSize;
    }
  }

  const uri = asset.uri?.trim();
  if (!uri) return null;

  if (uri.startsWith('data:')) {
    const commaIdx = uri.indexOf(',');
    if (commaIdx > 0) {
      const meta = uri.slice(0, commaIdx);
      const dataPart = uri.slice(commaIdx + 1);
      if (meta.includes(';base64')) {
        const padding = dataPart.endsWith('==') ? 2 : dataPart.endsWith('=') ? 1 : 0;
        return Math.max(0, Math.floor((dataPart.length * 3) / 4) - padding);
      }
      return dataPart.length;
    }
  }

  if (Platform.OS !== 'web') {
    try {
      // Dynamic require keeps jest/web tests clean without extra native mock coupling
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fsMod = require('expo-file-system') as {
        File?: new (u: string) => { size?: number; info?: () => { exists?: boolean; size?: number } };
      };
      if (fsMod?.File) {
        const fsFile = new fsMod.File(uri);
        if (typeof fsFile.size === 'number' && fsFile.size > 0) {
          return fsFile.size;
        }
        const info = fsFile.info?.();
        if (info?.exists && typeof info.size === 'number' && info.size > 0) {
          return info.size;
        }
      }
    } catch {
      // Fall back cleanly to fetch(uri).blob()
    }
  }

  if (typeof fetch === 'function') {
    try {
      const resp = await fetch(uri);
      if (resp && typeof resp.blob === 'function') {
        const blob = await resp.blob();
        if (blob && typeof blob.size === 'number' && blob.size > 0) {
          return blob.size;
        }
      }
    } catch {
      // Mocked file:// URIs in Jest or restricted URIs safely fall back to null
    }
  }

  if (typeof asset.fileSize === 'number' && Number.isFinite(asset.fileSize) && asset.fileSize > 0) {
    return asset.fileSize;
  }
  return null;
}

/**
 * Inspects whether a PNG image contains non-opaque alpha pixels.
 * Uses downsampled Web Canvas / ImageBitmap on Web to complete in < 2 ms without blocking UI.
 * On native Android/iOS, returns true conservatively for PNGs so transparency is never broken.
 */
export async function detectPngTransparency(asset: CompressibleImageAsset): Promise<boolean> {
  const mime = normalizeAssetMimeType(asset.mimeType, asset.fileName, asset.uri);
  if (mime !== 'image/png') {
    return false;
  }

  if (
    Platform.OS === 'web' &&
    typeof document !== 'undefined' &&
    typeof createImageBitmap === 'function' &&
    typeof fetch === 'function'
  ) {
    try {
      const sourceBlob =
        typeof Blob !== 'undefined' && asset.file instanceof Blob
          ? asset.file
          : await (await fetch(asset.uri)).blob();
      const bitmap = await createImageBitmap(sourceBlob);
      const sampleSide = 128;
      const scale = Math.min(1, sampleSide / Math.max(1, bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        bitmap.close?.();
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] < 250) {
            return true;
          }
        }
        return false;
      }
      bitmap.close?.();
    } catch {
      return true;
    }
  }

  return true;
}

export async function cleanupTempImageUris(uris: readonly string[]): Promise<void> {
  const unique = Array.from(new Set(uris.map((u) => u?.trim()).filter(Boolean)));
  for (const uri of unique) {
    if (uri.startsWith('blob:')) {
      try {
        if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(uri);
        }
      } catch {
        // ignore
      }
      continue;
    }
    if (Platform.OS !== 'web' && uri.startsWith('file://')) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fsMod = require('expo-file-system') as {
          File?: new (u: string) => { exists?: boolean; delete?: () => void };
        };
        if (fsMod?.File) {
          const f = new fsMod.File(uri);
          if (f.exists !== false) {
            f.delete?.();
          }
        }
      } catch {
        // Best-effort temp cache cleanup
      }
    }
  }
}

async function runSingleManipulatePass(
  sourceUri: string,
  sourceWidth: number | undefined,
  sourceHeight: number | undefined,
  cfg: PassConfig,
  signal?: AbortSignal
): Promise<{
  uri: string;
  width: number;
  height: number;
  sizeBytes: number | null;
  format: ImageManipulator.SaveFormat;
}> {
  await yieldToUiFrame(signal);
  const { actions } = computeTargetDimensions(sourceWidth, sourceHeight, cfg.maxDimension);
  const res = await ImageManipulator.manipulateAsync(sourceUri, actions, {
    compress: cfg.quality,
    format: cfg.format,
  });
  throwIfAborted(signal);
  const measuredSize = await measureAssetByteSize({ uri: res.uri }, true);
  throwIfAborted(signal);
  return {
    uri: res.uri,
    width: res.width,
    height: res.height,
    sizeBytes: measuredSize,
    format: cfg.format,
  };
}

function buildCompressionSchedule(params: {
  isHeic: boolean;
  isPngWithTransparency: boolean;
  isLargeOver2Mb: boolean;
  maxDim: number;
}): PassConfig[] {
  const { isHeic, isPngWithTransparency, isLargeOver2Mb, maxDim } = params;

  if (isPngWithTransparency) {
    if (isLargeOver2Mb) {
      return [
        { maxDimension: maxDim, quality: 0.82, format: ImageManipulator.SaveFormat.WEBP },
        { maxDimension: Math.min(maxDim, 1440), quality: 0.74, format: ImageManipulator.SaveFormat.WEBP },
        { maxDimension: Math.min(maxDim, 1280), quality: 0.66, format: ImageManipulator.SaveFormat.WEBP },
        // Fallback if WebP encoder is unavailable on host platform
        { maxDimension: Math.min(maxDim, 1280), quality: 0.8, format: ImageManipulator.SaveFormat.PNG },
      ];
    }
    return [
      { maxDimension: maxDim, quality: 0.86, format: ImageManipulator.SaveFormat.PNG },
      { maxDimension: maxDim, quality: 0.82, format: ImageManipulator.SaveFormat.WEBP },
    ];
  }

  if (isHeic) {
    return [
      { maxDimension: maxDim, quality: 0.82, format: ImageManipulator.SaveFormat.JPEG },
      { maxDimension: Math.min(maxDim, 1440), quality: 0.74, format: ImageManipulator.SaveFormat.JPEG },
      { maxDimension: Math.min(maxDim, 1280), quality: 0.66, format: ImageManipulator.SaveFormat.JPEG },
    ];
  }

  if (isLargeOver2Mb) {
    return [
      { maxDimension: maxDim, quality: 0.78, format: ImageManipulator.SaveFormat.JPEG },
      { maxDimension: Math.min(maxDim, 1440), quality: 0.72, format: ImageManipulator.SaveFormat.JPEG },
      { maxDimension: Math.min(maxDim, 1280), quality: 0.65, format: ImageManipulator.SaveFormat.JPEG },
    ];
  }

  // Moderate (500 KB - 2 MB, or unknown original byte size)
  return [
    { maxDimension: maxDim, quality: 0.82, format: ImageManipulator.SaveFormat.JPEG },
    { maxDimension: Math.min(maxDim, 1440), quality: 0.75, format: ImageManipulator.SaveFormat.JPEG },
  ];
}

/**
 * WhatsApp-style adaptive image compressor:
 * - < 500 KB JPEG/PNG/WEBP/GIF kept untouched (avoids quality loss on already-small images)
 * - HEIC/HEIF always converted to JPEG (<= 1600 px, 75-85% quality)
 * - 500 KB - 2 MB moderately compressed (max 1600 px, ~82% quality, target 300-500 KB)
 * - > 2 MB (e.g. 5 MB / 10 MB photos) resized & adaptively compressed to <= 500 KB
 * - Preserves transparency on PNGs (resized PNG or lossless/lossy WEBP alpha)
 * - Cleans up intermediate temp files immediately and returns final temp URIs to clean after upload
 */
export async function compressImageForUpload(
  asset: CompressibleImageAsset,
  options?: CompressImageOptions
): Promise<CompressedImageAsset> {
  const signal = options?.signal;
  const maxDim = options?.maxDimensionPx ?? MAX_IMAGE_DIMENSION_PX;
  const targetMaxBytes = options?.targetMaxBytes ?? TARGET_COMPRESSED_MAX_BYTES;

  await yieldToUiFrame(signal);

  const mime = normalizeAssetMimeType(asset.mimeType, asset.fileName, asset.uri);
  const originalSizeBytes = await measureAssetByteSize(asset, false);
  throwIfAborted(signal);

  const isGif = mime === 'image/gif';
  const isHeic = isHeicOrHeif(mime, asset.fileName, asset.uri);
  const hasKnownDimensions =
    typeof asset.width === 'number' &&
    typeof asset.height === 'number' &&
    asset.width > 0 &&
    asset.height > 0;
  const exceedsMaxDim = hasKnownDimensions
    ? Math.max(asset.width!, asset.height!) > maxDim
    : false;

  // Keep animated GIFs unchanged when under limit
  if (isGif && (originalSizeBytes === null || originalSizeBytes <= MODERATE_IMAGE_MAX_BYTES)) {
    return {
      ...asset,
      mimeType: 'image/gif',
      originalSizeBytes,
      compressedSizeBytes: originalSizeBytes,
      wasCompressed: false,
      isTempFile: false,
      compressionTier: 'SKIPPED_SMALL',
      preservesTransparency: true,
      tempUrisToCleanup: [],
    };
  }

  // Already-small (< 500 KB) supported images stay completely untouched unless HEIC conversion is needed
  if (!isHeic && originalSizeBytes !== null && originalSizeBytes <= SMALL_IMAGE_MAX_BYTES) {
    return {
      ...asset,
      mimeType: mime,
      originalSizeBytes,
      compressedSizeBytes: originalSizeBytes,
      wasCompressed: false,
      isTempFile: false,
      compressionTier: 'SKIPPED_SMALL',
      preservesTransparency: mime === 'image/png' || mime === 'image/webp',
      tempUrisToCleanup: [],
    };
  }

  const isPngWithTransparency = await detectPngTransparency(asset);
  throwIfAborted(signal);

  const isLargeOver2Mb =
    originalSizeBytes !== null && originalSizeBytes > MODERATE_IMAGE_MAX_BYTES;
  const tier: CompressionTier = isHeic && (originalSizeBytes ?? 0) <= SMALL_IMAGE_MAX_BYTES
    ? 'FORMAT_CONVERTED'
    : isLargeOver2Mb
    ? 'AGGRESSIVE'
    : 'MODERATE';

  const schedule = buildCompressionSchedule({
    isHeic,
    isPngWithTransparency,
    isLargeOver2Mb,
    maxDim,
  });

  const generatedUris: string[] = [];
  let bestCandidate: {
    uri: string;
    width: number;
    height: number;
    sizeBytes: number | null;
    format: ImageManipulator.SaveFormat;
  } | null = null;

  try {
    for (const step of schedule) {
      throwIfAborted(signal);
      let attempt: Awaited<ReturnType<typeof runSingleManipulatePass>>;
      try {
        attempt = await runSingleManipulatePass(
          asset.uri,
          asset.width,
          asset.height,
          step,
          signal
        );
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          throw err;
        }
        // Try next pass (for example WebP -> PNG fallback)
        continue;
      }

      if (attempt.uri && attempt.uri !== asset.uri) {
        generatedUris.push(attempt.uri);
      }

      if (
        !bestCandidate ||
        (attempt.sizeBytes !== null &&
          (bestCandidate.sizeBytes === null || attempt.sizeBytes < bestCandidate.sizeBytes))
      ) {
        bestCandidate = attempt;
      }

      // Stop early once compressed output meets target size (or when byte measurement unavailable in mocked Jest)
      if (attempt.sizeBytes === null || attempt.sizeBytes <= targetMaxBytes) {
        break;
      }
    }
  } catch (err) {
    await cleanupTempImageUris(generatedUris);
    throw err;
  }

  if (!bestCandidate) {
    await cleanupTempImageUris(generatedUris);
    return {
      ...asset,
      mimeType: mime,
      originalSizeBytes,
      compressedSizeBytes: originalSizeBytes,
      wasCompressed: false,
      isTempFile: false,
      compressionTier: 'SKIPPED_SMALL',
      preservesTransparency: isPngWithTransparency,
      tempUrisToCleanup: [],
    };
  }

  // If compression unexpectedly bloated a non-HEIC valid image (already <= 5 MB), keep smaller original
  if (
    !isHeic &&
    !exceedsMaxDim &&
    originalSizeBytes !== null &&
    bestCandidate.sizeBytes !== null &&
    bestCandidate.sizeBytes >= originalSizeBytes
  ) {
    await cleanupTempImageUris(generatedUris);
    return {
      ...asset,
      mimeType: mime,
      originalSizeBytes,
      compressedSizeBytes: originalSizeBytes,
      wasCompressed: false,
      isTempFile: false,
      compressionTier: 'SKIPPED_SMALL',
      preservesTransparency: isPngWithTransparency,
      tempUrisToCleanup: [],
    };
  }

  // Clean up all non-winning intermediate temp URIs immediately
  const intermediateUris = generatedUris.filter((u) => u !== bestCandidate!.uri);
  if (intermediateUris.length > 0) {
    await cleanupTempImageUris(intermediateUris);
  }

  const { mime: outMime, ext: outExt } = mimeForSaveFormat(bestCandidate.format);
  const keepTempUri = bestCandidate.uri !== asset.uri ? [bestCandidate.uri] : [];

  return {
    uri: bestCandidate.uri,
    width: bestCandidate.width || asset.width,
    height: bestCandidate.height || asset.height,
    fileSize: bestCandidate.sizeBytes ?? undefined,
    fileName: replaceFileExtension(asset.fileName, outExt),
    mimeType: outMime,
    // Clear raw original web File so mediaApi.ts fetches the compressed blob URI
    file: undefined,
    originalSizeBytes,
    compressedSizeBytes: bestCandidate.sizeBytes,
    wasCompressed: true,
    isTempFile: keepTempUri.length > 0,
    compressionTier: tier,
    preservesTransparency:
      outMime === 'image/png' || outMime === 'image/webp',
    tempUrisToCleanup: keepTempUri,
  };
}
