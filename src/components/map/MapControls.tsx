import React from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, shadows, spacing } from '../../theme';
import { IconButton } from '../buttons';

interface MapControlsProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onRecenter: () => void;
  onFitAll: () => void;
  onRefreshLocation?: () => void;
  isRefreshingLocation?: boolean;
}

export const MapControls: React.FC<MapControlsProps> = ({
  onZoomIn,
  onZoomOut,
  onRecenter,
  onFitAll,
  onRefreshLocation,
  isRefreshingLocation = false,
}) => {
  return (
    <View style={styles.container}>
      <View style={[styles.zoomGroup, shadows.floating]}>
        <IconButton
          icon="add"
          onPress={onZoomIn}
          accessibilityLabel="Zoom in"
          size={42}
          style={styles.topZoomBtn}
        />
        <View style={styles.divider} />
        <IconButton
          icon="remove"
          onPress={onZoomOut}
          accessibilityLabel="Zoom out"
          size={42}
          style={styles.bottomZoomBtn}
        />
      </View>

      <IconButton
        icon="locate"
        onPress={onRecenter}
        accessibilityLabel="Recenter map to your current location"
        size={44}
        color={colors.accentSecondary}
        backgroundColor={colors.backgroundGlass}
      />

      {onRefreshLocation ? (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={onRefreshLocation}
          disabled={isRefreshingLocation}
          accessibilityRole="button"
          accessibilityLabel="Refresh current GPS location"
          style={[styles.refreshBtn, shadows.card]}
        >
          {isRefreshingLocation ? (
            <ActivityIndicator size="small" color={colors.accentSecondary} />
          ) : (
            <Ionicons
              name="refresh-outline"
              size={20}
              color={colors.accentSecondary}
            />
          )}
        </TouchableOpacity>
      ) : null}

      <IconButton
        icon="scan-outline"
        onPress={onFitAll}
        accessibilityLabel="Fit all map markers"
        size={44}
        color={colors.textPrimary}
        backgroundColor={colors.backgroundGlass}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
    alignItems: 'center',
  },
  zoomGroup: {
    backgroundColor: colors.backgroundGlass,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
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
    backgroundColor: colors.divider,
    marginHorizontal: 8,
  },
  refreshBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.backgroundGlass,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
