import React, { useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppTheme, radius } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { resolveMediaUrl } from '../../services/api/httpClient';

interface CurrentLocationMarkerProps {
  initials: string;
  profileImageUrl?: string | null;
  label?: string;
  isSelected?: boolean;
  onPress?: () => void;
}

/**
 * Theme-aligned current-device GPS marker rendered on Google Maps.
 * Preserves FindMyCrew's existing warm sage and charcoal palette across light/dark modes.
 */
export const CurrentLocationMarker: React.FC<CurrentLocationMarkerProps> = ({
  initials,
  profileImageUrl,
  label = 'You (GPS)',
  isSelected = false,
  onPress,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [imageError, setImageError] = useState(false);

  const resolvedImageUrl = useMemo(
    () => resolveMediaUrl(profileImageUrl),
    [profileImageUrl]
  );

  useEffect(() => {
    setImageError(false);
  }, [resolvedImageUrl]);

  const showPhoto = Boolean(resolvedImageUrl && !imageError);
  const circleBg = theme.isDark
    ? theme.colors.backgroundCard
    : theme.colors.accentSecondary;

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={onPress}
      disabled={!onPress}
      style={styles.container}
    >
      <View
        style={[
          styles.outerPulse,
          {
            borderColor: isSelected
              ? theme.colors.accentSecondary
              : theme.colors.accentPrimary,
            backgroundColor: isSelected
              ? 'rgba(145, 184, 154, 0.28)'
              : 'rgba(120, 149, 121, 0.24)',
          },
        ]}
      >
        <View
          style={[
            styles.circle,
            theme.shadows.floating,
            {
              backgroundColor: circleBg,
              borderColor: theme.isDark
                ? theme.colors.accentSecondary
                : theme.colors.white,
              transform: [{ scale: isSelected ? 1.1 : 1 }],
            },
          ]}
        >
          {showPhoto ? (
            <Image
              source={{ uri: resolvedImageUrl! }}
              accessibilityLabel={`${label} profile photo`}
              style={styles.avatarImage}
              onError={() => setImageError(true)}
            />
          ) : (
            <Text style={styles.initials}>{initials}</Text>
          )}
          <View style={styles.liveDot} />
        </View>
      </View>

      <View
        style={[
          styles.pointer,
          {
            borderTopColor: theme.isDark
              ? theme.colors.accentSecondary
              : theme.colors.accentSecondary,
          },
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
          {label}
        </Text>
      </View>
    </TouchableOpacity>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    container: {
      alignItems: 'center',
    },
    outerPulse: {
      padding: 6,
      borderRadius: radius.full,
      borderWidth: 1.5,
    },
    circle: {
      width: 44,
      height: 44,
      borderRadius: radius.full,
      borderWidth: 3,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    avatarImage: {
      width: 38,
      height: 38,
      borderRadius: radius.full,
    },
    initials: {
      color: theme.colors.white,
      fontSize: 14,
      fontWeight: '800',
    },
    liveDot: {
      position: 'absolute',
      top: -1,
      right: -1,
      width: 12,
      height: 12,
      borderRadius: radius.full,
      backgroundColor: theme.colors.success,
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
      borderTopColor: theme.colors.accentSecondary,
      marginTop: -2,
    },
    labelPill: {
      marginTop: 3,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.accentPrimary,
      borderRadius: radius.full,
      paddingHorizontal: 8,
      paddingVertical: 2,
      maxWidth: 110,
    },
    labelText: {
      color: theme.colors.accentSecondary,
      fontSize: 11,
      fontWeight: '700',
    },
  });
