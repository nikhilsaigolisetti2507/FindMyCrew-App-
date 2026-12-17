import React, { useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { AppTheme, radius, spacing } from '../../theme';
import { RoomChatMessage } from '../../types';
import {
  formatLatitude,
  formatLongitude,
  getSlippyMapTilePreview,
  hasValidGeographicCoordinates,
} from '../../utils';

export interface ChatLocationCardProps {
  message: RoomChatMessage;
  isOwn: boolean;
  cardWidth: number;
  shouldLoadPreview?: boolean;
  onPressCard: () => void;
  onViewLocation: () => void;
  onGetDirections: () => void;
  onLongPress: () => void;
}

export const ChatLocationCard: React.FC<ChatLocationCardProps> = ({
  message,
  isOwn,
  cardWidth,
  shouldLoadPreview = true,
  onPressCard,
  onViewLocation,
  onGetDirections,
  onLongPress,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const isDestination = message.messageType === 'DESTINATION';
  const hasCoords = hasValidGeographicCoordinates(message.latitude, message.longitude);

  const preview = useMemo(
    () =>
      hasCoords && message.latitude != null && message.longitude != null
        ? getSlippyMapTilePreview(message.latitude, message.longitude, 15)
        : null,
    [hasCoords, message.latitude, message.longitude]
  );

  const [tileStage, setTileStage] = useState<'primary' | 'fallback' | 'grid'>('primary');
  useEffect(() => {
    setTileStage('primary');
  }, [preview?.tileUrl]);

  const formattedCoords =
    hasCoords && message.latitude != null && message.longitude != null
      ? `${formatLatitude(message.latitude, 4)}, ${formatLongitude(message.longitude, 4)}`
      : null;

  const rawPlace = message.placeLabel?.trim() || '';
  const rawContent = message.content?.trim() || '';
  const titleText =
    rawPlace ||
    (rawContent && !rawContent.startsWith('Dropped pin at') ? rawContent : '') ||
    formattedCoords ||
    (isDestination ? 'Meetup Destination' : 'Shared Location');

  const addressText =
    rawContent &&
    rawContent !== rawPlace &&
    rawContent !== titleText &&
    !rawContent.startsWith('Dropped pin at')
      ? rawContent
      : null;

  const senderDisplay = isOwn ? 'You' : message.senderName?.trim() || 'Crew member';
  const tileUri =
    tileStage === 'primary'
      ? preview?.tileUrl
      : tileStage === 'fallback'
      ? preview?.fallbackTileUrl
      : undefined;

  return (
    <View
      style={[
        styles.cardWrap,
        isDestination && styles.destinationWrap,
        { width: cardWidth },
      ]}
      testID={`chat-location-card-${message.id}`}
    >
      <TouchableOpacity
        activeOpacity={0.88}
        onPress={onPressCard}
        onLongPress={onLongPress}
        delayLongPress={260}
        accessibilityRole="button"
        accessibilityLabel={
          isDestination
            ? `View destination ${titleText} on map`
            : `View pin ${titleText} on map`
        }
        testID={
          isDestination ? `chat-dest-open-${message.id}` : `chat-pin-open-${message.id}`
        }
      >
        <View style={styles.mapThumbBox} testID={`chat-location-thumb-${message.id}`}>
          <View style={styles.gridOverlay} pointerEvents="none">
            <View style={[styles.gridLineH, { top: '33%' }]} />
            <View style={[styles.gridLineH, { top: '67%' }]} />
            <View style={[styles.gridLineV, { left: '33%' }]} />
            <View style={[styles.gridLineV, { left: '67%' }]} />
          </View>

          {shouldLoadPreview && tileUri ? (
            <Image
              source={{ uri: tileUri }}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
              accessibilityLabel={`Map preview of ${titleText}`}
              onError={() => {
                setTileStage((prev) => (prev === 'primary' ? 'fallback' : 'grid'));
              }}
            />
          ) : null}

          <View
            pointerEvents="none"
            style={[
              styles.pinOverlay,
              preview
                ? {
                    left: `${preview.markerLeftPct}%`,
                    top: `${preview.markerTopPct}%`,
                  }
                : { left: '50%', top: '50%' },
            ]}
          >
            <View
              style={[
                styles.thumbMarkerCircle,
                isDestination ? styles.thumbMarkerDest : styles.thumbMarkerPin,
              ]}
            >
              <Ionicons
                name={isDestination ? 'flag' : 'location-sharp'}
                size={15}
                color={theme.colors.white}
              />
            </View>
            <View
              style={[
                styles.thumbMarkerTip,
                {
                  borderTopColor: isDestination
                    ? theme.colors.accentOrange
                    : theme.colors.success,
                },
              ]}
            />
          </View>

          <View style={styles.thumbTopBar} pointerEvents="none">
            <View
              style={[
                styles.kindPill,
                isDestination ? styles.kindPillDest : styles.kindPillPin,
              ]}
            >
              <Ionicons
                name={isDestination ? 'flag' : 'navigate'}
                size={10}
                color={theme.colors.white}
              />
              <Text style={styles.kindPillText}>
                {isDestination ? 'DESTINATION' : 'SHARED LOCATION'}
              </Text>
            </View>
            {message.locationAccuracy != null && Number.isFinite(message.locationAccuracy) ? (
              <View style={styles.accPill}>
                <Text style={styles.accPillText}>
                  ±{Math.round(message.locationAccuracy)}m
                </Text>
              </View>
            ) : null}
          </View>

          {formattedCoords ? (
            <View style={styles.coordsBadge} pointerEvents="none">
              <Text style={styles.coordsBadgeText} numberOfLines={1}>
                {formattedCoords}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.detailsBody}>
          <Text style={styles.placeTitle} numberOfLines={2}>
            {titleText}
          </Text>
          {addressText ? (
            <Text style={styles.addressText} numberOfLines={2}>
              {addressText}
            </Text>
          ) : formattedCoords && titleText !== formattedCoords ? (
            <Text style={styles.addressText} numberOfLines={1}>
              {formattedCoords}
            </Text>
          ) : null}
          <Text style={styles.senderMeta} numberOfLines={1}>
            Shared by {senderDisplay}
          </Text>
        </View>
      </TouchableOpacity>

      <View style={styles.actionsRow}>
        <TouchableOpacity
          activeOpacity={0.82}
          onPress={onViewLocation}
          onLongPress={onLongPress}
          delayLongPress={260}
          disabled={!hasCoords}
          style={[styles.viewBtn, !hasCoords && styles.btnDisabled]}
          accessibilityRole="button"
          accessibilityLabel={`View ${titleText} on map`}
          testID={`chat-loc-view-${message.id}`}
        >
          <Ionicons name="map-outline" size={14} color={theme.colors.textPrimary} />
          <Text style={styles.viewBtnText} numberOfLines={1}>
            View Location
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.82}
          onPress={onGetDirections}
          onLongPress={onLongPress}
          delayLongPress={260}
          disabled={!hasCoords}
          style={[
            styles.directionsBtn,
            isDestination && styles.directionsBtnDest,
            !hasCoords && styles.btnDisabled,
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Get directions to ${titleText}`}
          testID={`chat-loc-directions-${message.id}`}
        >
          <Ionicons name="navigate" size={14} color={theme.colors.white} />
          <Text style={styles.directionsBtnText} numberOfLines={1}>
            Get Directions
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    cardWrap: {
      maxWidth: '100%',
      borderRadius: radius.lg,
      overflow: 'hidden',
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    destinationWrap: {
      borderColor: theme.colors.accentOrange,
    },
    mapThumbBox: {
      width: '100%',
      height: 112,
      backgroundColor: theme.isDark ? '#252B28' : '#E3EBE4',
      overflow: 'hidden',
      position: 'relative',
    },
    gridOverlay: {
      ...StyleSheet.absoluteFill,
    },
    gridLineH: {
      position: 'absolute',
      left: 0,
      right: 0,
      height: 1,
      backgroundColor: theme.isDark
        ? 'rgba(255,255,255,0.08)'
        : 'rgba(43,45,47,0.09)',
    },
    gridLineV: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      width: 1,
      backgroundColor: theme.isDark
        ? 'rgba(255,255,255,0.08)'
        : 'rgba(43,45,47,0.09)',
    },
    pinOverlay: {
      position: 'absolute',
      marginLeft: -15,
      marginTop: -34,
      alignItems: 'center',
    },
    thumbMarkerCircle: {
      width: 30,
      height: 30,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: theme.colors.white,
    },
    thumbMarkerDest: {
      backgroundColor: theme.colors.accentOrange,
    },
    thumbMarkerPin: {
      backgroundColor: theme.colors.success,
    },
    thumbMarkerTip: {
      width: 0,
      height: 0,
      borderLeftWidth: 5,
      borderRightWidth: 5,
      borderTopWidth: 7,
      borderLeftColor: 'transparent',
      borderRightColor: 'transparent',
      marginTop: -1,
    },
    thumbTopBar: {
      position: 'absolute',
      top: 8,
      left: 8,
      right: 8,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 6,
    },
    kindPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.full,
    },
    kindPillDest: {
      backgroundColor: 'rgba(224, 90, 43, 0.94)',
    },
    kindPillPin: {
      backgroundColor: 'rgba(46, 125, 79, 0.94)',
    },
    kindPillText: {
      color: theme.colors.white,
      fontSize: 9.5,
      fontWeight: '800',
      letterSpacing: 0.5,
    },
    accPill: {
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: radius.full,
      backgroundColor: 'rgba(22, 23, 25, 0.72)',
    },
    accPillText: {
      color: theme.colors.white,
      fontSize: 10,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    coordsBadge: {
      position: 'absolute',
      left: 8,
      bottom: 8,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.sm,
      backgroundColor: 'rgba(22, 23, 25, 0.78)',
      maxWidth: '92%',
    },
    coordsBadgeText: {
      color: theme.colors.white,
      fontSize: 10.5,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    detailsBody: {
      paddingHorizontal: 11,
      paddingVertical: 9,
      gap: 3,
      backgroundColor: theme.colors.backgroundCard,
    },
    placeTitle: {
      fontSize: 14.5,
      lineHeight: 19,
      fontWeight: '700',
      color: theme.colors.textPrimary,
    },
    addressText: {
      fontSize: 12.5,
      lineHeight: 17,
      color: theme.colors.textSecondary,
    },
    senderMeta: {
      fontSize: 11.5,
      fontWeight: '600',
      color: theme.colors.accentPrimary,
      marginTop: 1,
    },
    actionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 10,
      paddingBottom: 10,
      paddingTop: 6,
      backgroundColor: theme.colors.backgroundCard,
      borderTopWidth: 1,
      borderTopColor: theme.colors.borderSubtle,
    },
    viewBtn: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingVertical: 8,
      paddingHorizontal: 8,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundElevated,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    viewBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.colors.textPrimary,
    },
    directionsBtn: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingVertical: 8,
      paddingHorizontal: 8,
      borderRadius: radius.md,
      backgroundColor: theme.colors.success,
    },
    directionsBtnDest: {
      backgroundColor: theme.colors.accentOrange,
    },
    directionsBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.colors.white,
    },
    btnDisabled: {
      opacity: 0.45,
    },
  });
