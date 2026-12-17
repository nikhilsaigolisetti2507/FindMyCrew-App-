import React, { useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { PresenceStatus } from '../../types';
import { AppTheme, radius } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { resolveMediaUrl } from '../../services/api/httpClient';

interface AvatarProps {
  initials: string;
  color: string;
  imageUrl?: string | null;
  size?: number;
  presenceStatus?: PresenceStatus;
  isOnline?: boolean;
  ringColor?: string;
  testID?: string;
}

export const Avatar: React.FC<AvatarProps> = ({
  initials,
  color,
  imageUrl,
  size = 46,
  presenceStatus,
  isOnline,
  ringColor,
  testID,
}) => {
  const { theme, colors } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const resolvedImageUrl = useMemo(() => resolveMediaUrl(imageUrl), [imageUrl]);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageLoaded(false);
    setImageFailed(false);
  }, [resolvedImageUrl]);

  // Instagram-style green active indicator ONLY for genuinely online/active users;
  // offline and paused users render cleanly without any dot.
  const showOnlineDot =
    isOnline === true || (isOnline === undefined && presenceStatus === 'ONLINE');
  const statusColor = showOnlineDot ? colors.success : undefined;

  const fontSize =
    size <= 28
      ? Math.max(9, Math.round(size * 0.36))
      : Math.max(12, Math.round(size * 0.36));
  const dotSize = Math.max(10, Math.round(size * 0.27));
  const borderWidth = ringColor ? 2.5 : 2;
  const innerSize = Math.max(12, size - borderWidth * 2);

  return (
    <View
      testID={testID}
      style={[
        styles.wrapper,
        {
          width: size,
          height: size,
          borderRadius: radius.full,
          backgroundColor: color,
          borderColor: ringColor ?? colors.backgroundCard,
          borderWidth,
        },
      ]}
    >
      {!resolvedImageUrl || imageFailed || !imageLoaded ? (
        <Text style={[styles.initials, { fontSize }]}>{initials}</Text>
      ) : null}
      {resolvedImageUrl && !imageFailed ? (
        <Image
          source={{ uri: resolvedImageUrl, cache: 'default' }}
          resizeMode="cover"
          onLoad={() => setImageLoaded(true)}
          onError={() => {
            setImageFailed(true);
            setImageLoaded(false);
          }}
          style={[
            styles.imageOverlay,
            {
              width: innerSize,
              height: innerSize,
              borderRadius: radius.full,
              opacity: imageLoaded ? 1 : 0,
            },
          ]}
        />
      ) : null}
      {statusColor ? (
        <View
          testID="avatar-online-dot"
          style={[
            styles.statusDot,
            {
              width: dotSize,
              height: dotSize,
              backgroundColor: statusColor,
            },
          ]}
        />
      ) : null}
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    wrapper: {
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    initials: {
      color: theme.colors.white,
      fontWeight: '800',
      letterSpacing: 0.3,
    },
    imageOverlay: {
      position: 'absolute',
    },
    statusDot: {
      position: 'absolute',
      bottom: -1,
      right: -1,
      borderRadius: radius.full,
      borderWidth: 2,
      borderColor: theme.colors.backgroundPrimary,
    },
  });
