import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, shadows, spacing } from '../../theme';
import { APP_INFO } from '../../constants';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  showTagline?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  showText = true,
  showTagline = false,
}) => {
  const boxSize = size === 'lg' ? 88 : size === 'sm' ? 38 : 54;
  const iconSize = size === 'lg' ? 42 : size === 'sm' ? 19 : 26;

  return (
    <View style={styles.container}>
      <View style={[styles.halo, { width: boxSize + 14, height: boxSize + 14 }]}>
        <LinearGradient
          colors={colors.gradients.brand}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            styles.badge,
            shadows.glow,
            {
              width: boxSize,
              height: boxSize,
              borderRadius: size === 'sm' ? radius.sm : radius.lg,
            },
          ]}
        >
          <Ionicons name="navigate" size={iconSize} color={colors.onPrimary} />
          <View
            style={[
              styles.dot,
              size === 'sm' && styles.dotSmall,
              size === 'lg' && styles.dotLarge,
            ]}
          />
        </LinearGradient>
      </View>
      {showText ? (
        <View style={size === 'lg' ? styles.textCenter : styles.textRow}>
          <Text
            style={[
              styles.brandName,
              size === 'sm' && styles.brandNameSmall,
              size === 'lg' && styles.brandNameLarge,
            ]}
          >
            FindMy<Text style={styles.brandAccent}>Crew</Text>
          </Text>
          {showTagline ? (
            <Text style={styles.tagline}>{APP_INFO.tagline}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    flexDirection: 'column',
  },
  halo: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
  },
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  dot: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    width: 9,
    height: 9,
    borderRadius: radius.full,
    backgroundColor: colors.success,
    borderWidth: 2,
    borderColor: colors.backgroundPrimary,
  },
  dotSmall: {
    bottom: 4,
    right: 4,
    width: 7,
    height: 7,
  },
  dotLarge: {
    bottom: 12,
    right: 12,
    width: 14,
    height: 14,
  },
  textCenter: {
    alignItems: 'center',
    marginTop: spacing.md,
  },
  textRow: {
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  brandName: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.4,
  },
  brandNameSmall: {
    fontSize: 18,
  },
  brandNameLarge: {
    fontSize: 34,
  },
  brandAccent: {
    color: colors.accentSecondary,
  },
  tagline: {
    color: colors.textSecondary,
    fontSize: 14,
    marginTop: spacing.xs + 2,
    textAlign: 'center',
    letterSpacing: 0.2,
  },
});
