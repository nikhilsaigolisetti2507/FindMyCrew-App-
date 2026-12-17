import React, {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  NativeSyntheticEvent,
  requireNativeComponent,
  StyleSheet,
  Text,
  UIManager,
  View,
  ViewProps,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DEFAULT_MAP_CENTER } from '../../constants';
import { useTheme } from '../../context/ThemeContext';
import { resolveMediaUrl } from '../../services/api/httpClient';
import { AppTheme } from '../../theme';
import { InteractiveMapHandle, InteractiveMapProps } from './InteractiveMap.types';

interface NativeTileMapEventPayload {
  type?:
    | 'mapReady'
    | 'selectMember'
    | 'selectCluster'
    | 'selectRoute'
    | 'pressDestination'
    | 'compassChange'
    | 'userGestureStart'
    | 'tileWarning'
    | 'tileLoading';
  userId?: string;
  memberIds?: string[];
  routeIndex?: number;
  bearing?: number;
  pitch?: number;
  warning?: boolean;
  loading?: boolean;
}

interface NativeTileMapNativeProps extends ViewProps {
  mapStateJson: string;
  cameraCommandJson?: string;
  onMapEvent?: (event: NativeSyntheticEvent<NativeTileMapEventPayload>) => void;
}

export function isAndroidNativeTileMapAvailable(): boolean {
  try {
    return Boolean(UIManager.getViewManagerConfig?.('FindMyCrewTileMapView'));
  } catch {
    return false;
  }
}

let cachedNativeTileMapComponent: React.ComponentType<NativeTileMapNativeProps> | null = null;

function getNativeTileMapComponent(): React.ComponentType<NativeTileMapNativeProps> | null {
  if (cachedNativeTileMapComponent) {
    return cachedNativeTileMapComponent;
  }
  if (!isAndroidNativeTileMapAvailable()) {
    return null;
  }
  cachedNativeTileMapComponent = requireNativeComponent<NativeTileMapNativeProps>(
    'FindMyCrewTileMapView'
  );
  return cachedNativeTileMapComponent;
}

/**
 * Interactive real-tile Android map backed by bundled Leaflet + native WebView.
 * Used cleanly whenever GOOGLE_MAPS_ANDROID_API_KEY is absent in Android release builds
 * so satellite and road map tiles always render with full zoom, pan, markers, and routes.
 */
const EMPTY_DESTINATION_ROUTES: NonNullable<InteractiveMapProps['destinationRoutes']> = [];

export const AndroidTileMapView = forwardRef<
  InteractiveMapHandle,
  InteractiveMapProps & { autoFitSig: string }
