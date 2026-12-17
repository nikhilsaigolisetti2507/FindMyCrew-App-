import React, { useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MemberLocationStatus } from '../../types';
import { AppTheme, radius } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { resolveMediaUrl } from '../../services/api/httpClient';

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
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [imageError, setImageError] = useState(false);

  const firstName = isCurrentUser ? 'You' : displayName.split(' ')[0];
  const resolvedImageUrl = useMemo(
    () => resolveMediaUrl(profileImageUrl),
    [profileImageUrl]
  );

  useEffect(() => {
    setImageError(false);
  }, [resolvedImageUrl]);

  const showPhoto = Boolean(resolvedImageUrl && !imageError);

  const badgeColor =
    locationStatus === 'LIVE'
      ? theme.colors.success
      : locationStatus === 'BUFFERED' || locationStatus === 'STALE'
      ? theme.colors.warning
      : locationStatus === 'OFFLINE'
      ? theme.colors.textMuted
      : isSharing
      ? theme.colors.success
      : theme.colors.warning;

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
              ? theme.colors.textPrimary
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
            theme.shadows.floating,
            {
              backgroundColor: color,
              borderColor: isSelected
                ? theme.colors.textPrimary
                : theme.colors.white,
              transform: [{ scale: isSelected ? 1.12 : 1 }],
            },
          ]}
        >
          {showPhoto ? (
            <Image
              source={{ uri: resolvedImageUrl! }}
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
          { borderTopColor: isSelected ? theme.colors.textPrimary : color },
        ]}
      />

      <View
        style={[
          styles.labelPill,
          theme.shadows.card,
          isSelected && {
            backgroundColor: theme.colors.accentSoft,
            borderColor: theme.colors.accentPrimary,
          },
        ]}
      >
        <Text
          style={[
            styles.labelText,
            isSelected && { color: theme.colors.onPrimarySoft },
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
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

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
            borderColor: theme.colors.accentPrimary,
            backgroundColor: 'rgba(120, 149, 121, 0.24)',
          },
        ]}
      >
        <View
          style={[
            styles.circle,
            theme.shadows.floating,
            {
              backgroundColor: theme.isDark
                ? theme.colors.backgroundCard
                : theme.colors.accentSecondary,
              borderColor: color || theme.colors.white,
            },
          ]}
        >
          <Text style={styles.initials}>{count}</Text>
        </View>
      </View>
      <View style={[styles.labelPill, theme.shadows.card]}>
        <Text style={styles.labelText} numberOfLines={1}>
          {count} crew
        </Text>
      </View>
    </TouchableOpacity>
  );
});

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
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
      color: theme.colors.white,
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
      borderColor: theme.colors.white,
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
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      borderRadius: radius.full,
      paddingHorizontal: 8,
      paddingVertical: 2,
      maxWidth: 96,
    },
    labelText: {
      color: theme.colors.textPrimary,
      fontSize: 11,
      fontWeight: '700',
    },
  });
