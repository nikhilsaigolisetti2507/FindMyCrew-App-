import React, { useMemo } from 'react';
import { StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';

interface MockBannerProps {
  title?: string;
  message: string;
  tone?: 'info' | 'warning';
  style?: ViewStyle;
}

export const MockBanner: React.FC<MockBannerProps> = ({
  title = 'Phase 1 UI Preview',
  message,
  tone = 'info',
  style,
}) => {
  const { theme, colors } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const accent = tone === 'warning' ? colors.onWarningSoft : colors.onPrimarySoft;
  const bg = tone === 'warning' ? colors.warningSoft : colors.accentSoft;
  const border = tone === 'warning' ? colors.warningBorder : colors.accentBorder;

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: bg, borderColor: border },
        style,
      ]}
    >
      <Ionicons
        name={tone === 'warning' ? 'shield-checkmark-outline' : 'flask-outline'}
        size={18}
        color={accent}
        style={styles.icon}
      />
      <View style={styles.textWrap}>
        <Text style={[styles.title, { color: accent }]}>{title}</Text>
        <Text style={styles.message}>{message}</Text>
      </View>
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    container: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      borderWidth: 1,
      borderRadius: radius.md,
      padding: spacing.sm + 4,
      gap: spacing.sm + 2,
    },
    icon: {
      marginTop: 1,
    },
    textWrap: {
      flex: 1,
    },
    title: {
      fontSize: 12,
      fontWeight: '700',
      letterSpacing: 0.3,
      marginBottom: 2,
    },
    message: {
      fontSize: 12,
      color: theme.colors.textSecondary,
      lineHeight: 17,
    },
  });
