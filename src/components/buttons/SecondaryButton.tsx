import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, spacing, typography } from '../../theme';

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
  const isDisabled = disabled || loading;

  const palette =
    variant === 'danger'
      ? {
          bg: colors.dangerSoft,
          border: '#E5BEBE',
          text: colors.onDangerSoft,
        }
      : variant === 'outline'
      ? {
          bg: colors.backgroundSecondary,
          border: colors.borderStrong,
          text: colors.accentSecondary,
        }
      : {
          bg: colors.backgroundElevated,
          border: colors.borderSubtle,
          text: colors.textPrimary,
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

const styles = StyleSheet.create({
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
    ...typography.button,
    fontSize: 15,
  },
  disabled: {
    opacity: 0.55,
  },
});
