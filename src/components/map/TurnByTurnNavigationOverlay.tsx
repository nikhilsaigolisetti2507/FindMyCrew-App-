import React, { useMemo } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { AppTheme, radius, spacing } from '../../theme';
import { MemberDestinationRoute, TravelMode } from '../../types';
import {
  ActiveNavigationState,
  formatArrivalClock,
  formatNavDistance,
  formatNavEta,
  NavigationIconKind,
} from '../../utils';

interface TurnByTurnNavigationOverlayProps {
  destinationName: string;
  destinationAddress?: string | null;
  travelMode: TravelMode;
  navState: ActiveNavigationState;
  routeOptions: MemberDestinationRoute[];
  isRecalculating: boolean;
  isFollowingCamera?: boolean;
  bearingDegrees?: number;
  onResetNorth?: () => void;
  onSelectRouteIndex: (index: number) => void;
  onRecenter: () => void;
  onExit: () => void;
}

function renderManeuverGlyph(kind: NavigationIconKind, color: string) {
  switch (kind) {
    case 'turn-left':
      return <MaterialCommunityIcons name="arrow-left-top" size={34} color={color} />;
    case 'turn-right':
      return <MaterialCommunityIcons name="arrow-right-top" size={34} color={color} />;
    case 'slight-left':
      return <MaterialCommunityIcons name="arrow-top-left" size={34} color={color} />;
    case 'slight-right':
      return <MaterialCommunityIcons name="arrow-top-right" size={34} color={color} />;
    case 'sharp-left':
      return <MaterialCommunityIcons name="arrow-u-left-bottom" size={34} color={color} />;
    case 'sharp-right':
      return <MaterialCommunityIcons name="arrow-u-right-bottom" size={34} color={color} />;
    case 'uturn':
      return <MaterialCommunityIcons name="arrow-u-left-top" size={34} color={color} />;
    case 'roundabout':
      return <MaterialCommunityIcons name="rotate-right" size={34} color={color} />;
    case 'arrive':
      return <Ionicons name="flag" size={30} color={color} />;
    default:
      return <Ionicons name="arrow-up" size={32} color={color} />;
  }
}

