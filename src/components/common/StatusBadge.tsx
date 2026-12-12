import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing } from '../../theme';

type BadgeTone = 'success' | 'warning' | 'neutral' | 'accent' | 'danger';

interface StatusBadgeProps {
  label: string;
  tone?: BadgeTone;
  icon?: keyof typeof Ionicons.glyphMap;
}

const TONE_MAP: Record<
  BadgeTone,
  { bg: string; border: string; text: string }
> = {
  success: {
    bg: colors.successSoft,
    border: '#C5DEC9',
    text: colors.onSuccessSoft,
  },
  warning: {
    bg: colors.warningSoft,
    border: '#EAD2AD',
    text: colors.onWarningSoft,
  },
  accent: {
    bg: colors.accentSoft,
    border: '#C9D8C9',
    text: colors.onPrimarySoft,
  },
  danger: {
    bg: colors.dangerSoft,
    border: '#E5BEBE',
    text: colors.onDangerSoft,
  },
  neutral: {
    bg: colors.backgroundElevated,
    border: colors.borderSubtle,
    text: colors.textSecondary,
  },
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  label,
  tone = 'neutral',
  icon,
}) => {
  const palette = TONE_MAP[tone];

  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: palette.bg, borderColor: palette.border },
      ]}
    >
      {icon ? <Ionicons name={icon} size={12} color={palette.text} /> : null}
      <Text style={[styles.text, { color: palette.text }]}>{label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  text: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});
