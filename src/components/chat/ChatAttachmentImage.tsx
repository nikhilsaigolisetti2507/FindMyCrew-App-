import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../hooks';
import {
  cacheChatImageDimensions,
  computeChatImageDisplaySize,
  getCachedChatImageDimensions,
  ImageDimensions,
} from '../../services';

interface ChatAttachmentImageProps {
  uri: string;
  fallbackUri?: string | null;
  initialWidth?: number | null;
  initialHeight?: number | null;
  onPress: () => void;
  onLongPress?: () => void;
  maxWidth?: number;
  maxHeight?: number;
  shouldLoadMedia?: boolean;
  testID?: string;
  touchTestID?: string;
  accessibilityLabel?: string;
}

export const ChatAttachmentImage: React.FC<ChatAttachmentImageProps> = ({
  uri,
  fallbackUri,
  initialWidth,
  initialHeight,
  onPress,
  onLongPress,
  maxWidth = 244,
  maxHeight = 310,
  shouldLoadMedia = true,
  testID,
  touchTestID,
  accessibilityLabel = 'Chat photo attachment. Tap to view full screen.',
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [useFallback, setUseFallback] = useState(false);
  const effectiveUri = useFallback && fallbackUri ? fallbackUri : uri;

  const initialPreset =
    typeof initialWidth === 'number' &&
    typeof initialHeight === 'number' &&
    initialWidth > 0 &&
    initialHeight > 0
      ? { width: initialWidth, height: initialHeight }
      : null;

  const [naturalSize, setNaturalSize] = useState<ImageDimensions | null>(
    () => initialPreset ?? getCachedChatImageDimensions(effectiveUri)
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    () => !getCachedChatImageDimensions(effectiveUri) && !initialPreset
  );
  const [hasError, setHasError] = useState(false);
  const [retrySeed, setRetrySeed] = useState(0);

  useEffect(() => {
    setUseFallback(false);
  }, [uri]);

  useEffect(() => {
    const known = initialPreset ?? getCachedChatImageDimensions(effectiveUri);
    if (known && effectiveUri) {
      cacheChatImageDimensions(effectiveUri, known.width, known.height);
    }
    setNaturalSize(known);
    setIsLoading(!getCachedChatImageDimensions(effectiveUri));
    setHasError(false);

    if (
      !shouldLoadMedia ||
      getCachedChatImageDimensions(effectiveUri) ||
      !effectiveUri ||
      typeof Image.getSize !== 'function'
    ) {
      return;
    }

    let active = true;
    try {
      const maybePromise = Image.getSize(
        effectiveUri,
        (width, height) => {
          if (!active) return;
          if (width > 0 && height > 0) {
            cacheChatImageDimensions(effectiveUri, width, height);
            setNaturalSize({ width, height });
            setIsLoading(false);
          }
        },
        () => {
          // Fallback smoothly to Image.onLoad measurement
        }
      ) as unknown;
      if (
        maybePromise &&
        typeof (maybePromise as { catch?: unknown }).catch === 'function'
      ) {
        (maybePromise as Promise<unknown>).catch(() => undefined);
      }
    } catch {
      // Fallback smoothly to Image.onLoad measurement
    }

    return () => {
      active = false;
    };
  }, [effectiveUri, shouldLoadMedia, retrySeed]);

  const displaySize = useMemo(
    () =>
      computeChatImageDisplaySize(
        naturalSize?.width,
        naturalSize?.height,
        { maxWidth, maxHeight }
      ),
    [maxHeight, maxWidth, naturalSize]
  );

  const handleImageLoad = useCallback(
    (event: { nativeEvent?: { source?: { width?: number; height?: number } } }) => {
      const measuredW = event.nativeEvent?.source?.width;
      const measuredH = event.nativeEvent?.source?.height;
      if (measuredW && measuredH) {
        cacheChatImageDimensions(effectiveUri, measuredW, measuredH);
        setNaturalSize((prev) =>
          prev && prev.width === measuredW && prev.height === measuredH
            ? prev
            : { width: measuredW, height: measuredH }
        );
      }
      setIsLoading(false);
      setHasError(false);
    },
    [effectiveUri]
  );

  if (hasError) {
    return (
      <TouchableOpacity
        activeOpacity={0.82}
        onPress={() => {
          setUseFallback(false);
          setHasError(false);
          setIsLoading(true);
          setRetrySeed((prev) => prev + 1);
        }}
        onLongPress={onLongPress}
        style={[
          styles.errorFrame,
          { width: displaySize.width, height: 148 },
        ]}
        accessibilityRole="button"
        accessibilityLabel="Image unavailable. Tap to reload."
        testID={touchTestID}
      >
        <Ionicons
          name="image-outline"
          size={24}
          color={theme.colors.textSecondary}
        />
        <Text style={styles.errorText}>Image unavailable · Tap to retry</Text>
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={260}
      style={[
        styles.frame,
        {
          width: displaySize.width,
          height: displaySize.height,
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={touchTestID}
    >
      {shouldLoadMedia ? (
        <Image
          key={`${effectiveUri}-${retrySeed}`}
          source={{ uri: effectiveUri }}
          resizeMode="contain"
          onLoad={handleImageLoad}
          onError={() => {
            if (!useFallback && fallbackUri && fallbackUri !== effectiveUri) {
              setUseFallback(true);
              setIsLoading(true);
              return;
            }
            setIsLoading(false);
            setHasError(true);
          }}
          style={{
            width: displaySize.width,
            height: displaySize.height,
          }}
          testID={testID}
        />
      ) : (
        <View
          style={{
            width: displaySize.width,
            height: displaySize.height,
            alignItems: 'center',
            justifyContent: 'center',
          }}
          testID={testID ? `${testID}-placeholder` : undefined}
        >
          <Ionicons
            name="image-outline"
            size={24}
            color={theme.colors.textMuted}
          />
        </View>
      )}

      {shouldLoadMedia && isLoading ? (
        <View style={styles.loadingOverlay} pointerEvents="none">
          <ActivityIndicator size="small" color={theme.colors.accentPrimary} />
        </View>
      ) : null}

      <View style={styles.zoomBadge} pointerEvents="none">
        <Ionicons name="expand-outline" size={12} color="#FFFFFF" />
      </View>
    </TouchableOpacity>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    frame: {
      borderRadius: radius.md,
      overflow: 'hidden',
      backgroundColor: theme.colors.backgroundElevated,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    loadingOverlay: {
      ...StyleSheet.absoluteFill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.backgroundElevated,
    },
    zoomBadge: {
      position: 'absolute',
      right: 6,
      bottom: 6,
      width: 22,
      height: 22,
      borderRadius: radius.full,
      backgroundColor: 'rgba(17, 24, 39, 0.52)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    errorFrame: {
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundElevated,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.md,
      gap: spacing.xs + 2,
    },
    errorText: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      textAlign: 'center',
      fontWeight: '600',
    },
  });
