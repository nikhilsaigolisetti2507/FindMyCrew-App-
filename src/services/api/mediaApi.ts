import { Platform } from 'react-native';
import { UploadedMediaResponse } from '../../types';
import { tokenStorage } from '../storage/tokenStorage';
import {
  ApiRequestError,
  refreshAccessTokenSingleFlight,
  resolveApiBaseUrl,
} from './httpClient';

export interface ImageUploadAsset {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
  file?: unknown;
  fileSize?: number;
}

export type MediaCategory = 'CHAT_PHOTO' | 'AVATAR';

export interface UploadImageOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export function createUploadCancelledError(): ApiRequestError {
  return new ApiRequestError(
    'Upload cancelled.',
    0,
    false,
    undefined,
    undefined,
    'UPLOAD_CANCELLED'
  );
}

export function isUploadCancelledError(err: unknown): boolean {
  if (err instanceof ApiRequestError && err.code === 'UPLOAD_CANCELLED') {
    return true;
  }
  return Boolean(
    err &&
      typeof err === 'object' &&
      (err as { name?: string }).name === 'AbortError'
  );
}

async function buildUploadFormData(
  asset: ImageUploadAsset,
  category: MediaCategory,
  signal?: AbortSignal
): Promise<FormData> {
  if (signal?.aborted) {
    throw createUploadCancelledError();
  }
  const formData = new FormData();
  const safeType =
    asset.mimeType?.trim().toLowerCase() === 'image/jpg'
      ? 'image/jpeg'
      : asset.mimeType?.trim() || 'image/jpeg';
  const ext = safeType.includes('png')
    ? 'png'
    : safeType.includes('webp')
    ? 'webp'
    : safeType.includes('gif')
    ? 'gif'
    : 'jpg';
  const safeName = asset.fileName?.trim() || `upload-${Date.now()}.${ext}`;

  if (Platform.OS === 'web') {
    const webAsset = asset.file;
    if (typeof Blob !== 'undefined' && webAsset instanceof Blob) {
      formData.append('file', webAsset, safeName);
    } else {
      const blobResp = await fetch(asset.uri, signal ? { signal } : undefined);
      const blob = await blobResp.blob();
      if (signal?.aborted) {
        throw createUploadCancelledError();
      }
      formData.append('file', blob, safeName);
    }
  } else {
    formData.append('file', {
      uri: asset.uri,
      name: safeName,
      type: safeType,
    } as unknown as Blob);
  }

  formData.append('category', category);
  return formData;
}

function parseErrorPayload(rawText: string, status: number): ApiRequestError {
  try {
    const parsed = JSON.parse(rawText) as { code?: string; message?: string };
    return new ApiRequestError(
      parsed.message || `Upload failed (${status}).`,
      status,
      false,
      undefined,
      status === 401 ? 'UNAUTHORIZED' : 'VALIDATION_ERROR',
      parsed.code
    );
  } catch {
    return new ApiRequestError(`Upload failed (${status}).`, status, false);
  }
}

function sendViaXhr(
  url: string,
  token: string,
  formData: FormData,
  onProgress?: (pct: number) => void,
  options?: UploadImageOptions
): Promise<UploadedMediaResponse> {
  const signal = options?.signal;
  if (signal?.aborted) {
    return Promise.reject(createUploadCancelledError());
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;

    const cleanupSignal = () => {
      if (signal) {
        signal.removeEventListener('abort', onAbortSignal);
      }
    };

    const fail = (err: ApiRequestError) => {
      if (settled) return;
      settled = true;
      cleanupSignal();
      reject(err);
    };

    const onAbortSignal = () => {
      try {
        xhr.abort();
      } catch {
        // ignore abort failures on completed XHR
      }
      fail(createUploadCancelledError());
    };

    if (signal) {
      signal.addEventListener('abort', onAbortSignal, { once: true });
    }

    xhr.open('POST', url);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = Math.max(30000, Math.min(180000, options?.timeoutMs ?? 90000));

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (event) => {
        if (settled) return;
        if (event.lengthComputable && event.total > 0) {
          const pct = Math.min(99, Math.max(5, Math.round((event.loaded / event.total) * 100)));
          onProgress(pct);
        }
      };
    }

    xhr.onload = () => {
      if (settled) return;
      const raw = xhr.responseText || '';
      if (xhr.status >= 200 && xhr.status < 300) {
        settled = true;
        cleanupSignal();
        onProgress?.(100);
        try {
          resolve(JSON.parse(raw) as UploadedMediaResponse);
        } catch {
          reject(new ApiRequestError('Invalid response from media upload server.', xhr.status, false));
        }
      } else {
        fail(parseErrorPayload(raw, xhr.status));
      }
    };

    xhr.onabort = () => {
      fail(createUploadCancelledError());
    };

    xhr.onerror = () => {
      fail(
        new ApiRequestError(
          'Unable to upload image right now. Check your connection and try again.',
          0,
          true,
          undefined,
          undefined,
          'BACKEND_UNAVAILABLE'
        )
      );
    };

    xhr.ontimeout = () => {
      fail(
        new ApiRequestError(
          'Image upload timed out. Try a smaller photo or check your network.',
          0,
          true,
          undefined,
          undefined,
          'TIMEOUT'
        )
      );
    };

    xhr.send(formData);
  });
}

async function sendOnce(
  url: string,
  token: string,
  asset: ImageUploadAsset,
  category: MediaCategory,
  onProgress?: (pct: number) => void,
  options?: UploadImageOptions
): Promise<UploadedMediaResponse> {
  const signal = options?.signal;
  const formData = await buildUploadFormData(asset, category, signal);

  if (typeof XMLHttpRequest !== 'undefined') {
    return sendViaXhr(url, token, formData, onProgress, options);
  }

  onProgress?.(25);
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: formData,
    ...(signal ? { signal } : {}),
  });
  const text = await res.text();
  if (!res.ok) {
    throw parseErrorPayload(text, res.status);
  }
  onProgress?.(100);
  return JSON.parse(text) as UploadedMediaResponse;
}

export const mediaApiService = {
  async uploadImage(
    asset: ImageUploadAsset,
    category: MediaCategory,
    onProgress?: (pct: number) => void,
    options?: UploadImageOptions
  ): Promise<UploadedMediaResponse> {
    if (!asset?.uri?.trim()) {
      throw new ApiRequestError(
        'Select an image before uploading.',
        400,
        false,
        undefined,
        'VALIDATION_ERROR',
        'INVALID_MEDIA'
      );
    }
    if (options?.signal?.aborted) {
      throw createUploadCancelledError();
    }

    const baseUrl = resolveApiBaseUrl();
    const url = `${baseUrl}/media/upload`;
    let token = await tokenStorage.getToken();
    if (!token) {
      throw new ApiRequestError(
        'Please sign in before uploading images.',
        401,
        false,
        undefined,
        'UNAUTHORIZED',
        'UNAUTHORIZED'
      );
    }

    onProgress?.(5);
    try {
      return await sendOnce(url, token, asset, category, onProgress, options);
    } catch (err) {
      if (isUploadCancelledError(err)) {
        throw createUploadCancelledError();
      }
      if (err instanceof ApiRequestError && err.status === 401 && !options?.signal?.aborted) {
        const refreshed = await refreshAccessTokenSingleFlight();
        if (refreshed) {
          token = refreshed;
          return sendOnce(url, token, asset, category, onProgress, options);
        }
      }
      throw err;
    }
  },
};
