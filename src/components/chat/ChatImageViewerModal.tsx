import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Image,
  Modal,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../common/Avatar';
import { useTheme, useToast } from '../../hooks';
import { downloadChatImageToGallery } from '../../services';
import { radius, spacing } from '../../theme';

export interface ChatViewerImageItem {
  uri: string;
  previewUri?: string | null;
  senderName?: string;
  senderInitials?: string;
  senderAvatarColor?: string;
  senderProfileImageUrl?: string | null;
  caption?: string | null;
  timestampLabel?: string;
  fileName?: string | null;
}

interface ChatImageViewerModalProps {
  visible: boolean;
  image: ChatViewerImageItem | null;
  onClose: () => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const ZOOM_STEP = 0.5;

function clampScale(next: number): number {
  return Number(Math.max(MIN_SCALE, Math.min(MAX_SCALE, next)).toFixed(2));
}

function clampTranslation(
  x: number,
  y: number,
  scale: number,
  viewportW: number,
  viewportH: number
): { x: number; y: number } {
  if (scale <= 1.01) {
    return { x: 0, y: 0 };
  }
  const maxOffsetX = Math.max(0, ((scale - 1) * viewportW) / 2);
  const maxOffsetY = Math.max(0, ((scale - 1) * viewportH) / 2);
  return {
    x: Math.max(-maxOffsetX, Math.min(maxOffsetX, x)),
    y: Math.max(-maxOffsetY, Math.min(maxOffsetY, y)),
  };
}

function getTouchDistance(
  touches: Array<{ pageX: number; pageY: number }>
): number {
  if (touches.length < 2) return 0;
  const dx = touches[0].pageX - touches[1].pageX;
  const dy = touches[0].pageY - touches[1].pageY;
  return Math.hypot(dx, dy);
}

export const ChatImageViewerModal: React.FC<ChatImageViewerModalProps> = ({
  visible,
  image,
  onClose,
}) => {
  const { theme } = useTheme();
  const { showToast } = useToast();
  const windowDims = Dimensions.get('window');

  const [zoomScale, setZoomScale] = useState(1);
  const [imageLoading, setImageLoading] = useState(true);
  const [imageLoadFailed, setImageLoadFailed] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadBanner, setDownloadBanner] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  const scaleRef = useRef(1);
  const translateRef = useRef({ x: 0, y: 0 });
  const panOriginRef = useRef({ x: 0, y: 0 });
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef(1);
  const lastTapRef = useRef(0);

  const animScale = useRef(new Animated.Value(1)).current;
  const animTranslateX = useRef(new Animated.Value(0)).current;
  const animTranslateY = useRef(new Animated.Value(0)).current;

  const applyTransform = useCallback(
    (nextScaleRaw: number, nextXRaw: number, nextYRaw: number, animated = false) => {
      const nextScale = clampScale(nextScaleRaw);
      const clampedPos = clampTranslation(
        nextXRaw,
        nextYRaw,
        nextScale,
        windowDims.width,
        windowDims.height * 0.72
      );

      scaleRef.current = nextScale;
      translateRef.current = clampedPos;
      setZoomScale(nextScale);

      if (animated) {
        Animated.parallel([
          Animated.spring(animScale, {
            toValue: nextScale,
            useNativeDriver: true,
            friction: 7,
            tension: 80,
          }),
          Animated.spring(animTranslateX, {
            toValue: clampedPos.x,
            useNativeDriver: true,
            friction: 7,
            tension: 80,
          }),
          Animated.spring(animTranslateY, {
            toValue: clampedPos.y,
            useNativeDriver: true,
            friction: 7,
            tension: 80,
          }),
        ]).start();
      } else {
        animScale.setValue(nextScale);
        animTranslateX.setValue(clampedPos.x);
        animTranslateY.setValue(clampedPos.y);
      }
    },
    [animScale, animTranslateX, animTranslateY, windowDims.height, windowDims.width]
  );

  const resetZoom = useCallback(() => {
    applyTransform(1, 0, 0, true);
  }, [applyTransform]);

