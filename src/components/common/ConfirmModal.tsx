import React, { useMemo } from 'react';
import { Modal, StyleSheet, Text, TouchableWithoutFeedback, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { PrimaryButton, SecondaryButton } from '../buttons';

interface ConfirmModalProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  icon = 'help-circle-outline',
  onConfirm,
  onCancel,
}) => {
  const { theme, colors, shadows } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const accent = destructive ? colors.danger : colors.accentSecondary;

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      onRequestClose={onCancel}
    >
      <TouchableWithoutFeedback onPress={onCancel}>
        <View style={styles.backdrop}>
          <TouchableWithoutFeedback>
            <View style={[styles.card, shadows.floating]}>
              <View
                style={[
                  styles.iconCircle,
                  {
                    backgroundColor: destructive
                      ? colors.dangerSoft
                      : colors.accentSoft,
                  },
                ]}
              >
                <Ionicons name={icon} size={28} color={accent} />
              </View>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.message}>{message}</Text>
              <View style={styles.actions}>
                <SecondaryButton
                  title={cancelLabel}
                  onPress={onCancel}
                  style={styles.actionBtn}
                />
                {destructive ? (
                  <SecondaryButton
                    title={confirmLabel}
                    variant="danger"
                    onPress={onConfirm}
                    style={styles.actionBtn}
                  />
                ) : (
                  <PrimaryButton
                    title={confirmLabel}
                    onPress={onConfirm}
                    style={styles.actionBtn}
                  />
                )}
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: theme.colors.backgroundOverlay,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.lg,
    },
    card: {
      width: '100%',
      maxWidth: 400,
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.lg,
      alignItems: 'center',
    },
    iconCircle: {
      width: 56,
      height: 56,
      borderRadius: radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.md,
    },
    title: {
      ...theme.typography.h2,
      textAlign: 'center',
      marginBottom: spacing.sm,
    },
    message: {
      ...theme.typography.body,
      textAlign: 'center',
      marginBottom: spacing.lg,
    },
    actions: {
      flexDirection: 'row',
      width: '100%',
      gap: spacing.sm + 4,
    },
    actionBtn: {
      flex: 1,
    },
  });
