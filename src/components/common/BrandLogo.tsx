import React, { useMemo } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { APP_INFO } from '../../constants';

const FINDMYCREW_APP_ICON = require('../../../assets/icon.png');

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  layout?: 'vertical' | 'inline';
  showText?: boolean;
  showTagline?: boolean;
  testID?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  layout = 'vertical',
  showText = true,
  showTagline = false,
  testID,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const boxSize =
    size === 'lg' ? 84 : size === 'sm' ? (layout === 'inline' ? 28 : 32) : 52;
  const badgeRadius =
    size === 'lg' ? radius.xl : size === 'sm' ? radius.sm : radius.md;

  return (
    <View
      testID={testID}
      style={[styles.container, layout === 'inline' && styles.inlineContainer]}
    >
      <View
        style={[
          styles.badge,
          {
            width: boxSize,
            height: boxSize,
            borderRadius: badgeRadius,
          },
        ]}
      >
        <Image
          source={FINDMYCREW_APP_ICON}
          resizeMode="contain"
          accessibilityRole="image"
          accessibilityLabel="FindMyCrew app logo"
          testID={testID ? `${testID}-image` : 'brand-logo-image'}
          style={{
            width: boxSize,
            height: boxSize,
            borderRadius: badgeRadius,
          }}
        />
      </View>
      {showText ? (
        <View
          style={
            layout === 'inline'
              ? styles.textInline
              : size === 'lg'
              ? styles.textCenter
              : styles.textRow
          }
        >
          <Text
            style={[
              styles.brandName,
              size === 'sm' && styles.brandNameSmall,
              layout === 'inline' && styles.brandNameInline,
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
    inlineContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    badge: {
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    textCenter: {
      alignItems: 'center',
      marginTop: spacing.md,
    },
    textRow: {
      alignItems: 'center',
      marginTop: spacing.xs,
    },
    textInline: {
      alignItems: 'flex-start',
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
    brandNameInline: {
      fontSize: 15,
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
