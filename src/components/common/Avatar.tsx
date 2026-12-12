import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { PresenceStatus } from '../../types';
import { colors, radius } from '../../theme';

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
          borderColor: ringColor ?? colors.white,
          borderWidth: ringColor ? 2.5 : 2,
        },
      ]}
    >
      {imageUrl ? (
        <Image
          source={{ uri: imageUrl }}
          style={{ width: size - 4, height: size - 4, borderRadius: radius.full }}
        />
      ) : (
        <Text style={[styles.initials, { fontSize }]}>{initials}</Text>
      )}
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

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  initials: {
    color: colors.white,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  statusDot: {
    position: 'absolute',
    bottom: -1,
    right: -1,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: colors.white,
  },
});
