import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, shadows, spacing, typography } from '../../theme';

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
  accentColor = colors.accentPrimary,
  featured = false,
  onPress,
  testID,
}) => {
  return (
    <TouchableOpacity
      activeOpacity={0.86}
      onPress={onPress}
      testID={testID}
      accessibilityRole="button"
      style={[styles.touchable, shadows.card]}
    >
      <LinearGradient
        colors={
          featured
            ? [colors.accentSoft, colors.backgroundSecondary]
            : colors.gradients.card
        }
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          styles.card,
          featured && { borderColor: colors.accentPrimary },
        ]}
      >
        <View
          style={[
            styles.iconWrap,
            { backgroundColor: `${accentColor}26` },
          ]}
        >
          <Ionicons name={icon} size={24} color={accentColor} />
        </View>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.subtitle} numberOfLines={2}>
          {subtitle}
        </Text>
        <View style={styles.arrowRow}>
          <Text style={[styles.cta, { color: accentColor }]}>Open</Text>
          <Ionicons name="arrow-forward" size={14} color={accentColor} />
        </View>
      </LinearGradient>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  touchable: {
    flex: 1,
    borderRadius: radius.lg,
  },
  card: {
    flex: 1,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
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
    ...typography.h3,
    fontSize: 16,
  },
  subtitle: {
    ...typography.caption,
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
