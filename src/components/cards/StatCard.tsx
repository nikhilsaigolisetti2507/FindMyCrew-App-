import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';

interface StatCardProps {
  label: string;
  value: number | string;
  icon: keyof typeof Ionicons.glyphMap;
  accentColor?: string;
}

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  icon,
  accentColor,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const resolvedAccent = accentColor ?? theme.colors.accentSecondary;

  return (
    <View style={[styles.card, theme.shadows.card]}>
      <View
        style={[
          styles.iconCircle,
          { backgroundColor: `${resolvedAccent}22` },
        ]}
      >
        <Ionicons name={icon} size={18} color={resolvedAccent} />
      </View>
      <Text style={styles.value}>{value}</Text>
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    card: {
      flex: 1,
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      paddingVertical: spacing.md - 2,
      paddingHorizontal: spacing.sm + 4,
      alignItems: 'flex-start',
    },
    iconCircle: {
      width: 34,
      height: 34,
      borderRadius: radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.sm,
    },
    value: {
      color: theme.colors.textPrimary,
      fontSize: 22,
      fontWeight: '800',
    },
    label: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      fontWeight: '500',
      marginTop: 2,
    },
  });
