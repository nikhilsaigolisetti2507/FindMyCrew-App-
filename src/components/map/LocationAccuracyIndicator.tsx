import React, { useMemo } from 'react';
import { StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { formatAccuracyMeters } from '../../utils';
import {
  classifyGpsAccuracy,
  getAccuracyDescription,
} from '../../services/location';

interface LocationAccuracyIndicatorProps {
  accuracyMeters: number | null | undefined;
  isLoading?: boolean;
  isStale?: boolean;
  isPrecisePermission?: boolean;
  compact?: boolean;
  style?: ViewStyle;
}

/**
 * Displays actual reported horizontal GPS accuracy (`Location Accuracy: ±X meters`),
 * semantic status (`High accuracy`, `Moderate accuracy`, `Low accuracy`, `Accuracy unavailable`),
 * and clear outdoor sky-view guidance when precision is weak.
 */
export const LocationAccuracyIndicator: React.FC<
  LocationAccuracyIndicatorProps
> = ({
  accuracyMeters,
  isLoading = false,
  isStale = false,
  isPrecisePermission = true,
  compact = false,
  style,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const classification = classifyGpsAccuracy(accuracyMeters);
  const desc = getAccuracyDescription(classification);

  let bg: string = theme.colors.backgroundCard;
  let border: string = theme.colors.borderSubtle;
  let textColor: string = theme.colors.textSecondary;
  let iconName: keyof typeof Ionicons.glyphMap = 'locate-outline';
  let label = `Location Accuracy: ${formatAccuracyMeters(accuracyMeters)} • ${desc}`;
  let hint: string | null = null;

  if (!isLoading && !isStale && !isPrecisePermission) {
    bg = theme.colors.warningSoft;
    border = theme.colors.warningBorder;
    textColor = theme.colors.onWarningSoft;
    iconName = 'warning-outline';
    label = compact
      ? 'Approximate location only'
      : `Approximate location only (${formatAccuracyMeters(accuracyMeters)})`;
    hint =
      'Only approximate location permission is granted. Enable Precise Location in device settings.';
  } else if (isLoading) {
    bg = theme.colors.accentSoft;
    border = theme.colors.accentPrimary;
    textColor = theme.colors.onPrimarySoft;
    iconName = 'radio-outline';
    label = 'Acquiring high-accuracy GPS fix...';
  } else if (isStale) {
    bg = theme.colors.warningSoft;
    border = theme.colors.warningBorder;
    textColor = theme.colors.onWarningSoft;
    iconName = 'time-outline';
    label = `Stale cached location (${formatAccuracyMeters(accuracyMeters)})`;
    hint = 'Cached coordinates may be outdated. Tap Refresh Location outdoors.';
  } else if (classification === 'HIGH') {
    bg = theme.colors.successSoft;
    border = theme.colors.successBorder;
    textColor = theme.colors.onSuccessSoft;
    iconName = 'checkmark-circle-outline';
  } else if (classification === 'MODERATE') {
    bg = theme.colors.accentSoft;
    border = theme.colors.accentBorder;
    textColor = theme.colors.onPrimarySoft;
    iconName = 'locate-outline';
  } else if (classification === 'LOW') {
    bg = theme.colors.warningSoft;
    border = theme.colors.warningBorder;
    textColor = theme.colors.onWarningSoft;
    iconName = 'warning-outline';
    hint =
      'Weak GPS signal or indoors. Move to an area with a clearer view of the sky.';
  } else {
    label = 'Location Accuracy: Accuracy unavailable';
  }

  return (
    <View
      style={[
        styles.container,
        compact && styles.compact,
        { backgroundColor: bg, borderColor: border },
        style,
      ]}
    >
      <Ionicons name={iconName} size={compact ? 13 : 15} color={textColor} />
      <View style={styles.textWrap}>
        <Text
          style={[
            styles.label,
            compact && styles.compactLabel,
            { color: textColor },
          ]}
        >
          {label}
        </Text>
        {!compact && hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    container: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
      borderWidth: 1,
      borderRadius: radius.md,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.xs + 2,
    },
    compact: {
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    textWrap: {
      flexShrink: 1,
    },
    label: {
      fontSize: 12,
      fontWeight: '700',
    },
    compactLabel: {
      fontSize: 11,
    },
    hint: {
      fontSize: 11,
      color: theme.colors.textSecondary,
      marginTop: 1,
    },
  });
