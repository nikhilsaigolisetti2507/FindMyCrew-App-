import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius } from '../../theme';
import { useTheme } from '../../context/ThemeContext';

interface DestinationMarkerPinProps {
  label: string;
  onPress?: () => void;
}

export const DestinationMarkerPin: React.FC<DestinationMarkerPinProps> = React.memo(
  ({ label, onPress }) => {
    const { theme } = useTheme();
    const styles = useMemo(() => createStyles(theme), [theme]);

    return (
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={onPress}
        disabled={!onPress}
        style={styles.container}
        accessibilityRole="button"
        accessibilityLabel={`Room destination: ${label}`}
        testID="map-destination-marker"
      >
        <View style={[styles.halo, { borderColor: theme.colors.accentOrange }]}>
          <View
            style={[
              styles.badge,
              theme.shadows.floating,
              {
                backgroundColor: theme.colors.accentOrange,
                borderColor: theme.colors.white,
              },
            ]}
          >
            <Ionicons name="flag" size={20} color={theme.colors.white} />
          </View>
        </View>
        <View
          style={[styles.pointer, { borderTopColor: theme.colors.accentOrange }]}
        />
        <View style={[styles.labelPill, theme.shadows.card]}>
          <Text style={styles.labelText} numberOfLines={1}>
            {label}
          </Text>
        </View>
      </TouchableOpacity>
    );
  }
);

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    container: {
      alignItems: 'center',
    },
    halo: {
      padding: 5,
      borderRadius: radius.full,
      borderWidth: 1.5,
      backgroundColor: 'rgba(199, 138, 59, 0.24)',
    },
    badge: {
      width: 42,
      height: 42,
      borderRadius: radius.full,
      borderWidth: 2.5,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pointer: {
      width: 0,
      height: 0,
      borderLeftWidth: 6,
      borderRightWidth: 6,
      borderTopWidth: 7,
      borderLeftColor: 'transparent',
      borderRightColor: 'transparent',
      marginTop: -2,
    },
    labelPill: {
      marginTop: 3,
      paddingHorizontal: 9,
      paddingVertical: 3,
      borderRadius: radius.full,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.accentOrange,
      maxWidth: 160,
    },
    labelText: {
      color: theme.colors.textPrimary,
      fontSize: 11,
      fontWeight: '700',
    },
  });