export const TurnByTurnNavigationOverlay: React.FC<TurnByTurnNavigationOverlayProps> = ({
  destinationName,
  destinationAddress,
  travelMode,
  navState,
  routeOptions,
  isRecalculating,
  isFollowingCamera = true,
  bearingDegrees = 0,
  onResetNorth,
  onSelectRouteIndex,
  onRecenter,
  onExit,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const showNavCompass = Boolean(onResetNorth && Math.abs(bearingDegrees) > 1.5);

  const modeLabel =
    travelMode === 'walking' ? 'Walking' : travelMode === 'bicycling' ? 'Cycling' : 'Driving';

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={styles.overlayRoot}
      pointerEvents="box-none"
      testID="turn-by-turn-nav-overlay"
    >
      {/* Top Maneuver Banner */}
      <View style={styles.topStack} pointerEvents="box-none">
        <View
          style={[
            styles.maneuverCard,
            navState.arrived && styles.maneuverCardArrived,
            theme.shadows.floating,
          ]}
          testID="nav-maneuver-card"
        >
          <View style={styles.maneuverIconCircle}>
            {renderManeuverGlyph(navState.iconKind, theme.colors.white)}
          </View>
          <View style={styles.maneuverCopy}>
            <Text style={styles.maneuverDistance}>
              {navState.arrived
                ? 'Arrived'
                : formatNavDistance(navState.distanceToManeuverMeters)}
            </Text>
            <Text style={styles.maneuverTitle} numberOfLines={2}>
              {navState.headlineInstruction}
            </Text>
            {navState.secondaryDetail ? (
              <Text style={styles.maneuverSub} numberOfLines={1}>
                {navState.secondaryDetail}
              </Text>
            ) : null}
          </View>
        </View>

        {isRecalculating ? (
          <View style={[styles.rerouteBanner, theme.shadows.card]} testID="nav-rerouting-pill">
            <ActivityIndicator size="small" color={theme.colors.accentOrange} />
            <Text style={styles.rerouteText}>Off route — recalculating road route...</Text>
          </View>
        ) : null}

        {routeOptions.length > 1 && !navState.arrived ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.altRoutesRow}
          >
            {routeOptions.map((opt, idx) => {
              const selected = Boolean(opt.isSelected);
              return (
                <TouchableOpacity
                  key={opt.routeId || `nav-alt-${idx}`}
                  onPress={() => onSelectRouteIndex(idx)}
                  testID={`nav-alt-route-${idx}`}
                  style={[
                    styles.altRoutePill,
                    selected && {
                      borderColor: opt.color,
                      backgroundColor: theme.colors.backgroundCard,
                    },
                  ]}
                >
                  <View style={[styles.altSwatch, { backgroundColor: opt.color }]} />
                  <Text style={styles.altText} numberOfLines={1}>
                    {idx === 0 ? 'Fastest' : `Alt ${idx}`} · {formatNavDistance(opt.distanceMeters)} ·{' '}
                    {formatNavEta(opt.durationSeconds)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        ) : null}
      </View>

      {/* Bottom Live ETA, Destination & Exit Strip */}
      <View style={styles.bottomStack} pointerEvents="box-none">
        <View style={styles.navActionsRow} pointerEvents="box-none">
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={onRecenter}
            style={[
              styles.recenterFollowBtn,
              !isFollowingCamera && styles.recenterFollowBtnHighlighted,
              theme.shadows.floating,
            ]}
            accessibilityRole="button"
            accessibilityLabel={
              isFollowingCamera
                ? 'Recenter navigation camera'
                : 'Resume follow navigation camera'
            }
            testID="nav-recenter-btn"
          >
            <Ionicons
              name="navigate"
              size={16}
              color={
                isFollowingCamera
                  ? theme.colors.accentSecondary
                  : theme.colors.accentOrange
              }
            />
            <Text style={styles.recenterFollowText}>
              {isFollowingCamera ? 'Re-center' : 'Resume Follow'}
            </Text>
          </TouchableOpacity>

          {showNavCompass ? (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={onResetNorth}
              style={[styles.compassPillBtn, theme.shadows.floating]}
              accessibilityRole="button"
              accessibilityLabel="Reset navigation map orientation north-up"
              testID="nav-compass-reset-btn"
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
                  size={13}
                  color={theme.colors.accentOrange}
                  style={{ transform: [{ rotate: '-45deg' }] }}
                />
              </View>
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={[styles.bottomBar, theme.shadows.floating]} testID="nav-bottom-panel">
          <View style={styles.metricsBlock}>
            <Text style={styles.etaHeadline}>
              {navState.arrived
                ? 'Arrived at Target'
                : formatNavEta(navState.remainingDurationSeconds)}
            </Text>
            <Text style={styles.metaLine} numberOfLines={1}>
              {navState.arrived
                ? destinationName
                : `${formatNavDistance(navState.remainingDistanceMeters)} · ETA ${formatArrivalClock(
                    navState.remainingDurationSeconds
                  )} · ${modeLabel}`}
            </Text>
            <Text style={styles.destSubline} numberOfLines={1}>
              {destinationAddress ? `${destinationName} — ${destinationAddress}` : destinationName}
            </Text>
          </View>

          <TouchableOpacity
            activeOpacity={0.88}
            onPress={onExit}
            style={styles.exitBtn}
            accessibilityRole="button"
            accessibilityLabel="Exit turn-by-turn navigation"
            testID="nav-exit-btn"
          >
            <Ionicons name="close" size={18} color={theme.colors.white} />
            <Text style={styles.exitBtnText}>Exit</Text>
          </TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    overlayRoot: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 120,
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    topStack: {
      gap: spacing.xs + 2,
    },
    maneuverCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: '#1E6B47',
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.18)',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
    },
    maneuverCardArrived: {
      backgroundColor: theme.colors.accentOrange,
    },
    maneuverIconCircle: {
      width: 54,
      height: 54,
      borderRadius: radius.lg,
      backgroundColor: 'rgba(255,255,255,0.16)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    maneuverCopy: {
      flex: 1,
      gap: 2,
    },
    maneuverDistance: {
      color: '#FFFFFF',
      fontSize: 22,
      fontWeight: '800',
      letterSpacing: 0.2,
    },
    maneuverTitle: {
      color: '#FFFFFF',
      fontSize: 15,
      fontWeight: '700',
      lineHeight: 20,
    },
    maneuverSub: {
      color: 'rgba(255,255,255,0.86)',
      fontSize: 12,
      fontWeight: '600',
    },
    rerouteBanner: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.accentOrange,
      borderRadius: radius.full,
      paddingHorizontal: 14,
      paddingVertical: 7,
    },
    rerouteText: {
      color: theme.colors.textPrimary,
      fontSize: 12,
      fontWeight: '700',
    },
    altRoutesRow: {
      gap: 8,
      paddingVertical: 2,
    },
    altRoutePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: theme.colors.backgroundGlass,
      borderWidth: 1,
      borderColor: theme.colors.borderStrong,
      borderRadius: radius.full,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    altSwatch: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    altText: {
      color: theme.colors.textPrimary,
      fontSize: 11.5,
      fontWeight: '700',
    },
    bottomStack: {
      gap: spacing.sm,
    },
    navActionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    recenterFollowBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderStrong,
      borderRadius: radius.full,
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    recenterFollowBtnHighlighted: {
      borderColor: theme.colors.accentOrange,
      backgroundColor: theme.colors.backgroundSecondary,
    },
    compassPillBtn: {
      width: 42,
      height: 42,
      borderRadius: 21,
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
    recenterFollowText: {
      color: theme.colors.textPrimary,
      fontSize: 12.5,
      fontWeight: '700',
    },
    bottomBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderStrong,
      borderRadius: radius.xl,
      paddingHorizontal: spacing.md + 2,
      paddingVertical: spacing.md,
    },
    metricsBlock: {
      flex: 1,
      gap: 2,
    },
    etaHeadline: {
      color: theme.colors.success,
      fontSize: 21,
      fontWeight: '800',
    },
    metaLine: {
      color: theme.colors.textPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
    destSubline: {
      color: theme.colors.textSecondary,
      fontSize: 11.5,
    },
    exitBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: theme.colors.danger,
      borderRadius: radius.full,
      paddingHorizontal: 16,
      paddingVertical: 11,
    },
    exitBtnText: {
      color: theme.colors.white,
      fontSize: 13.5,
      fontWeight: '800',
    },
  });
