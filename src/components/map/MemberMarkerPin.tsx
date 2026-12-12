import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors, radius, shadows } from '../../theme';

interface MemberMarkerPinProps {
  initials: string;
  displayName: string;
  color: string;
  isSharing: boolean;
  isCurrentUser?: boolean;
  isSelected?: boolean;
  onPress?: () => void;
}

export const MemberMarkerPin: React.FC<MemberMarkerPinProps> = ({
  initials,
  displayName,
  color,
  isSharing,
  isCurrentUser = false,
  isSelected = false,
  onPress,
}) => {
  const firstName = isCurrentUser ? 'You' : displayName.split(' ')[0];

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
          <Text style={styles.initials}>{initials}</Text>
          <View
            style={[
              styles.liveBadge,
              {
                backgroundColor: isSharing ? colors.success : colors.warning,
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
};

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
