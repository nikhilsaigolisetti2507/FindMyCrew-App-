import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { UploadedMediaResponse } from '../../types';
import {
  cleanupTempImageUris,
  CompressedImageAsset,
  CompressibleImageAsset,
  compressImageForUpload,
  formatByteSize,
  isUploadCancelledError,
  mediaApiService,
} from '../../services';
import { AppTextInput } from '../inputs/AppTextInput';
import { PrimaryButton } from '../buttons/PrimaryButton';
import { SecondaryButton } from '../buttons/SecondaryButton';
import { MockBanner } from '../common/MockBanner';

const PRESERVE_ORIGINAL_MAX_BYTES = 11_500_000;

function isHeicOrHeifMedia(asset: CompressibleImageAsset): boolean {
  const mime = (asset.mimeType ?? '').trim().toLowerCase();
  const name = (asset.fileName ?? asset.uri ?? '').trim().toLowerCase();
  return (
    mime === 'image/heic' ||
    mime === 'image/heif' ||
    name.endsWith('.heic') ||
    name.endsWith('.heif')
  );
}

function buildPassthroughAsset(asset: CompressibleImageAsset): CompressedImageAsset {
  const isPng = (asset.mimeType ?? '').toLowerCase().includes('png');
  return {
    uri: asset.uri,
    fileName: asset.fileName,
    mimeType: asset.mimeType,
    file: asset.file,
    width: asset.width,
    height: asset.height,
    fileSize: asset.fileSize,
    originalSizeBytes: asset.fileSize ?? null,
    compressedSizeBytes: asset.fileSize ?? null,
    wasCompressed: false,
    isTempFile: false,
    compressionTier: 'SKIPPED_SMALL',
    preservesTransparency: isPng,
    tempUrisToCleanup: [],
  };
}

interface PendingMediaItem {
  id: string;
  original: CompressibleImageAsset;
  prepared: CompressedImageAsset | null;
  isCompressing: boolean;
  uploadedUrl: string | null;
  uploadedResult: UploadedMediaResponse | null;
  sent: boolean;
  compressionFailed: boolean;
}

interface ChatMediaPickerModalProps {
  visible: boolean;
  onClose: () => void;
  onUploadedAndSend: (mediaUrl: string, caption: string) => Promise<void>;
  onUploadedMediaAndSend?: (
    uploaded: UploadedMediaResponse,
    caption: string
  ) => Promise<void>;
}

function raceWithAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(new Error('Upload cancelled.'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Error('Upload cancelled.'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

function buildCompressionSummary(item: PendingMediaItem): string | null {
  if (item.isCompressing) {
    return 'Optimizing photo size…';
  }
  const prep = item.prepared;
  if (!prep) return null;
  if (prep.wasCompressed) {
    if (
      typeof prep.originalSizeBytes === 'number' &&
      typeof prep.compressedSizeBytes === 'number' &&
      prep.originalSizeBytes > 0
    ) {
      const savedPct = Math.max(
        0,
        Math.round((1 - prep.compressedSizeBytes / prep.originalSizeBytes) * 100)
      );
      return `Optimized: ${formatByteSize(prep.originalSizeBytes)} → ${formatByteSize(
        prep.compressedSizeBytes
      )}${savedPct > 0 ? ` (${savedPct}% smaller)` : ''}`;
    }
    if (typeof prep.compressedSizeBytes === 'number') {
      return `Optimized: ${formatByteSize(prep.compressedSizeBytes)}`;
    }
    return 'Optimized for fast upload';
  }
  if (typeof prep.compressedSizeBytes === 'number') {
    return `${formatByteSize(prep.compressedSizeBytes)} • Original clarity kept`;
  }
  return null;
}

export const ChatMediaPickerModal: React.FC<ChatMediaPickerModalProps> = ({
  visible,
  onClose,
  onUploadedAndSend,
  onUploadedMediaAndSend,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [items, setItems] = useState<PendingMediaItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [caption, setCaption] = useState('');
  const [isPicking, setIsPicking] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStageLabel, setUploadStageLabel] = useState('Uploading image…');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [permissionBlocked, setPermissionBlocked] = useState(false);

  const isMountedRef = useRef(true);
  const uploadLockRef = useRef(false);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const compressionAbortRef = useRef<AbortController | null>(null);
  const compressionPromisesRef = useRef<Map<string, Promise<CompressedImageAsset | null>>>(
    new Map()
  );
  const trackedTempUrisRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      uploadAbortRef.current?.abort();
      compressionAbortRef.current?.abort();
      const toClean = Array.from(trackedTempUrisRef.current);
      trackedTempUrisRef.current.clear();
      cleanupTempImageUris(toClean).catch(() => undefined);
    };
  }, []);

  const cleanupTrackedTemps = async (specificUris?: string[]) => {
    const uris = specificUris ?? Array.from(trackedTempUrisRef.current);
    if (specificUris) {
      specificUris.forEach((u) => trackedTempUrisRef.current.delete(u));
    } else {
      trackedTempUrisRef.current.clear();
    }
    if (uris.length > 0) {
      await cleanupTempImageUris(uris).catch(() => undefined);
    }
  };

  useEffect(() => {
    if (!visible) {
      uploadAbortRef.current?.abort();
      uploadAbortRef.current = null;
      compressionAbortRef.current?.abort();
      compressionAbortRef.current = null;
      compressionPromisesRef.current.clear();
      uploadLockRef.current = false;
      setItems([]);
      setActiveIndex(0);
      setCaption('');
      setIsPicking(false);
      setIsUploading(false);
      setUploadStageLabel('Uploading image…');
      setUploadProgress(0);
      setError(null);
      setPermissionBlocked(false);
      cleanupTrackedTemps().catch(() => undefined);
    }
  }, [visible]);

  const prepareChatImageAsset = (
    asset: CompressibleImageAsset,
    signal?: AbortSignal
  ): Promise<CompressedImageAsset> => {
    const needsFormatOrLimitConversion =
      isHeicOrHeifMedia(asset) ||
      (typeof asset.fileSize === 'number' &&
        asset.fileSize > PRESERVE_ORIGINAL_MAX_BYTES);

    if (!needsFormatOrLimitConversion) {
      return Promise.resolve(buildPassthroughAsset(asset));
    }

    return compressImageForUpload(asset, { signal });
  };

  const startBackgroundCompression = (pickedItems: PendingMediaItem[]) => {
    compressionAbortRef.current?.abort();
    const controller = new AbortController();
    compressionAbortRef.current = controller;

    for (const item of pickedItems) {
      const promise = prepareChatImageAsset(item.original, controller.signal)
        .then((compressed) => {
          compressed.tempUrisToCleanup.forEach((u) => trackedTempUrisRef.current.add(u));
          if (!isMountedRef.current || controller.signal.aborted) {
            return compressed;
          }
          setItems((prev) =>
            prev.map((entry) =>
              entry.id === item.id
                ? {
                    ...entry,
                    prepared: compressed,
                    isCompressing: false,
                    compressionFailed: false,
                  }
                : entry
            )
          );
          return compressed;
        })
        .catch(() => {
          if (!isMountedRef.current || controller.signal.aborted) {
            return null;
          }
          setItems((prev) =>
            prev.map((entry) =>
              entry.id === item.id
                ? {
                    ...entry,
                    isCompressing: false,
                    compressionFailed: true,
                  }
                : entry
            )
          );
          return null;
        });

      compressionPromisesRef.current.set(item.id, promise);
    }
  };

  const handleLaunchSource = async (source: 'camera' | 'gallery') => {
    if (isPicking || isUploading) return;
    setError(null);
    setPermissionBlocked(false);
    setIsPicking(true);

    try {
      const perm =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();

      const granted =
        perm?.granted === true || perm?.status === ImagePicker.PermissionStatus.GRANTED;
      if (!granted) {
        setPermissionBlocked(perm?.canAskAgain === false);
        setError(
          source === 'camera'
            ? 'Camera permission is required to take a photo for group chat.'
            : 'Photo library permission is required to pick an image from your gallery.'
        );
        return;
      }

      const pickerResult =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({
              mediaTypes: ['images'],
              allowsEditing: false,
              quality: 1,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              allowsEditing: false,
              allowsMultipleSelection: true,
              selectionLimit: 5,
              quality: 1,
            });

      if (pickerResult.canceled || !pickerResult.assets?.length) {
        return;
      }

      const validAssets = pickerResult.assets.filter((a) => Boolean(a?.uri));
      if (validAssets.length === 0) {
        setError('Could not read the selected image.');
        return;
      }

      await cleanupTrackedTemps();

      const nextItems: PendingMediaItem[] = validAssets.map((asset, idx) => ({
        id: `pick-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        original: {
          uri: asset.uri,
          fileName: asset.fileName,
          mimeType: asset.mimeType,
          file: (asset as unknown as { file?: unknown }).file,
          width: asset.width,
          height: asset.height,
          fileSize: (asset as unknown as { fileSize?: number }).fileSize,
        },
        prepared: null,
        isCompressing: true,
        uploadedUrl: null,
        uploadedResult: null,
        sent: false,
        compressionFailed: false,
      }));

      setItems(nextItems);
      setActiveIndex(0);
      setUploadProgress(0);
      startBackgroundCompression(nextItems);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to access camera or photo gallery right now.'
      );
    } finally {
      if (isMountedRef.current) {
        setIsPicking(false);
      }
    }
  };

  const handleRemoveItem = (id: string) => {
    if (isUploading) return;
    const target = items.find((i) => i.id === id);
    if (target?.prepared?.tempUrisToCleanup?.length) {
      cleanupTrackedTemps(target.prepared.tempUrisToCleanup).catch(() => undefined);
    }
    const next = items.filter((i) => i.id !== id);
    setItems(next);
    setActiveIndex((prev) => Math.max(0, Math.min(prev, next.length - 1)));
    setError(null);
  };

  const handleResetSelection = () => {
    if (isUploading) return;
    compressionAbortRef.current?.abort();
    compressionPromisesRef.current.clear();
    cleanupTrackedTemps().catch(() => undefined);
    setItems([]);
    setActiveIndex(0);
    setError(null);
    setUploadProgress(0);
  };

  const handleCancelUpload = () => {
    if (!isUploading) return;
    uploadAbortRef.current?.abort();
  };

  const handleConfirmUploadAndSend = async () => {
    if (items.length === 0 || isUploading || uploadLockRef.current) {
      return;
    }
    uploadLockRef.current = true;
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    setError(null);
    setIsUploading(true);
    setUploadStageLabel('Preparing image…');
    setUploadProgress(5);

    let localItems = [...items];
    const unsentCount = localItems.filter((item) => !item.sent).length || localItems.length;
    let processedCount = 0;

    try {
      for (let i = 0; i < localItems.length; i += 1) {
        if (controller.signal.aborted) {
          throw new Error('Upload cancelled.');
        }

        const item = localItems[i];
        if (item.sent) {
          continue;
        }

        setActiveIndex(i);
        const itemLabelSuffix =
          unsentCount > 1 ? ` ${processedCount + 1} of ${unsentCount}` : '';

        let prepared = item.prepared;
        if (!prepared) {
          setUploadStageLabel(`Preparing photo${itemLabelSuffix}…`);
          const pendingPromise = compressionPromisesRef.current.get(item.id);
          if (pendingPromise) {
            prepared = await raceWithAbort(pendingPromise, controller.signal);
          }
          if (!prepared && !controller.signal.aborted) {
            prepared = await prepareChatImageAsset(
              item.original,
              controller.signal
            );
            prepared.tempUrisToCleanup.forEach((u) => trackedTempUrisRef.current.add(u));
          }
          if (controller.signal.aborted) {
            throw new Error('Upload cancelled.');
          }
          if (prepared) {
            localItems = localItems.map((entry) =>
              entry.id === item.id
                ? { ...entry, prepared, isCompressing: false }
                : entry
            );
            if (isMountedRef.current) {
              setItems(localItems);
            }
          }
        }

        const assetToUpload = prepared ?? item.original;
        let uploadedResult = item.uploadedResult;
        let mediaUrl = uploadedResult?.url ?? item.uploadedUrl;

        if (!mediaUrl || !uploadedResult) {
          setUploadStageLabel(`Uploading image${itemLabelSuffix}…`);
          const uploaded = await mediaApiService.uploadImage(
            assetToUpload,
            'CHAT_PHOTO',
            (pct) => {
              if (!isMountedRef.current || controller.signal.aborted) return;
              const basePct = (processedCount / unsentCount) * 100;
              const slicePct = (pct / 100) * (100 / unsentCount);
              setUploadProgress(Math.min(99, Math.max(5, Math.round(basePct + slicePct))));
            },
            { signal: controller.signal }
          );
          uploadedResult = uploaded;
          mediaUrl = uploaded.url;
          localItems = localItems.map((entry) =>
            entry.id === item.id
              ? { ...entry, uploadedUrl: mediaUrl, uploadedResult: uploaded }
              : entry
          );
          if (isMountedRef.current) {
            setItems(localItems);
          }
        }

        setUploadStageLabel(`Sending photo${itemLabelSuffix}…`);
        const msgCaption = i === 0 ? caption.trim() : '';
        if (onUploadedMediaAndSend && uploadedResult) {
          await onUploadedMediaAndSend(
            {
              ...uploadedResult,
              width: uploadedResult.width ?? prepared?.width ?? item.original.width ?? null,
              height: uploadedResult.height ?? prepared?.height ?? item.original.height ?? null,
            },
            msgCaption
          );
        } else {
          await onUploadedAndSend(mediaUrl, msgCaption);
        }
        localItems = localItems.map((entry) =>
          entry.id === item.id ? { ...entry, sent: true } : entry
        );
        if (isMountedRef.current) {
          setItems(localItems);
        }
        processedCount += 1;
      }

      if (isMountedRef.current) {
        setUploadProgress(100);
      }
      await cleanupTrackedTemps();
      onClose();
    } catch (err) {
      if (!isMountedRef.current) return;
      if (isUploadCancelledError(err) || controller.signal.aborted) {
        setError('Upload cancelled. Tap Retry Send to resume or Change to pick another photo.');
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Photo upload failed. Check your connection and try again.'
        );
      }
    } finally {
      uploadAbortRef.current = null;
      uploadLockRef.current = false;
      if (isMountedRef.current) {
        setIsUploading(false);
      }
    }
  };

  const activeItem = items[activeIndex] ?? items[0] ?? null;
  const activePreviewUri =
    activeItem?.prepared?.uri ?? activeItem?.original.uri ?? null;
  const activeSummary = activeItem ? buildCompressionSummary(activeItem) : null;
  const unsentCount = items.filter((item) => !item.sent).length;
  const sendLabel = error
    ? 'Retry Send'
    : unsentCount > 1
    ? `Send ${unsentCount} photos`
    : 'Send photo';

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      onRequestClose={() => {
        if (!isUploading) onClose();
      }}
    >
      <TouchableWithoutFeedback
        onPress={() => {
          if (!isUploading) onClose();
        }}
      >
        <View style={styles.backdrop} testID="chat-photo-modal">
          <TouchableWithoutFeedback>
            <View style={styles.card}>
              <View style={styles.headerRow}>
                <Text style={styles.title}>
                  {activeItem
                    ? items.length > 1
                      ? `Preview photos (${items.length})`
                      : 'Preview photo'
                    : 'Share a photo'}
                </Text>
                {!isUploading ? (
                  <TouchableOpacity
                    onPress={onClose}
                    accessibilityRole="button"
                    accessibilityLabel="Close photo picker"
                    style={styles.closeBtn}
                  >
                    <Ionicons
                      name="close"
                      size={20}
                      color={theme.colors.textSecondary}
                    />
                  </TouchableOpacity>
                ) : null}
              </View>

              {error ? (
                <View style={styles.errorWrap}>
                  <MockBanner tone="warning" title="Photo Upload" message={error} />
                  {permissionBlocked && Platform.OS !== 'web' ? (
                    <SecondaryButton
                      title="Open device settings"
                      icon="settings-outline"
                      variant="outline"
                      onPress={() => {
                        Linking.openSettings().catch(() => undefined);
                      }}
                    />
                  ) : null}
                </View>
              ) : null}

              {!activeItem ? (
                <View style={styles.sourceList}>
                  <TouchableOpacity
                    activeOpacity={0.82}
                    disabled={isPicking}
                    onPress={() => handleLaunchSource('camera')}
                    style={styles.sourceOption}
                    accessibilityRole="button"
                    testID="chat-photo-camera-btn"
                  >
                    <View style={styles.sourceIconBadge}>
                      <Ionicons
                        name="camera-outline"
                        size={22}
                        color={theme.colors.accentPrimary}
                      />
                    </View>
                    <View style={styles.sourceTextWrap}>
                      <Text style={styles.sourceTitle}>Take Photo</Text>
                      <Text style={styles.sourceSub}>
                        Capture and compress a photo with your camera
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={theme.colors.textMuted}
                    />
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.82}
                    disabled={isPicking}
                    onPress={() => handleLaunchSource('gallery')}
                    style={styles.sourceOption}
                    accessibilityRole="button"
                    testID="chat-photo-gallery-btn"
                  >
                    <View style={styles.sourceIconBadge}>
                      <Ionicons
                        name="images-outline"
                        size={22}
                        color={theme.colors.accentPrimary}
                      />
                    </View>
                    <View style={styles.sourceTextWrap}>
                      <Text style={styles.sourceTitle}>Choose from Gallery</Text>
                      <Text style={styles.sourceSub}>
                        Select up to 5 photos with smart compression
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={theme.colors.textMuted}
                    />
                  </TouchableOpacity>

                  {isPicking ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator
                        size="small"
                        color={theme.colors.accentPrimary}
                      />
                      <Text style={styles.loadingText}>Opening picker…</Text>
                    </View>
                  ) : null}
                </View>
              ) : (
                <View style={styles.previewWrap}>
                  {activePreviewUri ? (
                    <Image
                      source={{ uri: activePreviewUri }}
                      style={styles.previewImage}
                      resizeMode="contain"
                      testID="chat-photo-preview-img"
                    />
                  ) : null}

                  {activeSummary ? (
                    <View
                      style={styles.compressionInfoRow}
                      testID="chat-photo-compression-info"
                    >
                      {activeItem.isCompressing ? (
                        <ActivityIndicator
                          size="small"
                          color={theme.colors.accentPrimary}
                        />
                      ) : (
                        <Ionicons
                          name="checkmark-circle-outline"
                          size={15}
                          color={theme.colors.accentPrimary}
                        />
                      )}
                      <Text style={styles.compressionInfoText} numberOfLines={1}>
                        {activeSummary}
                      </Text>
                    </View>
                  ) : null}

                  {items.length > 1 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.thumbStrip}
                    >
                      {items.map((item, idx) => {
                        const uri = item.prepared?.uri ?? item.original.uri;
                        const isSelected = idx === activeIndex;
                        return (
                          <View key={item.id} style={styles.thumbItemWrap}>
                            <TouchableOpacity
                              onPress={() => setActiveIndex(idx)}
                              style={[
                                styles.thumbBtn,
                                isSelected && styles.thumbBtnActive,
                              ]}
                              accessibilityRole="button"
                              accessibilityLabel={`Preview selected photo ${idx + 1}`}
                              testID={`chat-photo-thumb-${idx}`}
                            >
                              <Image
                                source={{ uri }}
                                style={styles.thumbImage}
                                resizeMode="cover"
                              />
                              {item.sent ? (
                                <View style={styles.thumbSentOverlay}>
                                  <Ionicons
                                    name="checkmark"
                                    size={14}
                                    color={theme.colors.white}
                                  />
                                </View>
                              ) : null}
                            </TouchableOpacity>
                            {!isUploading && !item.sent ? (
                              <TouchableOpacity
                                onPress={() => handleRemoveItem(item.id)}
                                style={styles.thumbRemoveBtn}
                                accessibilityRole="button"
                                accessibilityLabel={`Remove photo ${idx + 1}`}
                                testID={`chat-photo-remove-${idx}`}
                              >
                                <Ionicons
                                  name="close"
                                  size={11}
                                  color={theme.colors.white}
                                />
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        );
                      })}
                    </ScrollView>
                  ) : null}

                  {isUploading ? (
                    <View
                      style={styles.progressSection}
                      testID="chat-photo-upload-progress"
                    >
                      <View style={styles.progressHeader}>
                        <Text style={styles.progressLabel}>{uploadStageLabel}</Text>
                        <Text style={styles.progressPct}>{uploadProgress}%</Text>
                      </View>
                      <View style={styles.progressTrack}>
                        <View
                          style={[
                            styles.progressFill,
                            {
                              width: `${Math.max(5, Math.min(100, uploadProgress))}%`,
                            },
                          ]}
                        />
                      </View>
                    </View>
                  ) : null}

                  <AppTextInput
                    label="Caption (optional)"
                    placeholder="Add a caption"
                    value={caption}
                    onChangeText={setCaption}
                    editable={!isUploading}
                    testID="chat-photo-caption-input"
                  />

                  <View style={styles.actionsRow}>
                    {isUploading ? (
                      <SecondaryButton
                        title="Cancel"
                        variant="outline"
                        onPress={handleCancelUpload}
                        style={{ flex: 1 }}
                        testID="chat-cancel-upload-btn"
                      />
                    ) : (
                      <SecondaryButton
                        title="Change"
                        variant="outline"
                        disabled={isUploading}
                        onPress={handleResetSelection}
                        style={{ flex: 1 }}
                        testID="chat-change-photo-btn"
                      />
                    )}
                    <PrimaryButton
                      title={sendLabel}
                      loading={isUploading}
                      disabled={isUploading}
                      onPress={() => {
                        handleConfirmUploadAndSend().catch(() => undefined);
                      }}
                      style={{ flex: 1 }}
                      testID="chat-confirm-photo-btn"
                    />
                  </View>
                </View>
              )}
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: theme.colors.backgroundOverlay,
      justifyContent: 'center',
      padding: spacing.pageMargin,
    },
    card: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.lg,
      gap: spacing.md,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    title: {
      ...theme.typography.h2,
    },
    closeBtn: {
      padding: 4,
    },
    errorWrap: {
      gap: spacing.xs,
    },
    sourceList: {
      gap: spacing.sm,
    },
    sourceOption: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      backgroundColor: theme.colors.backgroundElevated,
    },
    sourceIconBadge: {
      width: 42,
      height: 42,
      borderRadius: radius.full,
      backgroundColor: theme.colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sourceTextWrap: {
      flex: 1,
      gap: 2,
    },
    sourceTitle: {
      ...theme.typography.h3,
      fontSize: 15,
    },
    sourceSub: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
    },
    loadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.xs,
    },
    loadingText: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
    },
    previewWrap: {
      gap: spacing.sm + 2,
    },
    previewImage: {
      width: '100%',
      height: 220,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundElevated,
    },
    compressionInfoRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 2,
    },
    compressionInfoText: {
      ...theme.typography.caption,
      fontSize: 12,
      color: theme.colors.textSecondary,
      flex: 1,
    },
    thumbStrip: {
      gap: spacing.xs + 2,
      paddingVertical: 2,
    },
    thumbItemWrap: {
      position: 'relative',
      paddingTop: 4,
      paddingRight: 4,
    },
    thumbBtn: {
      width: 52,
      height: 52,
      borderRadius: radius.sm,
      borderWidth: 2,
      borderColor: 'transparent',
      overflow: 'hidden',
      backgroundColor: theme.colors.backgroundElevated,
    },
    thumbBtnActive: {
      borderColor: theme.colors.accentPrimary,
    },
    thumbImage: {
      width: '100%',
      height: '100%',
    },
    thumbSentOverlay: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: 'rgba(120, 149, 121, 0.72)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    thumbRemoveBtn: {
      position: 'absolute',
      top: 0,
      right: 0,
      width: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: theme.colors.textPrimary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    progressSection: {
      gap: 6,
    },
    progressHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    progressLabel: {
      ...theme.typography.caption,
      color: theme.colors.accentPrimary,
      fontWeight: '600',
    },
    progressPct: {
      ...theme.typography.caption,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    progressTrack: {
      height: 6,
      borderRadius: radius.full,
      backgroundColor: theme.colors.backgroundElevated,
      overflow: 'hidden',
    },
    progressFill: {
      height: '100%',
      backgroundColor: theme.colors.accentPrimary,
    },
    actionsRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
  });