  useEffect(() => {
    if (visible && image) {
      scaleRef.current = 1;
      translateRef.current = { x: 0, y: 0 };
      animScale.setValue(1);
      animTranslateX.setValue(0);
      animTranslateY.setValue(0);
      setZoomScale(1);
      setImageLoading(true);
      setImageLoadFailed(false);
      setIsDownloading(false);
      setDownloadProgress(0);
      setDownloadBanner(null);
    }
  }, [animScale, animTranslateX, animTranslateY, image, visible]);

  const handleToggleDoubleTap = useCallback(() => {
    const next = scaleRef.current > 1.2 ? 1 : 2.5;
    applyTransform(next, 0, 0, true);
  }, [applyTransform]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          Math.abs(gesture.dx) > 2 ||
          Math.abs(gesture.dy) > 2 ||
          gesture.numberActiveTouches > 1,
        onPanResponderGrant: (evt) => {
          const touches = evt.nativeEvent.touches;
          if (touches.length >= 2) {
            pinchStartDistRef.current = getTouchDistance(
              touches as unknown as Array<{ pageX: number; pageY: number }>
            );
            pinchStartScaleRef.current = scaleRef.current;
          } else {
            pinchStartDistRef.current = null;
            panOriginRef.current = { ...translateRef.current };
          }
        },
        onPanResponderMove: (evt, gesture) => {
          const touches = evt.nativeEvent.touches;
          if (touches.length >= 2) {
            const currentDist = getTouchDistance(
              touches as unknown as Array<{ pageX: number; pageY: number }>
            );
            if (!pinchStartDistRef.current || pinchStartDistRef.current <= 0) {
              pinchStartDistRef.current = currentDist;
              pinchStartScaleRef.current = scaleRef.current;
              return;
            }
            const nextScale =
              pinchStartScaleRef.current * (currentDist / pinchStartDistRef.current);
            applyTransform(
              nextScale,
              translateRef.current.x,
              translateRef.current.y,
              false
            );
            return;
          }

          if (scaleRef.current > 1.01) {
            applyTransform(
              scaleRef.current,
              panOriginRef.current.x + gesture.dx,
              panOriginRef.current.y + gesture.dy,
              false
            );
          }
        },
        onPanResponderRelease: (_evt, gesture) => {
          const wasTap =
            Math.abs(gesture.dx) < 6 &&
            Math.abs(gesture.dy) < 6 &&
            pinchStartDistRef.current === null;
          pinchStartDistRef.current = null;

          if (wasTap) {
            const now = Date.now();
            if (now - lastTapRef.current < 280) {
              lastTapRef.current = 0;
              handleToggleDoubleTap();
            } else {
              lastTapRef.current = now;
            }
          }
        },
        onPanResponderTerminate: () => {
          pinchStartDistRef.current = null;
        },
      }),
    [applyTransform, handleToggleDoubleTap]
  );

  const handleDownload = useCallback(async () => {
    if (!image?.uri || isDownloading) return;
    setIsDownloading(true);
    setDownloadProgress(4);
    setDownloadBanner(null);

    try {
      const outcome = await downloadChatImageToGallery(image.uri, {
        fileName: image.fileName || undefined,
        onProgress: (pct) => setDownloadProgress(pct),
      });
      const successMsg = `Saved "${outcome.fileName}" to ${outcome.locationLabel}.`;
      setDownloadBanner({ tone: 'success', message: successMsg });
      showToast('Image Downloaded', successMsg, 'success');
    } catch (err) {
      const failureMsg =
        err instanceof Error
          ? err.message
          : 'Unable to save image to your gallery right now.';
      setDownloadBanner({ tone: 'error', message: failureMsg });
      showToast('Download Failed', failureMsg, 'error');
    } finally {
      setIsDownloading(false);
    }
  }, [image, isDownloading, showToast]);

  const stageWidth = Math.max(280, windowDims.width);
  const stageHeight = Math.max(280, Math.round(windowDims.height * 0.68));

  return (
    <Modal
      visible={visible && Boolean(image)}
      transparent={false}
      animationType="fade"
      presentationStyle="overFullScreen"
      onRequestClose={onClose}
      testID="chat-image-viewer-modal"
    >
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        {/* Top Metadata & Actions Bar */}
        <View style={styles.topBar}>
          <View style={styles.senderRow}>
            {image?.senderName ? (
              <Avatar
                initials={
                  image.senderInitials ||
                  image.senderName.slice(0, 2).toUpperCase()
                }
                color={image.senderAvatarColor || theme.colors.accentPrimary}
                imageUrl={image.senderProfileImageUrl}
                size={36}
              />
            ) : null}
            <View style={styles.senderMeta}>
              <Text style={styles.senderName} numberOfLines={1}>
                {image?.senderName || 'Crew Photo'}
              </Text>
              {image?.timestampLabel ? (
                <Text style={styles.timestampText} numberOfLines={1}>
                  {image.timestampLabel}
                </Text>
              ) : null}
            </View>
          </View>

          <View style={styles.topActions}>
            <TouchableOpacity
              onPress={() => {
                handleDownload().catch(() => undefined);
              }}
              disabled={isDownloading}
              style={styles.topIconBtn}
              accessibilityRole="button"
              accessibilityLabel="Download image to gallery"
              testID="chat-viewer-download-btn"
            >
              {isDownloading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Ionicons name="download-outline" size={21} color="#FFFFFF" />
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={onClose}
              style={styles.topIconBtn}
              accessibilityRole="button"
              accessibilityLabel="Close full screen image viewer"
              testID="chat-viewer-close-btn"
            >
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Download Progress & Notification Banner */}
        {isDownloading ? (
          <View style={styles.statusBanner} testID="chat-viewer-download-progress">
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.max(8, downloadProgress)}%`,
                    backgroundColor: theme.colors.accentOrange,
                  },
                ]}
              />
            </View>
            <Text style={styles.statusText}>
              Saving to Pictures/FindMyCrew... {downloadProgress}%
            </Text>
          </View>
        ) : downloadBanner ? (
          <View
            style={[
              styles.statusBanner,
              downloadBanner.tone === 'success'
                ? styles.statusSuccess
                : styles.statusError,
            ]}
            testID="chat-viewer-download-status"
          >
            <Ionicons
              name={
                downloadBanner.tone === 'success'
                  ? 'checkmark-circle'
                  : 'alert-circle'
              }
              size={16}
              color="#FFFFFF"
            />
            <Text style={styles.statusText}>{downloadBanner.message}</Text>
          </View>
        ) : null}

        {/* Zoomable Pinch / Pan Image Canvas */}
        <View
          style={styles.stage}
          testID="chat-viewer-stage"
          {...panResponder.panHandlers}
        >
          {image?.uri ? (
            <Animated.View
              style={{
                width: stageWidth,
                height: stageHeight,
                alignItems: 'center',
                justifyContent: 'center',
                transform: [
                  { translateX: animTranslateX },
                  { translateY: animTranslateY },
                  { scale: animScale },
                ],
              }}
            >
              {image.previewUri &&
              image.previewUri !== image.uri &&
              imageLoading &&
              !imageLoadFailed ? (
                <Image
                  source={{ uri: image.previewUri }}
                  resizeMode="contain"
                  style={{
                    position: 'absolute',
                    width: stageWidth,
                    height: stageHeight,
                  }}
                />
              ) : null}
              <Image
                source={{ uri: image.uri }}
                resizeMode="contain"
                onLoad={() => {
                  setImageLoading(false);
                  setImageLoadFailed(false);
                }}
                onError={() => {
                  setImageLoading(false);
                  setImageLoadFailed(true);
                }}
                style={{
                  width: stageWidth,
                  height: stageHeight,
                }}
                testID="chat-viewer-image"
              />
            </Animated.View>
          ) : null}

          {imageLoading ? (
            <View style={styles.centerOverlay} pointerEvents="none">
              <ActivityIndicator size="large" color="#FFFFFF" />
            </View>
          ) : null}

          {imageLoadFailed ? (
            <View style={styles.centerOverlay}>
              <Ionicons name="image-outline" size={34} color="#A3A7AD" />
              <Text style={styles.errorLabel}>Unable to display full photo.</Text>
            </View>
          ) : null}
        </View>

        {/* Caption & Zoom Controls Footer */}
        <View style={styles.footerBar}>
          {image?.caption ? (
            <Text style={styles.captionText} numberOfLines={3}>
              {image.caption}
            </Text>
          ) : null}

          <View style={styles.controlsRow}>
            <View style={styles.zoomPill}>
              <TouchableOpacity
                onPress={() =>
                  applyTransform(
                    zoomScale - ZOOM_STEP,
                    translateRef.current.x,
                    translateRef.current.y,
                    true
                  )
                }
                disabled={zoomScale <= MIN_SCALE}
                style={[
                  styles.zoomBtn,
                  zoomScale <= MIN_SCALE && styles.zoomBtnDisabled,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Zoom out"
                testID="chat-viewer-zoom-out"
              >
                <Ionicons name="remove" size={18} color="#FFFFFF" />
              </TouchableOpacity>

              <Text style={styles.zoomLabel} testID="chat-viewer-zoom-label">
                {zoomScale.toFixed(1)}x
              </Text>

              <TouchableOpacity
                onPress={() =>
                  applyTransform(
                    zoomScale + ZOOM_STEP,
                    translateRef.current.x,
                    translateRef.current.y,
                    true
                  )
                }
                disabled={zoomScale >= MAX_SCALE}
                style={[
                  styles.zoomBtn,
                  zoomScale >= MAX_SCALE && styles.zoomBtnDisabled,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Zoom in"
                testID="chat-viewer-zoom-in"
              >
                <Ionicons name="add" size={18} color="#FFFFFF" />
              </TouchableOpacity>

              {zoomScale > 1.05 ? (
                <TouchableOpacity
                  onPress={resetZoom}
                  style={styles.resetBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Reset zoom"
                  testID="chat-viewer-zoom-reset"
                >
                  <Text style={styles.resetText}>Reset</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            <TouchableOpacity
              onPress={() => {
                handleDownload().catch(() => undefined);
              }}
              disabled={isDownloading}
              style={[
                styles.downloadActionBtn,
                { backgroundColor: theme.colors.accentOrange },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Save image to device gallery"
              testID="chat-viewer-save-pill"
            >
              <Ionicons name="download-outline" size={16} color="#FFFFFF" />
              <Text style={styles.downloadActionText}>
                {isDownloading ? `${downloadProgress}%` : 'Save'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0A0B0D',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255, 255, 255, 0.14)',
  },
  senderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
    minWidth: 0,
  },
  senderMeta: {
    flex: 1,
    minWidth: 0,
  },
  senderName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  timestampText: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.68)',
    marginTop: 1,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  topIconBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    marginTop: spacing.xs + 2,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 4,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  statusSuccess: {
    backgroundColor: '#2E7D4F',
  },
  statusError: {
    backgroundColor: '#C65B52',
  },
  statusText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  progressTrack: {
    width: 68,
    height: 6,
    borderRadius: radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radius.full,
  },
  stage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  centerOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  errorLabel: {
    color: '#D1D5DB',
    fontSize: 14,
    fontWeight: '600',
  },
  footerBar: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255, 255, 255, 0.14)',
    gap: spacing.sm,
    backgroundColor: 'rgba(10, 11, 13, 0.92)',
  },
  captionText: {
    fontSize: 14,
    lineHeight: 20,
    color: '#F3F4F6',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  zoomPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: radius.full,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 4,
  },
  zoomBtn: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomBtnDisabled: {
    opacity: 0.35,
  },
  zoomLabel: {
    minWidth: 40,
    textAlign: 'center',
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  resetBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  resetText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  downloadActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
  },
  downloadActionText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
});
