import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors, radius, shadows } from '../../theme';

interface CurrentLocationMarkerProps {
  initials: string;
  label?: string;
  isSelected?: boolean;
  onPress?: () => void;
}

/**
 * Theme-aligned current-device GPS marker rendered on Google Maps.
 * Preserves FindMyCrew's existing warm sage and charcoal palette.
 */
export const CurrentLocationMarker: React.FC<CurrentLocationMarkerProps> = ({
  initials,
  label = 'You (GPS)',
  isSelected = false,
  onPress,
}) => {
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
            borderColor: isSelected ? colors.accentSecondary : colors.accentPrimary,
            backgroundColor: isSelected
              ? 'rgba(45, 64, 46, 0.22)'
              : 'rgba(120, 149, 121, 0.24)',
          },
        ]}
      >
        <View
          style={[
            styles.circle,
            shadows.floating,
            {
              backgroundColor: colors.accentSecondary,
              borderColor: colors.white,
              transform: [{ scale: isSelected ? 1.1 : 1 }],
            },
          ]}
        >
          <Text style={styles.initials}>{initials}</Text>
          <View style={styles.liveDot} />
        </View>
      </View>

      <View style={styles.pointer} />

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
          {label}
        </Text>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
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
  initials: {
    color: colors.white,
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
    backgroundColor: colors.success,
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
    borderTopColor: colors.accentSecondary,
    marginTop: -2,
  },
  labelPill: {
    marginTop: 3,
    backgroundColor: colors.backgroundSecondary,
    borderWidth: 1,
    borderColor: colors.accentPrimary,
    borderRadius: radius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
    maxWidth: 110,
  },
  labelText: {
    color: colors.accentSecondary,
    fontSize: 11,
    fontWeight: '700',
  },
});