>(
  (
    {
      markers,
      currentUserLocation,
      selectedUserId,
      mapType = 'satellite',
      bottomPadding = 96,
      activeDestination,
      destinationRoutes = EMPTY_DESTINATION_ROUTES,
      onPressDestination,
      onSelectMember,
      onSelectCluster,
      onSelectRouteIndex,
      onCompassChange,
      onUserGestureStart,
      onMapModeNote,
      autoFitSig,
    },
    ref
  ) => {
    const { theme } = useTheme();
    const styles = useMemo(() => createStyles(theme), [theme]);
    const NativeTileView = getNativeTileMapComponent();
    const cmdSeqRef = useRef(0);
    const bottomPaddingRef = useRef(bottomPadding);
    bottomPaddingRef.current = bottomPadding;
    const [cameraCommandJson, setCameraCommandJson] = useState<string | undefined>();
    const [isMapReady, setIsMapReady] = useState(false);
    const [isTilesLoading, setIsTilesLoading] = useState(false);
    const [hasTileWarning, setHasTileWarning] = useState(false);

    const issueCommand = useCallback(
      (
        action: 'zoomIn' | 'zoomOut' | 'fitAll' | 'focusLocation' | 'resetNorth' | 'followLocation',
        extra?: {
          lat?: number;
          lng?: number;
          bearing?: number;
          bottomPadding?: number;
          isNavigation?: boolean;
          pitch?: number;
          zoom?: number;
        }
      ) => {
        cmdSeqRef.current += 1;
        setCameraCommandJson(
          JSON.stringify({
            nonce: cmdSeqRef.current,
            action,
            ...(extra
              ? {
                  ...(typeof extra.lat === 'number' ? { lat: extra.lat } : {}),
                  ...(typeof extra.lng === 'number' ? { lng: extra.lng } : {}),
                  ...(typeof extra.bearing === 'number' ? { bearing: extra.bearing } : {}),
                  ...(typeof extra.bottomPadding === 'number'
                    ? { bottomPadding: extra.bottomPadding }
                    : {}),
                  ...(typeof extra.isNavigation === 'boolean'
                    ? { isNavigation: extra.isNavigation }
                    : {}),
                  ...(typeof extra.pitch === 'number' ? { pitch: extra.pitch } : {}),
                  ...(typeof extra.zoom === 'number' ? { zoom: extra.zoom } : {}),
                }
              : {}),
          })
        );
      },
      []
    );

    useImperativeHandle(ref, () => ({
      zoomIn: () => issueCommand('zoomIn'),
      zoomOut: () => issueCommand('zoomOut'),
      recenterToUser: (overrideLocation) => {
        const target = overrideLocation ?? currentUserLocation;
        if (!target) return;
        issueCommand('focusLocation', { lat: target.latitude, lng: target.longitude });
      },
      fitAllMembers: () =>
        issueCommand('fitAll', {
          bottomPadding: Math.max(96, Math.round(bottomPaddingRef.current)),
        }),
      focusOnLocation: (latitude, longitude) =>
        issueCommand('focusLocation', { lat: latitude, lng: longitude }),
      resetNorth: () => issueCommand('resetNorth'),
      followLocation: (latitude, longitude, bearing, options) =>
        issueCommand('followLocation', {
          lat: latitude,
          lng: longitude,
          bearing,
          isNavigation: options?.isNavigation ?? true,
          pitch: options?.pitch,
          zoom: options?.zoom,
        }),
    }));

    const mapStateJson = useMemo(
      () =>
        JSON.stringify({
          mapType: mapType === 'standard' ? 'standard' : 'satellite',
          isDark: theme.isDark,
          bottomPadding: Math.max(96, Math.round(bottomPaddingRef.current)),
          selectedUserId: selectedUserId ?? null,
          autoFitSig,
          initialCenter: currentUserLocation
            ? { lat: currentUserLocation.latitude, lng: currentUserLocation.longitude }
            : { lat: DEFAULT_MAP_CENTER.latitude, lng: DEFAULT_MAP_CENTER.longitude },
          currentUser: currentUserLocation
            ? {
                lat: currentUserLocation.latitude,
                lng: currentUserLocation.longitude,
                accuracy:
                  typeof currentUserLocation.accuracyMeters === 'number'
                    ? currentUserLocation.accuracyMeters
                    : 0,
              }
            : null,
          markers: markers.map((m) => ({
            userId: m.member.userId,
            name: m.member.user.fullName,
            initials: m.member.user.avatarInitials,
            profileImageUrl: resolveMediaUrl(m.member.user.profileImageUrl) ?? null,
            color: m.member.markerColor,
            status: m.member.locationStatus,
            isSharing: m.member.isSharingLocation,
            isCurrentUser: m.isCurrentUser,
            lat: m.location.latitude,
            lng: m.location.longitude,
          })),
          destination: activeDestination
            ? {
                name: activeDestination.name,
                lat: activeDestination.latitude,
                lng: activeDestination.longitude,
              }
            : null,
          routes: destinationRoutes.map((route) => ({
            userId: route.userId,
            color: route.color,
            isSelected: route.isSelected !== false,
            isAlternative: Boolean(route.isAlternative),
            coordinates: route.coordinates.map((pt) => [pt.latitude, pt.longitude]),
          })),
        }),
      [
        activeDestination,
        autoFitSig,
        currentUserLocation,
        destinationRoutes,
        mapType,
        markers,
        selectedUserId,
        theme.isDark,
      ]
    );

    const handleMapEvent = useCallback(
      (event: NativeSyntheticEvent<NativeTileMapEventPayload>) => {
        const data = event.nativeEvent;
        if (!data?.type) return;
        if (data.type === 'mapReady') {
          setIsMapReady(true);
          onMapModeNote?.('NATIVE_MAP');
        } else if (data.type === 'selectMember' && data.userId) {
          onSelectMember(data.userId);
        } else if (
          data.type === 'selectCluster' &&
          Array.isArray(data.memberIds) &&
          data.memberIds.length > 0
        ) {
          onSelectCluster?.(data.memberIds);
        } else if (
          data.type === 'selectRoute' &&
          typeof data.routeIndex === 'number'
        ) {
          onSelectRouteIndex?.(data.routeIndex);
        } else if (data.type === 'pressDestination' && activeDestination) {
          onPressDestination?.(activeDestination);
        } else if (data.type === 'compassChange') {
          onCompassChange?.({
            bearing: typeof data.bearing === 'number' ? data.bearing : 0,
            pitch: typeof data.pitch === 'number' ? data.pitch : 0,
          });
        } else if (data.type === 'userGestureStart') {
          onUserGestureStart?.();
        } else if (data.type === 'tileLoading') {
          setIsTilesLoading(Boolean(data.loading));
        } else if (data.type === 'tileWarning') {
          setHasTileWarning(Boolean(data.warning));
        }
      },
      [
        activeDestination,
        onCompassChange,
        onMapModeNote,
        onPressDestination,
        onSelectCluster,
        onSelectMember,
        onSelectRouteIndex,
        onUserGestureStart,
      ]
    );

    if (!NativeTileView) {
      return null;
    }

    return (
      <View style={styles.container} testID="android-tile-map-container">
        <NativeTileView
          style={styles.map}
          mapStateJson={mapStateJson}
          cameraCommandJson={cameraCommandJson}
          onMapEvent={handleMapEvent}
        />

        {!isMapReady || isTilesLoading ? (
          <View style={styles.loadingPill} pointerEvents="none" testID="android-map-loading-pill">
            <ActivityIndicator size="small" color={theme.colors.accentOrange} />
            <Text style={styles.statusText}>Loading map imagery...</Text>
          </View>
        ) : null}

        {hasTileWarning ? (
          <View style={styles.warningPill} pointerEvents="none" testID="android-map-tile-warning">
            <Ionicons name="cloud-offline-outline" size={14} color={theme.colors.warning} />
            <Text style={styles.statusText} numberOfLines={2}>
              Map tiles temporarily unavailable — check internet connection
            </Text>
          </View>
        ) : null}
      </View>
    );
  }
);

AndroidTileMapView.displayName = 'AndroidTileMapView';

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.colors.backgroundPrimary,
    },
    map: {
      flex: 1,
    },
    loadingPill: {
      position: 'absolute',
      alignSelf: 'center',
      top: 120,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    warningPill: {
      position: 'absolute',
      alignSelf: 'center',
      top: 120,
      maxWidth: '86%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 12,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.warningBorder,
    },
    statusText: {
      color: theme.colors.textPrimary,
      fontSize: 12,
      fontWeight: '600',
    },
  });
