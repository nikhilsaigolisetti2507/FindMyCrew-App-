import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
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
  const { theme, colors } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const boxSize = size === 'lg' ? 80 : size === 'sm' ? 32 : 52;
  const iconSize = size === 'lg' ? 36 : size === 'sm' ? 16 : 24;

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.badge,
          {
            width: boxSize,
            height: boxSize,
            borderRadius: size === 'lg' ? radius.xl : size === 'sm' ? radius.sm : radius.md,
          },
        ]}
      >
        <Ionicons name="location-sharp" size={iconSize} color={colors.onPrimary} />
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
            FindMyCrew
          </Text>
          {showTagline ? (
            <Text style={styles.tagline}>{APP_INFO.tagline}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    container: {
      alignItems: 'center',
      flexDirection: 'column',
    },
    badge: {
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.accentPrimary,
      position: 'relative',
    },
    dot: {
      position: 'absolute',
      top: 7,
      right: 7,
      width: 8,
      height: 8,
      borderRadius: radius.full,
      backgroundColor: theme.colors.accentOrange,
      borderWidth: 2,
      borderColor: theme.colors.accentPrimary,
    },
    dotSmall: {
      top: 4,
      right: 4,
      width: 6,
      height: 6,
    },
    dotLarge: {
      top: 12,
      right: 12,
      width: 11,
      height: 11,
    },
    textCenter: {
      alignItems: 'center',
      marginTop: spacing.md,
    },
    textRow: {
      alignItems: 'center',
      marginTop: spacing.xs,
    },
    brandName: {
      fontSize: 22,
      fontWeight: '700',
      color: theme.colors.textPrimary,
      letterSpacing: -0.4,
    },
    brandNameSmall: {
      fontSize: 16,
    },
    brandNameLarge: {
      fontSize: 28,
      fontWeight: '700',
      letterSpacing: -0.5,
    },
    tagline: {
      color: theme.colors.textSecondary,
      fontSize: 14,
      marginTop: spacing.xs + 2,
      textAlign: 'center',
      lineHeight: 20,
    },
  });
