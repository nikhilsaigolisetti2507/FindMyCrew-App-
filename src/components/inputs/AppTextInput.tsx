import React, { useMemo, useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';

interface AppTextInputProps extends TextInputProps {
  label?: string;
  error?: string;
  helperText?: string;
  leftIcon?: keyof typeof Ionicons.glyphMap;
  isPassword?: boolean;
  containerStyle?: ViewStyle;
}

export const AppTextInput: React.FC<AppTextInputProps> = ({
  label,
  error,
  helperText,
  leftIcon,
  isPassword = false,
  containerStyle,
  style,
  multiline,
  ...rest
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [focused, setFocused] = useState(false);
  const [passwordHidden, setPasswordHidden] = useState(isPassword);

  const borderColor = error
    ? theme.colors.danger
    : focused
    ? theme.colors.accentPrimary
    : theme.colors.borderSubtle;

  return (
    <View style={[styles.container, containerStyle]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View
        style={[
          styles.inputWrapper,
          multiline && styles.multilineWrapper,
          { borderColor },
          focused && styles.focusedWrapper,
        ]}
      >
        {leftIcon ? (
          <Ionicons
            name={leftIcon}
            size={18}
            color={
              error
                ? theme.colors.danger
                : focused
                ? theme.colors.accentSecondary
                : theme.colors.textMuted
            }
            style={[styles.leftIcon, multiline && styles.leftIconMultiline]}
          />
        ) : null}
        <TextInput
          placeholderTextColor={theme.colors.textMuted}
          secureTextEntry={isPassword ? passwordHidden : false}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          multiline={multiline}
          style={[
            styles.input,
            multiline && styles.multilineInput,
            style,
          ]}
          {...rest}
        />
        {isPassword ? (
          <TouchableOpacity
            onPress={() => setPasswordHidden((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel={passwordHidden ? 'Show password' : 'Hide password'}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons
              name={passwordHidden ? 'eye-outline' : 'eye-off-outline'}
              size={20}
              color={theme.colors.textSecondary}
            />
          </TouchableOpacity>
        ) : null}
      </View>
      {error ? (
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle" size={14} color={theme.colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : helperText ? (
        <Text style={styles.helperText}>{helperText}</Text>
      ) : null}
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    container: {
      marginBottom: spacing.md,
    },
    label: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontWeight: '600',
      marginBottom: spacing.xs + 2,
    },
    inputWrapper: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderRadius: radius.md,
      paddingHorizontal: spacing.gutterMd,
      minHeight: 48,
    },
    focusedWrapper: {
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1.5,
    },
    multilineWrapper: {
      alignItems: 'flex-start',
      paddingVertical: spacing.sm + 4,
      minHeight: 96,
    },
    leftIcon: {
      marginRight: spacing.sm + 2,
    },
    leftIconMultiline: {
      marginTop: 4,
    },
    input: {
      flex: 1,
      color: theme.colors.textPrimary,
      fontSize: 15,
      paddingVertical: 12,
    },
    multilineInput: {
      paddingVertical: 0,
      textAlignVertical: 'top',
      minHeight: 72,
    },
    errorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginTop: 6,
    },
    errorText: {
      color: theme.colors.danger,
      fontSize: 12,
      fontWeight: '500',
      flex: 1,
    },
    helperText: {
      color: theme.colors.textMuted,
      fontSize: 12,
      marginTop: 6,
    },
  });
