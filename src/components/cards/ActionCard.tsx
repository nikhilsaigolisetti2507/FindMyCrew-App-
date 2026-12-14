import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';

interface ActionCardProps {
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  accentColor?: string;
  featured?: boolean;
  onPress: () => void;
  testID?: string;
}

export const ActionCard: React.FC<ActionCardProps> = ({
  title,
  subtitle,
  icon,
  accentColor,
  featured = false,
  onPress,
  testID,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const resolvedAccent = accentColor ?? theme.colors.accentPrimary;

  return (
    <TouchableOpacity
      activeOpacity={0.86}
      onPress={onPress}
      testID={testID}
      accessibilityRole="button"
      style={[styles.touchable, theme.shadows.card]}
    >
      <LinearGradient
        colors={
          featured
            ? [theme.colors.accentSoft, theme.colors.backgroundCard]
            : theme.colors.gradients.card
        }
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          styles.card,
          featured && { borderColor: theme.colors.accentPrimary },
        ]}
      >
        <View
          style={[
            styles.iconWrap,
            { backgroundColor: `${resolvedAccent}26` },
          ]}
        >
          <Ionicons name={icon} size={24} color={resolvedAccent} />
        </View>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.subtitle} numberOfLines={2}>
          {subtitle}
        </Text>
        <View style={styles.arrowRow}>
          <Text style={[styles.cta, { color: resolvedAccent }]}>Open</Text>
          <Ionicons name="arrow-forward" size={14} color={resolvedAccent} />
        </View>
      </LinearGradient>
    </TouchableOpacity>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    touchable: {
      flex: 1,
      borderRadius: radius.lg,
    },
    card: {
      flex: 1,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.md,
      minHeight: 152,
      justifyContent: 'space-between',
    },
    iconWrap: {
      width: 46,
      height: 46,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.sm + 4,
    },
    title: {
      ...theme.typography.h3,
      fontSize: 16,
    },
    subtitle: {
      ...theme.typography.caption,
      fontSize: 12,
      marginTop: 4,
      lineHeight: 17,
    },
    arrowRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      marginTop: spacing.sm + 2,
    },
    cta: {
      fontSize: 12,
      fontWeight: '700',
    },
  });
