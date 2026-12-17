import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { mediaApiService } from '../../services';
import { PrimaryButton } from '../buttons/PrimaryButton';
import { SecondaryButton } from '../buttons/SecondaryButton';
import { Avatar } from '../common/Avatar';

const CROP_VIEWPORT_SIZE = 256;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;

interface SelectedPhoto {
  uri: string;
  width: number;
  height: number;
  fileName?: string;
}

interface SquareAvatarCropModalProps {
  visible: boolean;
  userInitials: string;
  userAvatarColor: string;
  onClose: () => void;
  onConfirmUploaded?: (uploadedUrl: string) => Promise<void> | void;
  deferredLocalMode?: boolean;
  onConfirmLocalCropped?: (cropped: {
    uri: string;
    fileName: string;
    mimeType: string;
    width: number;
    height: number;
  }) => Promise<void> | void;
}

export function clampCropOffsets(
  offsetX: number,
  offsetY: number,
  displayWidth: number,
  displayHeight: number,
  viewportSize: number
): { x: number; y: number } {
  const maxOffsetX = Math.max(0, (displayWidth - viewportSize) / 2);
  const maxOffsetY = Math.max(0, (displayHeight - viewportSize) / 2);
  return {
    x: Math.max(-maxOffsetX, Math.min(maxOffsetX, offsetX)),
    y: Math.max(-maxOffsetY, Math.min(maxOffsetY, offsetY)),
  };
}

export function computeSquareCropRegion(params: {
  sourceWidth: number;
  sourceHeight: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
  viewportSize?: number;
}): { originX: number; originY: number; width: number; height: number } {
  const {
    sourceWidth,
    sourceHeight,
    zoom,
    offsetX,
    offsetY,
    viewportSize = CROP_VIEWPORT_SIZE,
  } = params;

  const safeW = Math.max(1, sourceWidth);
  const safeH = Math.max(1, sourceHeight);
  const baseCoverScale = Math.max(viewportSize / safeW, viewportSize / safeH);
  const totalScale = baseCoverScale * Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));

  const displayW = safeW * totalScale;
  const displayH = safeH * totalScale;
  const clamped = clampCropOffsets(offsetX, offsetY, displayW, displayH, viewportSize);

  const leftInDisplay = (displayW - viewportSize) / 2 - clamped.x;
  const topInDisplay = (displayH - viewportSize) / 2 - clamped.y;

  const cropSize = Math.max(
    1,
    Math.min(safeW, safeH, Math.round(viewportSize / totalScale))
  );
  const originX = Math.max(
    0,
    Math.min(safeW - cropSize, Math.round(leftInDisplay / totalScale))
  );
  const originY = Math.max(
    0,
    Math.min(safeH - cropSize, Math.round(topInDisplay / totalScale))
  );

  return {
    originX,
    originY,
    width: cropSize,
    height: cropSize,
  };
}

