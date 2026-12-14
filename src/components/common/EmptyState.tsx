import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { PrimaryButton, SecondaryButton } from '../buttons';

interface EmptyStateProps {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
}) => {
  const { theme, colors } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <View style={styles.container}>
      <View style={styles.iconWrap}>
        <Ionicons name={icon} size={30} color={colors.accentSecondary} />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.description}>{description}</Text>
      {actionLabel && onAction ? (
        <PrimaryButton
          title={actionLabel}
          onPress={onAction}
          style={styles.button}
        />
      ) : null}
      {secondaryActionLabel && onSecondaryAction ? (
        <SecondaryButton
          title={secondaryActionLabel}
          variant="outline"
          onPress={onSecondaryAction}
          style={styles.secondaryButton}
        />
      ) : null}
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    container: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.xl,
      alignItems: 'center',
    },
    iconWrap: {
      width: 60,
      height: 60,
      borderRadius: radius.full,
      backgroundColor: theme.colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.md,
    },
    title: {
      ...theme.typography.h3,
      textAlign: 'center',
      marginBottom: spacing.xs + 2,
    },
    description: {
      ...theme.typography.body,
      fontSize: 14,
      textAlign: 'center',
    },
    button: {
      marginTop: spacing.md + 4,
      minWidth: 180,
    },
    secondaryButton: {
      marginTop: spacing.sm + 2,
      minWidth: 180,
    },
  });
