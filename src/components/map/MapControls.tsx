import React, { useMemo } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { IconButton } from '../buttons';

interface MapControlsProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onRecenter: () => void;
  onFitAll: () => void;
  onRefreshLocation?: () => void;
  isRefreshingLocation?: boolean;
  bearingDegrees?: number;
  pitchDegrees?: number;
  onResetNorth?: () => void;
}

export const MapControls: React.FC<MapControlsProps> = ({
  onZoomIn,
  onZoomOut,
  onRecenter,
  onFitAll,
  onRefreshLocation,
  isRefreshingLocation = false,
  bearingDegrees = 0,
  pitchDegrees = 0,
  onResetNorth,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const showCompass =
    Boolean(onResetNorth) &&
    (Math.abs(bearingDegrees) > 1.5 || Math.abs(pitchDegrees) > 2);

  return (
    <View style={styles.container}>
      {showCompass ? (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={onResetNorth}
          accessibilityRole="button"
          accessibilityLabel="Reset map orientation north-up"
          testID="map-compass-btn"
          style={[styles.compassBtn, theme.shadows.floating]}
        >
          <View
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              transform: [{ rotate: `${-bearingDegrees}deg` }],
            }}
          >
            <Text style={styles.compassNorth}>N</Text>
            <Ionicons
              name="navigate"
              size={14}
              color={theme.colors.accentOrange}
              style={{ transform: [{ rotate: '-45deg' }] }}
            />
          </View>
        </TouchableOpacity>
      ) : null}

      <View style={[styles.zoomGroup, theme.shadows.floating]}>
        <IconButton
          icon="add"
          onPress={onZoomIn}
          accessibilityLabel="Zoom in"
          size={42}
          color={theme.colors.textPrimary}
          style={styles.topZoomBtn}
        />
        <View style={styles.divider} />
        <IconButton
          icon="remove"
          onPress={onZoomOut}
          accessibilityLabel="Zoom out"
          size={42}
          color={theme.colors.textPrimary}
          style={styles.bottomZoomBtn}
        />
      </View>

      <IconButton
        icon="locate"
        onPress={onRecenter}
        accessibilityLabel="Recenter map to your current location"
        size={44}
        color={theme.colors.accentSecondary}
        backgroundColor={theme.colors.backgroundGlass}
      />

      {onRefreshLocation ? (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={onRefreshLocation}
          disabled={isRefreshingLocation}
          accessibilityRole="button"
          accessibilityLabel="Refresh current GPS location"
          style={[styles.refreshBtn, theme.shadows.card]}
        >
          {isRefreshingLocation ? (
            <ActivityIndicator size="small" color={theme.colors.accentSecondary} />
          ) : (
            <Ionicons
              name="refresh-outline"
              size={20}
              color={theme.colors.accentSecondary}
            />
          )}
        </TouchableOpacity>
      ) : null}

      <IconButton
        icon="scan-outline"
        onPress={onFitAll}
        accessibilityLabel="Fit all map markers"
        size={44}
        color={theme.colors.textPrimary}
        backgroundColor={theme.colors.backgroundGlass}
      />
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    container: {
      gap: spacing.xs + 2,
      alignItems: 'center',
    },
    zoomGroup: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      overflow: 'hidden',
    },
    topZoomBtn: {
      borderWidth: 0,
      borderRadius: 0,
      backgroundColor: 'transparent',
    },
    bottomZoomBtn: {
      borderWidth: 0,
      borderRadius: 0,
      backgroundColor: 'transparent',
    },
    divider: {
      height: 1,
      backgroundColor: theme.colors.divider,
      marginHorizontal: 8,
    },
    refreshBtn: {
      width: 44,
      height: 44,
      borderRadius: radius.lg,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    compassBtn: {
      width: 44,
      height: 44,
      borderRadius: radius.full,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    compassNorth: {
      fontSize: 8,
      fontWeight: '800',
      lineHeight: 9,
      color: theme.colors.accentOrange,
      marginBottom: -2,
    },
  });
