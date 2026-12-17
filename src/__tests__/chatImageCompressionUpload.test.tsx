import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '../context';
import { ChatMediaPickerModal } from '../components/chat/ChatMediaPickerModal';
import { mediaApiService, isUploadCancelledError } from '../services';
import { tokenStorage } from '../services/storage/tokenStorage';
import {
  compressImageForUpload,
  computeTargetDimensions,
  formatByteSize,
  SMALL_IMAGE_MAX_BYTES,
  TARGET_COMPRESSED_MAX_BYTES,
} from '../services/media/imageCompression';

const SafeMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

describe('Smart WhatsApp-Style Chat Image Compression & Upload UX', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('keeps 200 KB JPEG and 200 KB transparent PNG unchanged without unnecessary re-encoding', async () => {
    const manipulateSpy = jest.spyOn(ImageManipulator, 'manipulateAsync');

    const smallJpeg = await compressImageForUpload({
      uri: 'file:///tmp/small-200kb.jpg',
      fileName: 'small-200kb.jpg',
      mimeType: 'image/jpeg',
      width: 1080,
      height: 810,
      fileSize: 200 * 1024,
    });

    expect(smallJpeg.wasCompressed).toBe(false);
    expect(smallJpeg.compressionTier).toBe('SKIPPED_SMALL');
    expect(smallJpeg.compressedSizeBytes).toBe(200 * 1024);
    expect(smallJpeg.mimeType).toBe('image/jpeg');

    const smallPng = await compressImageForUpload({
      uri: 'file:///tmp/logo-200kb.png',
      fileName: 'logo-200kb.png',
      mimeType: 'image/png',
      width: 800,
      height: 600,
      fileSize: 200 * 1024,
    });

    expect(smallPng.wasCompressed).toBe(false);
    expect(smallPng.compressionTier).toBe('SKIPPED_SMALL');
    expect(smallPng.preservesTransparency).toBe(true);
    expect(smallPng.mimeType).toBe('image/png');
    expect(manipulateSpy).not.toHaveBeenCalled();
  });

  it('compresses 1 MB image moderately to 300-500 KB range while keeping <= 1600px dimensions and aspect ratio', async () => {
    const mockFetch = jest.fn(async (uri: string) => ({
      blob: async () => ({
        size: uri.includes('compressed-1mb') ? 360 * 1024 : 1024 * 1024,
      }),
    }));
    (globalThis as unknown as { fetch: unknown }).fetch = mockFetch;

    const manipulateSpy = jest
      .spyOn(ImageManipulator, 'manipulateAsync')
      .mockResolvedValueOnce({
        uri: 'file:///cache/compressed-1mb.jpg',
        width: 1600,
        height: 1200,
      });

    const result = await compressImageForUpload({
      uri: 'file:///gallery/photo-1mb.jpg',
      fileName: 'photo-1mb.jpg',
      mimeType: 'image/jpeg',
      width: 2400,
      height: 1800,
      fileSize: 1024 * 1024,
    });

    expect(manipulateSpy).toHaveBeenCalledWith(
      'file:///gallery/photo-1mb.jpg',
      [{ resize: { width: 1600 } }],
      expect.objectContaining({
        compress: 0.82,
        format: ImageManipulator.SaveFormat.JPEG,
      })
    );
    expect(result.wasCompressed).toBe(true);
    expect(result.compressionTier).toBe('MODERATE');
    expect(result.width).toBe(1600);
    expect(result.height).toBe(1200);
    expect(result.compressedSizeBytes).toBe(360 * 1024);
    expect(result.compressedSizeBytes!).toBeLessThanOrEqual(TARGET_COMPRESSED_MAX_BYTES);
    expect(result.file).toBeUndefined();
    expect(result.tempUrisToCleanup).toEqual(['file:///cache/compressed-1mb.jpg']);
  });

  it('adaptively compresses 5 MB portrait and 10 MB high-res camera photos to <= 500 KB and cleans up intermediate files', async () => {
    const sizeMap: Record<string, number> = {
      'file:///cache/pass1-5mb.jpg': 720 * 1024,
      'file:///cache/pass2-5mb.jpg': 410 * 1024,
      'file:///cache/pass1-10mb.jpg': 1100 * 1024,
      'file:///cache/pass2-10mb.jpg': 640 * 1024,
      'file:///cache/pass3-10mb.jpg': 390 * 1024,
    };
    (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async (uri: string) => ({
      blob: async () => ({ size: sizeMap[uri] ?? 390 * 1024 }),
    }));

    const manipulateSpy = jest
      .spyOn(ImageManipulator, 'manipulateAsync')
      // 5 MB portrait (3000 x 4000) -> 2 passes
      .mockResolvedValueOnce({
        uri: 'file:///cache/pass1-5mb.jpg',
        width: 1200,
        height: 1600,
      })
      .mockResolvedValueOnce({
        uri: 'file:///cache/pass2-5mb.jpg',
        width: 1080,
        height: 1440,
      })
      // 10 MB camera shot (4032 x 3024) -> 3 passes
      .mockResolvedValueOnce({
        uri: 'file:///cache/pass1-10mb.jpg',
        width: 1600,
        height: 1200,
      })
      .mockResolvedValueOnce({
        uri: 'file:///cache/pass2-10mb.jpg',
        width: 1440,
        height: 1080,
      })
      .mockResolvedValueOnce({
        uri: 'file:///cache/pass3-10mb.jpg',
        width: 1280,
        height: 960,
      });

    const fiveMb = await compressImageForUpload({
      uri: 'file:///gallery/portrait-5mb.jpg',
      fileName: 'portrait-5mb.jpg',
      mimeType: 'image/jpeg',
      width: 3000,
      height: 4000,
      fileSize: 5 * 1024 * 1024,
    });

    expect(fiveMb.compressionTier).toBe('AGGRESSIVE');
    expect(fiveMb.compressedSizeBytes).toBe(410 * 1024);
    expect(fiveMb.compressedSizeBytes!).toBeLessThanOrEqual(SMALL_IMAGE_MAX_BYTES);
    expect(manipulateSpy.mock.calls[0][1]).toEqual([{ resize: { height: 1600 } }]);
    expect(fiveMb.tempUrisToCleanup).toEqual(['file:///cache/pass2-5mb.jpg']);

    const tenMb = await compressImageForUpload({
      uri: 'file:///camera/highres-10mb.jpg',
      fileName: 'highres-10mb.jpg',
      mimeType: 'image/jpeg',
      width: 4032,
      height: 3024,
      fileSize: 10 * 1024 * 1024,
    });

    expect(tenMb.compressionTier).toBe('AGGRESSIVE');
    expect(tenMb.compressedSizeBytes).toBe(390 * 1024);
    expect(tenMb.compressedSizeBytes!).toBeLessThanOrEqual(TARGET_COMPRESSED_MAX_BYTES);
    expect(tenMb.tempUrisToCleanup).toEqual(['file:///cache/pass3-10mb.jpg']);
    expect(formatByteSize(tenMb.originalSizeBytes)).toBe('10.0 MB');
    expect(formatByteSize(tenMb.compressedSizeBytes)).toBe('390 KB');
  });

  it('preserves PNG transparency using PNG/WEBP and converts HEIC photos cleanly to JPEG', async () => {
    const sizeMap: Record<string, number> = {
      'file:///cache/transparent.webp': 320 * 1024,
      'file:///cache/converted-heic.jpg': 350 * 1024,
    };
    (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async (uri: string) => ({
      blob: async () => ({ size: sizeMap[uri] ?? 320 * 1024 }),
    }));

    const manipulateSpy = jest
      .spyOn(ImageManipulator, 'manipulateAsync')
      .mockResolvedValueOnce({
        uri: 'file:///cache/transparent.webp',
        width: 1600,
        height: 1200,
      })
      .mockResolvedValueOnce({
        uri: 'file:///cache/converted-heic.jpg',
        width: 1600,
        height: 1200,
      });

    const pngResult = await compressImageForUpload({
      uri: 'file:///gallery/diagram-3mb.png',
      fileName: 'diagram-3mb.png',
      mimeType: 'image/png',
      width: 3200,
      height: 2400,
      fileSize: 3 * 1024 * 1024,
    });

    expect(pngResult.mimeType).toBe('image/webp');
    expect(pngResult.preservesTransparency).toBe(true);
    expect(pngResult.fileName).toBe('diagram-3mb.webp');
    expect(manipulateSpy.mock.calls[0][2]?.format).toBe(ImageManipulator.SaveFormat.WEBP);

    const heicResult = await compressImageForUpload({
      uri: 'file:///camera/IMG_001.heic',
      fileName: 'IMG_001.heic',
      mimeType: 'image/heic',
      width: 3024,
      height: 4032,
      fileSize: 400 * 1024,
    });

    expect(heicResult.compressionTier).toBe('FORMAT_CONVERTED');
    expect(heicResult.mimeType).toBe('image/jpeg');
    expect(heicResult.fileName).toBe('IMG_001.jpg');
    expect(manipulateSpy.mock.calls[1][2]?.format).toBe(ImageManipulator.SaveFormat.JPEG);

    // Aspect ratio helper checks
    expect(computeTargetDimensions(4000, 2000, 1600)).toEqual({
      width: 1600,
      height: 800,
      actions: [{ resize: { width: 1600 } }],
    });
    expect(computeTargetDimensions(900, 1200, 1600)).toEqual({
      width: 900,
      height: 1200,
      actions: [],
    });
  });

  it('supports gallery multi-image upload, progress, duplicate-tap guard, cancel, and retry without re-uploading sent photos', async () => {
    const onUploadedAndSend = jest.fn(async () => undefined);
    const onClose = jest.fn();

    let abortSignalCaptured: AbortSignal | undefined;
    let firstCallReject: ((err: Error) => void) | null = null;

    const uploadSpy = jest
      .spyOn(mediaApiService, 'uploadImage')
      // Call 1: simulate slow network so user can cancel mid-upload
      .mockImplementationOnce(
        (_asset, _cat, onProgress, opts) =>
          new Promise((_resolve, reject) => {
            abortSignalCaptured = opts?.signal;
            firstCallReject = reject;
            onProgress?.(45);
            opts?.signal?.addEventListener('abort', () => {
              const err = new Error('Upload cancelled.');
              err.name = 'AbortError';
              reject(err);
            });
          })
      )
      // Call 2 (after retry): item 1 succeeds
      .mockImplementationOnce(async (_asset, _cat, onProgress) => {
        onProgress?.(100);
        return {
          id: 'm1',
          url: '/api/media/m1',
          contentType: 'image/jpeg',
          sizeBytes: 310000,
          fileName: 'g1.jpg',
        };
      })
      // Call 3: item 2 fails so we verify retry only retries item 2!
      .mockRejectedValueOnce(new Error('Network interrupted'))
      // Call 4: retry succeeds for item 2
      .mockImplementationOnce(async (_asset, _cat, onProgress) => {
        onProgress?.(100);
        return {
          id: 'm2',
          url: '/api/media/m2',
          contentType: 'image/jpeg',
          sizeBytes: 290000,
          fileName: 'g2.jpg',
        };
      });

    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          uri: 'file:///tmp/g1.jpg',
          fileName: 'g1.jpg',
          mimeType: 'image/jpeg',
          width: 1200,
          height: 900,
          fileSize: 220 * 1024,
        },
        {
          uri: 'file:///tmp/g2.jpg',
          fileName: 'g2.jpg',
          mimeType: 'image/jpeg',
          width: 1200,
          height: 900,
          fileSize: 240 * 1024,
        },
      ],
    });

    const view = await render(
      <ThemeProvider>
        <SafeAreaProvider initialMetrics={SafeMetrics}>
          <ChatMediaPickerModal
            visible
            onClose={onClose}
            onUploadedAndSend={onUploadedAndSend}
          />
        </SafeAreaProvider>
      </ThemeProvider>
    );

    await fireEvent.press(view.getByTestId('chat-photo-gallery-btn'));
    await waitFor(() => {
      expect(view.getByTestId('chat-photo-preview-img')).toBeTruthy();
      expect(view.getByTestId('chat-photo-thumb-0')).toBeTruthy();
      expect(view.getByTestId('chat-photo-thumb-1')).toBeTruthy();
      expect(view.getByText('Send 2 photos')).toBeTruthy();
    });

    // Wait for UI compression pass to settle cleanly before triggering send
    await waitFor(() => {
      expect(view.getByText(/220 KB/i)).toBeTruthy();
    });

    // Double-tap Send -> duplicate-tap & disabled guards allow only 1 upload start
    await fireEvent.press(view.getByTestId('chat-confirm-photo-btn'));
    await fireEvent.press(view.getByTestId('chat-confirm-photo-btn'));

    await waitFor(() => {
      expect(view.getByTestId('chat-photo-upload-progress')).toBeTruthy();
      expect(view.getByTestId('chat-cancel-upload-btn')).toBeTruthy();
      expect(uploadSpy).toHaveBeenCalledTimes(1);
    });

    // Cancel active upload
    await fireEvent.press(view.getByTestId('chat-cancel-upload-btn'));
    await waitFor(() => {
      expect(abortSignalCaptured?.aborted).toBe(true);
      expect(view.getByText(/Upload cancelled/i)).toBeTruthy();
      expect(view.getByText('Retry Send')).toBeTruthy();
    });
    expect(firstCallReject).not.toBeNull();

    // Retry Send -> item 1 uploads & sends, item 2 fails on upload
    await fireEvent.press(view.getByTestId('chat-confirm-photo-btn'));
    await waitFor(() => {
      expect(view.getByText('Network interrupted')).toBeTruthy();
      expect(view.getByText('Retry Send')).toBeTruthy();
    });
    expect(onUploadedAndSend).toHaveBeenCalledTimes(1);
    expect(onUploadedAndSend).toHaveBeenCalledWith('/api/media/m1', '');

    // Retry Send again -> ONLY item 2 uploads & sends (item 1 NOT duplicated!)
    await fireEvent.press(view.getByTestId('chat-confirm-photo-btn'));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(uploadSpy).toHaveBeenCalledTimes(4);
    expect(onUploadedAndSend).toHaveBeenCalledTimes(2);
    expect(onUploadedAndSend).toHaveBeenNthCalledWith(2, '/api/media/m2', '');
  });

  it('tracks XHR upload progress and cancels cleanly via AbortSignal inside mediaApiService', async () => {
    jest.spyOn(tokenStorage, 'getToken').mockResolvedValueOnce('jwt-media-test');

    let abortedOnXhr = false;
    const origXhr = globalThis.XMLHttpRequest;
    class FakeXhr {
      upload: { onprogress?: (e: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
      onload?: () => void;
      onabort?: () => void;
      onerror?: () => void;
      ontimeout?: () => void;
      status = 0;
      responseText = '';
      timeout = 0;
      open() {}
      setRequestHeader() {}
      send() {
        this.upload.onprogress?.({ lengthComputable: true, loaded: 180000, total: 360000 });
      }
      abort() {
        abortedOnXhr = true;
        this.onabort?.();
      }
    }
    (globalThis as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest = FakeXhr;

    try {
      const controller = new AbortController();
      const progressEvents: number[] = [];
      const uploadPromise = mediaApiService.uploadImage(
        { uri: 'file:///cache/comp.jpg', fileName: 'comp.jpg', mimeType: 'image/jpeg' },
        'CHAT_PHOTO',
        (pct) => progressEvents.push(pct),
        { signal: controller.signal }
      );

      await waitFor(() => {
        expect(progressEvents).toContain(50);
      });

      controller.abort();
      let caught: unknown = null;
      try {
        await uploadPromise;
      } catch (e) {
        caught = e;
      }
      expect(abortedOnXhr).toBe(true);
      expect(isUploadCancelledError(caught)).toBe(true);
    } finally {
      (globalThis as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest = origXhr;
    }
  });
});
