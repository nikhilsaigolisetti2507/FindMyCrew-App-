import React, { useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { PresenceStatus } from '../../types';
import { AppTheme, radius } from '../../theme';
import { useTheme } from '../../context/ThemeContext';

interface AvatarProps {
  initials: string;
  color: string;
  imageUrl?: string | null;
  size?: number;
  presenceStatus?: PresenceStatus;
  ringColor?: string;
}

export const Avatar: React.FC<AvatarProps> = ({
  initials,
  color,
  imageUrl,
  size = 46,
  presenceStatus,
  ringColor,
}) => {
  const { theme, colors } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageLoaded(false);
    setImageFailed(false);
  }, [imageUrl]);

  const statusColor =
    presenceStatus === 'ONLINE'
      ? colors.success
      : presenceStatus === 'SHARING_DISABLED'
      ? colors.warning
      : presenceStatus === 'OFFLINE'
      ? colors.textMuted
      : undefined;

  const fontSize = Math.max(12, Math.round(size * 0.36));
  const dotSize = Math.max(10, Math.round(size * 0.27));

  return (
    <View
      style={[
        styles.wrapper,
        {
          width: size,
          height: size,
          borderRadius: radius.full,
          backgroundColor: color,
          borderColor: ringColor ?? colors.backgroundCard,
          borderWidth: ringColor ? 2.5 : 2,
        },
      ]}
    >
      {!imageUrl || imageFailed || !imageLoaded ? (
        <Text style={[styles.initials, { fontSize }]}>{initials}</Text>
      ) : null}
      {imageUrl && !imageFailed ? (
        <Image
          source={{ uri: imageUrl }}
          onLoad={() => setImageLoaded(true)}
          onError={() => {
            setImageFailed(true);
            setImageLoaded(false);
          }}
          style={[
            styles.imageOverlay,
            {
              width: size - 4,
              height: size - 4,
              borderRadius: radius.full,
              opacity: imageLoaded ? 1 : 0,
            },
          ]}
        />
      ) : null}
      {statusColor ? (
        <View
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
