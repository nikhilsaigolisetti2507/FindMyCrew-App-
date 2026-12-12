import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MemberLocationStatus } from '../../types';
import { colors, radius, shadows } from '../../theme';

interface MemberMarkerPinProps {
  initials: string;
  displayName: string;
  color: string;
  isSharing: boolean;
  profileImageUrl?: string | null;
  locationStatus?: MemberLocationStatus;
  isCurrentUser?: boolean;
  isSelected?: boolean;
  onPress?: () => void;
}

export const MemberMarkerPin: React.FC<MemberMarkerPinProps> = React.memo(({
  initials,
  displayName,
  color,
  isSharing,
  profileImageUrl,
  locationStatus,
  isCurrentUser = false,
  isSelected = false,
  onPress,
}) => {
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [profileImageUrl]);

  const firstName = isCurrentUser ? 'You' : displayName.split(' ')[0];
  const showPhoto = Boolean(profileImageUrl && !imageError);

  const badgeColor =
    locationStatus === 'LIVE'
      ? colors.success
      : locationStatus === 'BUFFERED' || locationStatus === 'STALE'
      ? colors.warning
      : locationStatus === 'OFFLINE'
      ? colors.textMuted
      : isSharing
      ? colors.success
      : colors.warning;

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={onPress}
      disabled={!onPress}
      style={styles.container}
    >
      <View
        style={[
          styles.outerHalo,
          {
            borderColor: isSelected
              ? colors.textPrimary
              : isSharing
              ? `${color}66`
              : 'transparent',
            backgroundColor: isSelected
              ? `${color}40`
              : isSharing
              ? `${color}24`
              : 'transparent',
          },
        ]}
      >
        <View
          style={[
            styles.circle,
            shadows.floating,
            {
              backgroundColor: color,
              borderColor: isSelected ? colors.textPrimary : colors.white,
              transform: [{ scale: isSelected ? 1.12 : 1 }],
            },
          ]}
        >
          {showPhoto ? (
            <Image
              source={{ uri: profileImageUrl! }}
              accessibilityLabel={`${displayName} profile photo`}
              style={styles.avatarImage}
              onError={() => setImageError(true)}
            />
          ) : (
            <Text style={styles.initials}>{initials}</Text>
          )}
          <View
            style={[
              styles.liveBadge,
              {
                backgroundColor: badgeColor,
              },
            ]}
          />
        </View>
      </View>

      <View
        style={[
          styles.pointer,
          { borderTopColor: isSelected ? colors.textPrimary : color },
        ]}
      />

      <View
        style={[
          styles.labelPill,
          shadows.card,
          isSelected && {
            backgroundColor: colors.accentSoft,
            borderColor: colors.accentPrimary,
          },
        ]}
      >
        <Text
          style={[
            styles.labelText,
            isSelected && { color: colors.onPrimarySoft },
          ]}
          numberOfLines={1}
        >
          {firstName}
        </Text>
      </View>
    </TouchableOpacity>
  );
});

interface ClusterMarkerPinProps {
  count: number;
  color: string;
  onPress?: () => void;
}

export const ClusterMarkerPin: React.FC<ClusterMarkerPinProps> = React.memo(({
  count,
  color,
  onPress,
}) => (
  <TouchableOpacity
    activeOpacity={0.9}
    onPress={onPress}
    disabled={!onPress}
    style={styles.container}
  >
    <View
      style={[
        styles.outerHalo,
        {
          borderColor: colors.accentPrimary,
          backgroundColor: 'rgba(120, 149, 121, 0.24)',
        },
      ]}
    >
      <View
        style={[
          styles.circle,
          shadows.floating,
          {
            backgroundColor: colors.accentSecondary,
            borderColor: color || colors.white,
          },
        ]}
      >
        <Text style={styles.initials}>{count}</Text>
      </View>
    </View>
    <View style={[styles.labelPill, shadows.card]}>
      <Text style={styles.labelText} numberOfLines={1}>
        {count} crew
      </Text>
    </View>
  </TouchableOpacity>
));

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
  },
  outerHalo: {
    padding: 5,
    borderRadius: radius.full,
    borderWidth: 1.5,
  },
  circle: {
    width: 42,
    height: 42,
    borderRadius: radius.full,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  avatarImage: {
    width: 37,
    height: 37,
    borderRadius: radius.full,
  },
  initials: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '800',
  },
  liveBadge: {
    position: 'absolute',
    top: -1,
    right: -1,
    width: 11,
    height: 11,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: colors.white,
  },
  pointer: {
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 7,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    marginTop: -2,
  },
  labelPill: {
    marginTop: 3,
    backgroundColor: colors.backgroundSecondary,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
    maxWidth: 96,
  },
  labelText: {
    color: colors.textPrimary,
    fontSize: 11,
    fontWeight: '700',
  },
});
