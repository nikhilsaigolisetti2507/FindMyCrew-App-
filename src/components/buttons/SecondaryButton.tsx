import React, { useMemo } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';

interface SecondaryButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'default' | 'outline' | 'danger';
  loading?: boolean;
  disabled?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: ViewStyle;
  testID?: string;
}

export const SecondaryButton: React.FC<SecondaryButtonProps> = ({
  title,
  onPress,
  variant = 'default',
  loading = false,
  disabled = false,
  icon,
  style,
  testID,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const isDisabled = disabled || loading;

  const palette =
    variant === 'danger'
      ? {
          bg: theme.colors.dangerSoft,
          border: theme.colors.dangerBorder,
          text: theme.colors.danger,
        }
      : variant === 'outline'
      ? {
          bg: theme.colors.backgroundCard,
          border: theme.colors.borderSubtle,
          text: theme.colors.textPrimary,
        }
      : {
          bg: theme.colors.secondarySurface,
          border: theme.colors.secondarySurface,
          text: theme.colors.onSecondary,
        };

  return (
    <TouchableOpacity
      activeOpacity={0.82}
      disabled={isDisabled}
      onPress={onPress}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={[
        styles.button,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
        },
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.text} size="small" />
      ) : (
        <View style={styles.content}>
          {icon ? <Ionicons name={icon} size={18} color={palette.text} /> : null}
          <Text
            style={[styles.text, { color: palette.text, textAlign: 'center' }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {title}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    button: {
      minHeight: 50,
      borderRadius: radius.md,
      borderWidth: 1,
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    content: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    text: {
      ...theme.typography.button,
      fontSize: 15,
    },
    disabled: {
      opacity: 0.55,
    },
  });