export const SquareAvatarCropModal: React.FC<SquareAvatarCropModalProps> = ({
  visible,
  userInitials,
  userAvatarColor,
  onClose,
  onConfirmUploaded,
  deferredLocalMode = false,
  onConfirmLocalCropped,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [photo, setPhoto] = useState<SelectedPhoto | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [croppedPreviewUri, setCroppedPreviewUri] = useState<string | null>(null);
  const [isPicking, setIsPicking] = useState(false);
  const [isProcessingCrop, setIsProcessingCrop] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const offsetRef = useRef(offset);
  offsetRef.current = offset;
  const photoRef = useRef(photo);
  photoRef.current = photo;
  const panStartRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    if (!visible) {
      setPhoto(null);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      setCroppedPreviewUri(null);
      setIsPicking(false);
      setIsProcessingCrop(false);
      setIsUploading(false);
      setUploadProgress(0);
      setPermissionDenied(false);
      setErrorMessage(null);
    }
  }, [visible]);

  const getDisplayDimensions = useCallback(
    (targetPhoto: SelectedPhoto | null, targetZoom: number) => {
      if (!targetPhoto) {
        return { width: CROP_VIEWPORT_SIZE, height: CROP_VIEWPORT_SIZE };
      }
      const baseScale = Math.max(
        CROP_VIEWPORT_SIZE / Math.max(1, targetPhoto.width),
        CROP_VIEWPORT_SIZE / Math.max(1, targetPhoto.height)
      );
      const totalScale = baseScale * targetZoom;
      return {
        width: targetPhoto.width * totalScale,
        height: targetPhoto.height * totalScale,
      };
    },
    []
  );

  const displayDimensions = useMemo(
    () => getDisplayDimensions(photo, zoom),
    [getDisplayDimensions, photo, zoom]
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => Boolean(photoRef.current),
        onMoveShouldSetPanResponder: () => Boolean(photoRef.current),
        onPanResponderGrant: () => {
          panStartRef.current = { ...offsetRef.current };
        },
        onPanResponderMove: (_evt, gesture) => {
          const active = photoRef.current;
          if (!active) return;
          const dims = getDisplayDimensions(active, zoomRef.current);
          const next = clampCropOffsets(
            panStartRef.current.x + gesture.dx,
            panStartRef.current.y + gesture.dy,
            dims.width,
            dims.height,
            CROP_VIEWPORT_SIZE
          );
          setOffset(next);
        },
      }),
    [getDisplayDimensions]
  );

  const handleAdjustZoom = useCallback(
    (nextZoomRaw: number) => {
      const clampedZoom = Number(
        Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoomRaw)).toFixed(2)
      );
      setZoom(clampedZoom);
      if (photo) {
        const dims = getDisplayDimensions(photo, clampedZoom);
        setOffset((prev) =>
          clampCropOffsets(
            prev.x,
            prev.y,
            dims.width,
            dims.height,
            CROP_VIEWPORT_SIZE
          )
        );
      }
    },
    [getDisplayDimensions, photo]
  );

  const applyPickedAsset = (asset: ImagePicker.ImagePickerAsset) => {
    setPhoto({
      uri: asset.uri,
      width: asset.width && asset.width > 0 ? asset.width : 1024,
      height: asset.height && asset.height > 0 ? asset.height : 1024,
      fileName: asset.fileName ?? `avatar_${Date.now()}.jpg`,
    });
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setCroppedPreviewUri(null);
  };

  const handleTakePhoto = async () => {
    setErrorMessage(null);
    setPermissionDenied(false);
    setIsPicking(true);
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setPermissionDenied(true);
        setErrorMessage(
          'Camera permission is needed to take a profile picture.'
        );
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.92,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      applyPickedAsset(result.assets[0]);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unable to open your camera right now.'
      );
    } finally {
      setIsPicking(false);
    }
  };

  const handlePickFromGallery = async () => {
    setErrorMessage(null);
    setPermissionDenied(false);
    setIsPicking(true);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setPermissionDenied(true);
        setErrorMessage(
          'Photo gallery permission is needed to choose a profile picture.'
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.92,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      applyPickedAsset(result.assets[0]);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unable to open your photo gallery.'
      );
    } finally {
      setIsPicking(false);
    }
  };

  const handleGenerateCropPreview = async () => {
    if (!photo) return;
    setErrorMessage(null);
    setIsProcessingCrop(true);
    try {
      const crop = computeSquareCropRegion({
        sourceWidth: photo.width,
        sourceHeight: photo.height,
        zoom,
        offsetX: offset.x,
        offsetY: offset.y,
        viewportSize: CROP_VIEWPORT_SIZE,
      });

      const manipulated = await ImageManipulator.manipulateAsync(
        photo.uri,
        [
          { crop },
          { resize: { width: 512, height: 512 } },
        ],
        {
          compress: 0.85,
          format: ImageManipulator.SaveFormat.JPEG,
        }
      );

      setCroppedPreviewUri(manipulated.uri);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unable to crop selected image. Try another photo.'
      );
    } finally {
      setIsProcessingCrop(false);
    }
  };

  const handleUploadAndSave = async () => {
    if (!croppedPreviewUri || isUploading) return;
    setErrorMessage(null);
    setIsUploading(true);
    setUploadProgress(0);
    const localFileName = `profile-${Date.now()}.jpg`;
    try {
      if (deferredLocalMode && onConfirmLocalCropped) {
        await onConfirmLocalCropped({
          uri: croppedPreviewUri,
          fileName: localFileName,
          mimeType: 'image/jpeg',
          width: 512,
          height: 512,
        });
        onClose();
        return;
      }

      const uploaded = await mediaApiService.uploadImage(
        {
          uri: croppedPreviewUri,
          fileName: localFileName,
          mimeType: 'image/jpeg',
        },
        'AVATAR',
        (pct) => setUploadProgress(pct)
      );
      if (onConfirmUploaded) {
        await onConfirmUploaded(uploaded.url);
      }
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Upload failed. Please check your connection and retry.'
      );
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!isUploading) {
          onClose();
        }
      }}
    >
      <View style={styles.backdrop}>
        <View style={[styles.card, theme.shadows.floating]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>
                {croppedPreviewUri
                  ? 'Preview Profile Picture'
                  : photo
                  ? 'Crop Square Photo (1:1)'
                  : 'Upload Profile Picture'}
              </Text>
              <Text style={styles.subtitle}>
                {croppedPreviewUri
                  ? 'Confirm how your new photo appears across chats, rooms, and maps.'
                  : photo
                  ? 'Drag to reposition and adjust zoom inside the 1:1 square frame.'
                  : 'Take a photo or choose one from your gallery.'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                if (!isUploading) onClose();
              }}
              accessibilityRole="button"
              accessibilityLabel="Close photo cropper"
              style={styles.closeBtn}
            >
              <Ionicons name="close" size={20} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {errorMessage ? (
            <View style={styles.errorBanner} testID="avatar-crop-error">
              <Ionicons name="alert-circle" size={16} color={theme.colors.danger} />
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
          ) : null}

          {!photo ? (
            <View style={styles.pickStage}>
              <View style={styles.pickPlaceholder}>
                <Ionicons
                  name="images-outline"
                  size={44}
                  color={theme.colors.accentPrimary}
                />
                <Text style={styles.pickHint}>
                  Photos are cropped to a 1:1 square and compressed cleanly before upload.
                </Text>
              </View>

              {permissionDenied ? (
                <SecondaryButton
                  title="Open App Settings"
                  icon="settings-outline"
                  variant="outline"
                  onPress={() => Linking.openSettings().catch(() => undefined)}
                />
              ) : null}

              <PrimaryButton
                title={isPicking ? 'Opening Gallery...' : 'Choose from Gallery'}
                icon="image-outline"
                loading={isPicking}
                onPress={handlePickFromGallery}
                testID="avatar-crop-pick-btn"
              />

              <SecondaryButton
                title="Take Photo"
                icon="camera-outline"
                variant="outline"
                disabled={isPicking}
                onPress={handleTakePhoto}
                testID="avatar-crop-camera-btn"
              />
            </View>
          ) : croppedPreviewUri ? (
            <View style={styles.previewStage}>
              <View style={styles.previewComparisonRow}>
                <View style={styles.previewBox}>
                  <Image
                    source={{ uri: croppedPreviewUri }}
                    style={styles.previewSquareImage}
                    testID="avatar-crop-preview-image"
                  />
                  <Text style={styles.previewCaption}>1:1 Square</Text>
                </View>

                <View style={styles.previewBox}>
                  <Avatar
                    initials={userInitials}
                    color={userAvatarColor}
                    imageUrl={croppedPreviewUri}
                    size={96}
                    ringColor={theme.colors.accentPrimary}
                  />
                  <Text style={styles.previewCaption}>Profile & Map Pin</Text>
                </View>
              </View>

              {isUploading ? (
                <View style={styles.progressBox} testID="avatar-upload-progress">
                  <View style={styles.progressBarTrack}>
                    <View
                      style={[
                        styles.progressBarFill,
                        { width: `${Math.max(8, uploadProgress)}%` },
                      ]}
                    />
                  </View>
                  <Text style={styles.progressLabel}>
                    Uploading profile picture... {uploadProgress}%
                  </Text>
                </View>
              ) : null}

              <View style={styles.actionsRow}>
                <SecondaryButton
                  title="Re-adjust"
                  icon="crop-outline"
                  variant="outline"
                  disabled={isUploading}
                  onPress={() => setCroppedPreviewUri(null)}
                  style={{ flex: 1 }}
                  testID="avatar-crop-readjust-btn"
                />
                <PrimaryButton
                  title={
                    isUploading
                      ? 'Saving...'
                      : deferredLocalMode
                      ? 'Use Photo'
                      : 'Upload & Save'
                  }
                  icon="checkmark-circle-outline"
                  loading={isUploading}
                  onPress={handleUploadAndSave}
                  style={{ flex: 1.25 }}
                  testID="avatar-crop-save-btn"
                />
              </View>
            </View>
          ) : (
            <View style={styles.cropStage}>
              <View
                style={styles.cropViewport}
                testID="avatar-crop-frame"
                {...panResponder.panHandlers}
              >
                <Image
                  source={{ uri: photo.uri }}
                  resizeMode="cover"
                  style={{
                    width: displayDimensions.width,
                    height: displayDimensions.height,
                    transform: [
                      { translateX: offset.x },
                      { translateY: offset.y },
                    ],
                  }}
                />
                <View pointerEvents="none" style={styles.cropGridOverlay}>
                  <View style={[styles.gridLineH, { top: '33.3%' }]} />
                  <View style={[styles.gridLineH, { top: '66.6%' }]} />
                  <View style={[styles.gridLineV, { left: '33.3%' }]} />
                  <View style={[styles.gridLineV, { left: '66.6%' }]} />
                  <View style={styles.circleGuide} />
                </View>
              </View>

              <View style={styles.zoomBar}>
                <TouchableOpacity
                  onPress={() => handleAdjustZoom(zoom - ZOOM_STEP)}
                  disabled={zoom <= MIN_ZOOM}
                  style={[styles.zoomBtn, zoom <= MIN_ZOOM && styles.zoomBtnDisabled]}
                  accessibilityLabel="Zoom out photo"
                  testID="avatar-crop-zoom-out"
                >
                  <Ionicons name="remove" size={18} color={theme.colors.textPrimary} />
                </TouchableOpacity>
                <Text style={styles.zoomLabel}>
                  Zoom {zoom.toFixed(2)}x
                </Text>
                <TouchableOpacity
                  onPress={() => handleAdjustZoom(zoom + ZOOM_STEP)}
                  disabled={zoom >= MAX_ZOOM}
                  style={[styles.zoomBtn, zoom >= MAX_ZOOM && styles.zoomBtnDisabled]}
                  accessibilityLabel="Zoom in photo"
                  testID="avatar-crop-zoom-in"
                >
                  <Ionicons name="add" size={18} color={theme.colors.textPrimary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    setZoom(1);
                    setOffset({ x: 0, y: 0 });
                  }}
                  style={styles.resetChip}
                  accessibilityLabel="Reset crop position"
                  testID="avatar-crop-reset"
                >
                  <Text style={styles.resetChipText}>Reset</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.actionsRow}>
                <SecondaryButton
                  title="Change"
                  icon="images-outline"
                  variant="outline"
                  disabled={isProcessingCrop}
                  onPress={handlePickFromGallery}
                  style={{ flex: 0.9 }}
                />
                <PrimaryButton
                  title={isProcessingCrop ? 'Cropping...' : 'Preview Crop'}
                  icon="eye-outline"
                  loading={isProcessingCrop}
                  onPress={handleGenerateCropPreview}
                  style={{ flex: 1.25 }}
                  testID="avatar-crop-preview-btn"
                />
              </View>
            </View>
          )}

          {isProcessingCrop ? (
            <View style={styles.busyNote}>
              <ActivityIndicator size="small" color={theme.colors.accentPrimary} />
              <Text style={styles.busyText}>Preparing 1:1 square crop...</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: theme.colors.backgroundOverlay,
      justifyContent: 'center',
      padding: spacing.lg,
    },
    card: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.lg,
      gap: spacing.md,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    title: {
      ...theme.typography.h3,
    },
    subtitle: {
      ...theme.typography.caption,
      marginTop: 2,
    },
    closeBtn: {
      width: 32,
      height: 32,
      borderRadius: radius.full,
      backgroundColor: theme.colors.backgroundElevated,
      alignItems: 'center',
      justifyContent: 'center',
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
      padding: spacing.sm + 2,
      borderRadius: radius.md,
      backgroundColor: theme.colors.dangerSoft,
      borderWidth: 1,
      borderColor: theme.colors.danger,
    },
    errorText: {
      ...theme.typography.caption,
      color: theme.colors.danger,
      flex: 1,
      fontWeight: '600',
    },
    pickStage: {
      gap: spacing.md,
    },
    pickPlaceholder: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.xl,
      paddingHorizontal: spacing.md,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: theme.colors.borderStrong,
      backgroundColor: theme.colors.backgroundElevated,
      gap: spacing.sm,
    },
    pickHint: {
      ...theme.typography.caption,
      textAlign: 'center',
      maxWidth: 260,
    },
    cropStage: {
      alignItems: 'center',
      gap: spacing.md,
    },
    cropViewport: {
      width: CROP_VIEWPORT_SIZE,
      height: CROP_VIEWPORT_SIZE,
      borderRadius: radius.md,
      overflow: 'hidden',
      backgroundColor: '#111512',
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: theme.colors.accentPrimary,
    },
    cropGridOverlay: {
      ...StyleSheet.absoluteFill,
    },
    gridLineH: {
      position: 'absolute',
      left: 0,
      right: 0,
      height: 1,
      backgroundColor: 'rgba(255,255,255,0.28)',
    },
    gridLineV: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      width: 1,
      backgroundColor: 'rgba(255,255,255,0.28)',
    },
    circleGuide: {
      position: 'absolute',
      inset: 8,
      borderRadius: radius.full,
      borderWidth: 1.5,
      borderColor: 'rgba(255,255,255,0.6)',
      borderStyle: 'dashed',
    },
    zoomBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: theme.colors.backgroundElevated,
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.xs + 2,
    },
    zoomBtn: {
      width: 32,
      height: 32,
      borderRadius: radius.full,
      backgroundColor: theme.colors.backgroundCard,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    zoomBtnDisabled: {
      opacity: 0.45,
    },
    zoomLabel: {
      ...theme.typography.labelMd,
      minWidth: 80,
      textAlign: 'center',
    },
    resetChip: {
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: 6,
      borderRadius: radius.full,
      backgroundColor: theme.colors.accentSoft,
    },
    resetChipText: {
      ...theme.typography.caption,
      fontWeight: '700',
      color: theme.colors.accentPrimary,
    },
    previewStage: {
      gap: spacing.md,
    },
    previewComparisonRow: {
      flexDirection: 'row',
      justifyContent: 'space-around',
      alignItems: 'center',
      paddingVertical: spacing.md,
      backgroundColor: theme.colors.backgroundElevated,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    previewBox: {
      alignItems: 'center',
      gap: spacing.xs + 2,
    },
    previewSquareImage: {
      width: 96,
      height: 96,
      borderRadius: radius.md,
      borderWidth: 2,
      borderColor: theme.colors.accentPrimary,
    },
    previewCaption: {
      ...theme.typography.caption,
      fontWeight: '600',
    },
    progressBox: {
      gap: spacing.xs,
    },
    progressBarTrack: {
      height: 6,
      borderRadius: radius.full,
      backgroundColor: theme.colors.backgroundElevated,
      overflow: 'hidden',
    },
    progressBarFill: {
      height: '100%',
      backgroundColor: theme.colors.accentPrimary,
    },
    progressLabel: {
      ...theme.typography.caption,
      textAlign: 'center',
      color: theme.colors.accentPrimary,
      fontWeight: '600',
    },
    actionsRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      width: '100%',
    },
    busyNote: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
    },
    busyText: {
      ...theme.typography.caption,
    },
  });
