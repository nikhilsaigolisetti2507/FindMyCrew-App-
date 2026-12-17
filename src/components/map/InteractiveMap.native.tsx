import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import MapView, {
  Circle,
  MAP_TYPES,
  Marker,
  Polyline,
  PROVIDER_GOOGLE,
  Region,
} from 'react-native-maps';
import {
  AndroidTileMapView,
  isAndroidNativeTileMapAvailable,
} from './AndroidTileMapView';
import { DARK_MAP_STYLE, LIGHT_MAP_STYLE } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { DEFAULT_MAP_CENTER } from '../../constants';
import {
  AppMapType,
  InteractiveMapHandle,
  InteractiveMapProps,
} from './InteractiveMap.types';
import { InteractiveMapCanvas } from './InteractiveMapCanvas';
import { ClusterMarkerPin, MemberMarkerPin } from './MemberMarkerPin';
import { CurrentLocationMarker } from './CurrentLocationMarker';
import { DestinationMarkerPin } from './DestinationMarkerPin';
import {
  clusterMapMarkers,
  longitudeDeltaToZoom,
  PositionedMapMarkerItem,
} from './markerClustering';

/**
 * Native Google Maps marker anchored directly to real geographical coordinates.
 * Briefly tracks bitmap updates when avatar, status, or selection changes,
 * then freezes view capture for lag-free panning and zooming on Android/iOS.
 */
/**
 * Captures DestinationMarkerPin bitmap briefly on label changes, then disables tracksViewChanges.
 */
const GeoAnchoredDestinationMarker: React.FC<{
  roomId: string;
  name: string;
  latitude: number;
  longitude: number;
  onPress: () => void;
}> = React.memo(({ roomId, name, latitude, longitude, onPress }) => {
  const [tracksViewChanges, setTracksViewChanges] = useState(true);
  useEffect(() => {
    setTracksViewChanges(true);
    const timer = setTimeout(() => setTracksViewChanges(false), 380);
    return () => clearTimeout(timer);
  }, [name]);

  return (
    <Marker
      key={`dest-${roomId}`}
      coordinate={{ latitude, longitude }}
      anchor={{ x: 0.5, y: 0.86 }}
      accessibilityLabel={`Room destination ${name}`}
      onPress={onPress}
      tracksViewChanges={tracksViewChanges}
    >
      <DestinationMarkerPin label={name} />
    </Marker>
  );
});

const GeoAnchoredMemberMarker: React.FC<{
  item: PositionedMapMarkerItem;
  isSelected: boolean;
  isDark: boolean;
  onPress: () => void;
}> = React.memo(({ item, isSelected, isDark, onPress }) => {
  const [tracksViewChanges, setTracksViewChanges] = useState(true);
  const appearanceSig = `${isDark}:${isSelected}:${item.member.locationStatus}:${item.member.isSharingLocation}:${item.member.markerColor}:${item.member.user.profileImageUrl ?? ''}:${item.member.user.fullName}`;

  useEffect(() => {
    setTracksViewChanges(true);
    const timer = setTimeout(() => {
      setTracksViewChanges(false);
    }, 380);
    return () => clearTimeout(timer);
  }, [appearanceSig]);

  return (
    <Marker
      coordinate={{
        latitude: item.renderLatitude,
        longitude: item.renderLongitude,
      }}
      anchor={{ x: 0.5, y: 0.86 }}
      accessibilityLabel={`Map marker for ${item.member.user.fullName}`}
      onPress={onPress}
      tracksViewChanges={tracksViewChanges}
    >
      {item.isCurrentUser ? (
        <CurrentLocationMarker
          initials={item.member.user.avatarInitials}
          profileImageUrl={item.member.user.profileImageUrl}
          label="You (GPS)"
          isSelected={isSelected}
        />
      ) : (
        <MemberMarkerPin
          initials={item.member.user.avatarInitials}
          displayName={item.member.user.fullName}
          color={item.member.markerColor}
          profileImageUrl={item.member.user.profileImageUrl}
          locationStatus={item.member.locationStatus}
          isSharing={item.member.isSharingLocation}
          isCurrentUser={false}
          isSelected={isSelected}
        />
      )}
    </Marker>
  );
});

/**
 * Native Android/iOS Map component backed by Google Maps SDK (`PROVIDER_GOOGLE`).
 * Defaults to Google Maps Satellite View (`MAP_TYPES.SATELLITE`) and supports
 * seamless switching to Normal View (`MAP_TYPES.STANDARD`) while keeping all crew markers visible.
 */
export const InteractiveMap = forwardRef<InteractiveMapHandle, InteractiveMapProps>(
  (
    {
      roomId,
      markers,
      currentUserLocation,
      selectedUserId,
      mapType = MAP_TYPES.SATELLITE,
      bottomPadding = 96,
      activeDestination,
      destinationRoutes = [],
      onPressDestination,
      onSelectMember,
      onSelectCluster,
      onSelectRouteIndex,
      onCompassChange,
      onUserGestureStart,
      isFallbackForced = false,
      onMapModeNote,
    },
    ref
  ) => {
    const { theme } = useTheme();
    const mapRef = useRef<MapView>(null);
    const fallbackRef = useRef<InteractiveMapHandle>(null);
    const androidTileMapRef = useRef<InteractiveMapHandle>(null);
    const autoFitStateRef = useRef<string | null>(null);
    const userHasInteractedRef = useRef(false);
    const lastZoomBucketRef = useRef<number>(13);
    const [useFallback] = useState(isFallbackForced);
    const [nativeMapReady, setNativeMapReady] = useState(false);
    const [region, setRegion] = useState<Region>({
      latitude: currentUserLocation?.latitude ?? DEFAULT_MAP_CENTER.latitude,
      longitude: currentUserLocation?.longitude ?? DEFAULT_MAP_CENTER.longitude,
      latitudeDelta: currentUserLocation ? 0.012 : DEFAULT_MAP_CENTER.latitudeDelta,
      longitudeDelta: currentUserLocation ? 0.012 : DEFAULT_MAP_CENTER.longitudeDelta,
    });

    const hasAndroidMapsApiKey =
      Platform.OS !== 'android' ||
      Boolean(
        (
          Constants.expoConfig?.extra as
            | { googleMaps?: { hasAndroidApiKey?: boolean } }
            | undefined
        )?.googleMaps?.hasAndroidApiKey
      );
    const showFallback = isFallbackForced || useFallback;
    const useAndroidTileMap =
      !showFallback &&
      Platform.OS === 'android' &&
      !hasAndroidMapsApiKey &&
      isAndroidNativeTileMapAvailable();

    const fitAllMembersInternal = useCallback(() => {
      if (showFallback) {
        fallbackRef.current?.fitAllMembers();
        return;
      }
      if (useAndroidTileMap) {
        androidTileMapRef.current?.fitAllMembers();
        return;
      }
      const coords: Array<{ latitude: number; longitude: number }> = markers.map(
        (m) => ({
          latitude: m.location.latitude,
          longitude: m.location.longitude,
        })
      );
      if (coords.length === 0 && currentUserLocation) {
        coords.push({
          latitude: currentUserLocation.latitude,
          longitude: currentUserLocation.longitude,
        });
      }
      if (activeDestination) {
        coords.push({
          latitude: activeDestination.latitude,
          longitude: activeDestination.longitude,
        });
      }
      destinationRoutes.forEach((route) => {
        const pts = route.coordinates;
        if (!pts || pts.length === 0) return;
        const step = Math.max(1, Math.floor(pts.length / 8));
        for (let i = 0; i < pts.length; i += step) {
          coords.push({
            latitude: pts[i].latitude,
            longitude: pts[i].longitude,
          });
        }
      });

      if (coords.length === 0) {
        return;
      }
      if (coords.length === 1) {
        const single = coords[0];
        const target: Region = {
          latitude: single.latitude,
          longitude: single.longitude,
          latitudeDelta: 0.008,
          longitudeDelta: 0.008,
        };
        setRegion(target);
        mapRef.current?.animateToRegion(target, 320);
        return;
      }
      mapRef.current?.fitToCoordinates(coords, {
        edgePadding: { top: 120, right: 64, bottom: 260, left: 64 },
        animated: true,
      });
    }, [activeDestination, currentUserLocation, destinationRoutes, markers, showFallback, useAndroidTileMap]);

    const fitAllMembersRef = useRef(fitAllMembersInternal);
    fitAllMembersRef.current = fitAllMembersInternal;

    const routedMemberIds = Array.from(
      new Set(destinationRoutes.map((route) => route.userId))
    )
      .sort()
      .join(',');
    const destFitSig = activeDestination
      ? `${activeDestination.latitude.toFixed(4)},${activeDestination.longitude.toFixed(4)}:${
          destinationRoutes.length > 0 ? `routed:${routedMemberIds}` : 'pin'
        }`
      : 'none';

    // Auto-fit once per room and when shared destination / calculated routes arrive.
    // Never override user pan/zoom when AndroidTileMapView handles autoFitSig natively,
    // or merely because markers count fluctuated / sheet panel selection changed.
    useEffect(() => {
      if (useAndroidTileMap) {
        return;
      }
      const roomKey = roomId ?? 'default';
      if (
        selectedUserId &&
        destFitSig === 'none' &&
        autoFitStateRef.current?.startsWith(`${roomKey}:`)
      ) {
        return;
      }
      if (markers.length > 0 || activeDestination) {
        const nextMode = `${roomKey}:${destFitSig}`;
        if (autoFitStateRef.current !== nextMode) {
          autoFitStateRef.current = nextMode;
          fitAllMembersRef.current();
        }
        return;
      }
      if (
        currentUserLocation &&
        !currentUserLocation.isSample &&
        autoFitStateRef.current !== `${roomKey}:self`
      ) {
        autoFitStateRef.current = `${roomKey}:self`;
        const target: Region = {
          latitude: currentUserLocation.latitude,
          longitude: currentUserLocation.longitude,
          latitudeDelta: 0.008,
          longitudeDelta: 0.008,
        };
        setRegion(target);
        if (showFallback) {
          fallbackRef.current?.focusOnLocation(
            currentUserLocation.latitude,
            currentUserLocation.longitude
          );
        } else {
          mapRef.current?.animateToRegion(target, 420);
        }
      }
    }, [
      activeDestination,
      currentUserLocation,
      destFitSig,
      markers.length,
      roomId,
      selectedUserId,
      showFallback,
      useAndroidTileMap,
    ]);

    useImperativeHandle(ref, () => ({
      zoomIn: () => {
        if (showFallback) {
          fallbackRef.current?.zoomIn();
          return;
        }
        if (useAndroidTileMap) {
          androidTileMapRef.current?.zoomIn();
          return;
        }
        const map = mapRef.current;
        if (!map) return;
        if (typeof map.getCamera === 'function' && typeof map.animateCamera === 'function') {
          map
            .getCamera()
            .then((cam) => {
              const currentZoom = typeof cam.zoom === 'number' ? cam.zoom : 15;
              map.animateCamera(
                { ...cam, zoom: Math.min(20, currentZoom + 1) },
                { duration: 240 }
              );
            })
            .catch(() => undefined);
          return;
        }
        const nextRegion: Region = {
          ...region,
          latitudeDelta: Math.max(0.0007, region.latitudeDelta * 0.55),
          longitudeDelta: Math.max(0.0007, region.longitudeDelta * 0.55),
        };
        setRegion(nextRegion);
        map.animateToRegion(nextRegion, 260);
      },
      zoomOut: () => {
        if (showFallback) {
          fallbackRef.current?.zoomOut();
          return;
        }
        if (useAndroidTileMap) {
          androidTileMapRef.current?.zoomOut();
          return;
        }
        const map = mapRef.current;
        if (!map) return;
        if (typeof map.getCamera === 'function' && typeof map.animateCamera === 'function') {
          map
            .getCamera()
            .then((cam) => {
              const currentZoom = typeof cam.zoom === 'number' ? cam.zoom : 15;
              map.animateCamera(
                { ...cam, zoom: Math.max(2, currentZoom - 1) },
                { duration: 240 }
              );
            })
            .catch(() => undefined);
          return;
        }
        const nextRegion: Region = {
          ...region,
          latitudeDelta: Math.min(45, region.latitudeDelta * 1.8),
          longitudeDelta: Math.min(45, region.longitudeDelta * 1.8),
        };
        setRegion(nextRegion);
        map.animateToRegion(nextRegion, 260);
      },
      recenterToUser: (overrideLocation) => {
        if (showFallback) {
          fallbackRef.current?.recenterToUser(overrideLocation);
          return;
        }
        if (useAndroidTileMap) {
          androidTileMapRef.current?.recenterToUser(overrideLocation);
          return;
        }
        const targetLoc = overrideLocation ?? currentUserLocation;
        if (!targetLoc) return;
        const map = mapRef.current;
        if (map && typeof map.getCamera === 'function' && typeof map.animateCamera === 'function') {
          map
            .getCamera()
            .then((cam) => {
              map.animateCamera(
                {
                  ...cam,
                  center: { latitude: targetLoc.latitude, longitude: targetLoc.longitude },
                  zoom: Math.max(typeof cam.zoom === 'number' ? cam.zoom : 16, 16),
                },
                { duration: 360 }
              );
            })
            .catch(() => undefined);
          return;
        }
        const target: Region = {
          latitude: targetLoc.latitude,
          longitude: targetLoc.longitude,
          latitudeDelta: 0.007,
          longitudeDelta: 0.007,
        };
        setRegion(target);
        map?.animateToRegion(target, 380);
      },
      fitAllMembers: fitAllMembersInternal,
      focusOnLocation: (latitude, longitude) => {
        if (showFallback) {
          fallbackRef.current?.focusOnLocation(latitude, longitude);
          return;
        }
        if (useAndroidTileMap) {
          androidTileMapRef.current?.focusOnLocation(latitude, longitude);
          return;
        }
        const map = mapRef.current;
        if (map && typeof map.getCamera === 'function' && typeof map.animateCamera === 'function') {
          map
            .getCamera()
            .then((cam) => {
              map.animateCamera(
                {
                  ...cam,
                  center: { latitude, longitude },
                  zoom: Math.max(typeof cam.zoom === 'number' ? cam.zoom : 16, 16),
                },
                { duration: 320 }
              );
            })
            .catch(() => undefined);
          return;
        }
        const target: Region = {
          latitude,
          longitude,
          latitudeDelta: 0.007,
          longitudeDelta: 0.007,
        };
        setRegion(target);
        map?.animateToRegion(target, 320);
      },
      resetNorth: () => {
        if (showFallback) {
          fallbackRef.current?.resetNorth();
          return;
        }
        if (useAndroidTileMap) {
          androidTileMapRef.current?.resetNorth();
          return;
        }
        const map = mapRef.current;
        if (map && typeof map.animateCamera === 'function') {
          map.animateCamera({ heading: 0, pitch: 0 }, { duration: 280 });
        }
        onCompassChange?.({ bearing: 0, pitch: 0 });
      },
      followLocation: (latitude, longitude, bearing, options) => {
        if (showFallback) {
          fallbackRef.current?.focusOnLocation(latitude, longitude);
          return;
        }
        if (useAndroidTileMap) {
          androidTileMapRef.current?.followLocation?.(latitude, longitude, bearing, options);
          return;
        }
        const map = mapRef.current;
        let targetCenter = { latitude, longitude };
        if (
          options?.isNavigation !== false &&
          typeof bearing === 'number' &&
          Number.isFinite(bearing)
        ) {
          // Shift target ahead by ~80m along travel heading so marker stays in lower-center view
          const rad = (bearing * Math.PI) / 180;
          const metersAhead = 80;
          const dLat = (metersAhead * Math.cos(rad)) / 111320;
          const dLng =
            (metersAhead * Math.sin(rad)) /
            (111320 * Math.max(0.2, Math.cos((latitude * Math.PI) / 180)));
          targetCenter = {
            latitude: latitude + dLat,
            longitude: longitude + dLng,
          };
        }
        if (map && typeof map.animateCamera === 'function') {
          map.animateCamera(
            {
              center: targetCenter,
              zoom: options?.zoom ?? 17.5,
              pitch: options?.pitch ?? 42,
              ...(typeof bearing === 'number' && Number.isFinite(bearing)
                ? { heading: bearing }
                : {}),
            },
            { duration: 320 }
          );
          return;
        }
        map?.animateToRegion(
          {
            ...targetCenter,
            latitudeDelta: 0.004,
            longitudeDelta: 0.004,
          },
          320
        );
      },
    }));

    const clusteredEntries = useMemo(
      () =>
        clusterMapMarkers(
          markers,
          longitudeDeltaToZoom(region.longitudeDelta),
          selectedUserId
        ),
      [markers, region.longitudeDelta, selectedUserId]
    );

    if (useAndroidTileMap) {
      return (
        <AndroidTileMapView
          ref={androidTileMapRef}
          roomId={roomId}
          markers={markers}
          currentUserLocation={currentUserLocation}
          selectedUserId={selectedUserId}
          mapType={mapType}
          bottomPadding={bottomPadding}
          activeDestination={activeDestination}
          destinationRoutes={destinationRoutes}
          onPressDestination={onPressDestination}
          onSelectMember={onSelectMember}
          onSelectCluster={onSelectCluster}
          onSelectRouteIndex={onSelectRouteIndex}
          onCompassChange={onCompassChange}
          onUserGestureStart={onUserGestureStart}
          onMapModeNote={onMapModeNote}
          autoFitSig={`${roomId ?? 'default'}:${destFitSig}`}
        />
      );
    }

    if (showFallback) {
      return (
        <InteractiveMapCanvas
          ref={fallbackRef}
          roomId={roomId}
          markers={markers}
          currentUserLocation={currentUserLocation}
          selectedUserId={selectedUserId}
          mapType={mapType}
          bottomPadding={bottomPadding}
          activeDestination={activeDestination}
          destinationRoutes={destinationRoutes}
          onPressDestination={onPressDestination}
          onSelectMember={onSelectMember}
          bannerNote="Preview Canvas (Google Maps SDK requires configured API key)"
        />
      );
    }

    const accuracyRadius =
      currentUserLocation &&
      typeof currentUserLocation.accuracyMeters === 'number' &&
      currentUserLocation.accuracyMeters > 0
        ? currentUserLocation.accuracyMeters
        : null;

    const resolvedMapType: AppMapType =
      mapType === MAP_TYPES.STANDARD ? MAP_TYPES.STANDARD : MAP_TYPES.SATELLITE;

    return (
      <View
        style={[
          styles.container,
          { backgroundColor: theme.colors.backgroundPrimary },
        ]}
      >
        <MapView
          ref={mapRef}
          style={[
            styles.map,
            { backgroundColor: theme.colors.backgroundPrimary },
          ]}
          provider={PROVIDER_GOOGLE}
          mapType={resolvedMapType}
          initialRegion={region}
          minZoomLevel={2}
          maxZoomLevel={20}
          scrollEnabled
          zoomEnabled
          rotateEnabled
          pitchEnabled
          moveOnMarkerPress={false}
          mapPadding={{
            top: 108,
            right: 12,
            bottom: 112,
            left: 12,
          }}
          onPanDrag={() => {
            userHasInteractedRef.current = true;
            onUserGestureStart?.();
          }}
          onTouchStart={() => {
            onUserGestureStart?.();
          }}
          onRegionChangeComplete={(r) => {
            const nextBucket = Math.round(longitudeDeltaToZoom(r.longitudeDelta));
            if (nextBucket !== lastZoomBucketRef.current) {
              lastZoomBucketRef.current = nextBucket;
              setRegion(r);
            }
            if (onCompassChange && typeof mapRef.current?.getCamera === 'function') {
              mapRef.current
                .getCamera()
                .then((cam) => {
                  onCompassChange({
                    bearing: typeof cam.heading === 'number' ? cam.heading : 0,
                    pitch: typeof cam.pitch === 'number' ? cam.pitch : 0,
                  });
                })
                .catch(() => undefined);
            }
          }}
          customMapStyle={
            resolvedMapType === MAP_TYPES.STANDARD
              ? theme.isDark
                ? DARK_MAP_STYLE
                : LIGHT_MAP_STYLE
              : undefined
          }
          userInterfaceStyle={theme.isDark ? 'dark' : 'light'}
          showsUserLocation={false}
          showsMyLocationButton={false}
          showsCompass={false}
          onMapReady={() => {
            setNativeMapReady(true);
            onMapModeNote?.('GOOGLE_MAPS_NATIVE');
            if (
              (!autoFitStateRef.current || Boolean(activeDestination)) &&
              (markers.length > 0 || activeDestination || destinationRoutes.length > 0)
            ) {
              fitAllMembersRef.current();
            }
          }}
          onMapLoaded={() => {
            setNativeMapReady(true);
            onMapModeNote?.('GOOGLE_MAPS_NATIVE');
          }}
        >
          {currentUserLocation && accuracyRadius ? (
            <Circle
              center={{
                latitude: currentUserLocation.latitude,
                longitude: currentUserLocation.longitude,
              }}
              radius={accuracyRadius}
              strokeWidth={1.75}
              strokeColor={
                resolvedMapType === MAP_TYPES.SATELLITE
                  ? 'rgba(255, 255, 255, 0.85)'
                  : 'rgba(120, 149, 121, 0.72)'
              }
              fillColor="rgba(120, 149, 121, 0.22)"
            />
          ) : null}

          {destinationRoutes
            .map((route, origIdx) => ({ route, origIdx }))
            .sort(
              (a, b) =>
                Number(Boolean(a.route.isSelected !== false)) -
                Number(Boolean(b.route.isSelected !== false))
            )
            .map(({ route, origIdx }) => (
              <Polyline
                key={`route-${route.userId}-${route.routeId ?? origIdx}`}
                coordinates={route.coordinates}
                strokeColor={route.color}
                strokeWidth={
                  route.isSelected !== false
                    ? 6
                    : route.isAlternative
                    ? 3.5
                    : 4.5
                }
                lineDashPattern={route.isAlternative && route.isSelected === false ? [8, 6] : undefined}
                tappable={Boolean(onSelectRouteIndex)}
                onPress={() => onSelectRouteIndex?.(origIdx)}
                zIndex={
                  route.isSelected !== false
                    ? 20
                    : route.isAlternative
                    ? 8
                    : 14
                }
                lineCap="round"
                lineJoin="round"
              />
            ))}

          {clusteredEntries.map((entry) => {
            if (entry.kind === 'marker' && entry.item.isSpiderfied && entry.item.spiderAnchorLatitude != null && entry.item.spiderAnchorLongitude != null) {
              return (
                <Polyline
                  key={`spider-${entry.item.member.userId}`}
                  coordinates={[
                    {
                      latitude: entry.item.spiderAnchorLatitude,
                      longitude: entry.item.spiderAnchorLongitude,
                    },
                    {
                      latitude: entry.item.renderLatitude,
                      longitude: entry.item.renderLongitude,
                    },
                  ]}
                  strokeColor={
                    resolvedMapType === MAP_TYPES.SATELLITE
                      ? 'rgba(255,255,255,0.75)'
                      : theme.colors.textSecondary
                  }
                  strokeWidth={1.5}
                  lineDashPattern={[4, 4]}
                />
              );
            }
            return null;
          })}

          {activeDestination ? (
            <>
              {(() => {
                const primaryRoute =
                  destinationRoutes.find((r) => r.isSelected !== false) ??
                  destinationRoutes[0];
                const startPt = primaryRoute?.coordinates?.[0];
                if (!startPt) return null;
                return (
                  <Marker
                    key={`dest-start-${activeDestination.roomId}`}
                    coordinate={{
                      latitude: startPt.latitude,
                      longitude: startPt.longitude,
                    }}
                    anchor={{ x: 0.5, y: 0.5 }}
                    accessibilityLabel="Route start point"
                    tracksViewChanges={false}
                  >
                    <View style={styles.routeStartWrap}>
                      <View style={styles.routeStartDot} />
                      <Text style={styles.routeStartBadge}>Start</Text>
                    </View>
                  </Marker>
                );
              })()}
              <GeoAnchoredDestinationMarker
                roomId={activeDestination.roomId}
                name={activeDestination.name}
                latitude={activeDestination.latitude}
                longitude={activeDestination.longitude}
                onPress={() => onPressDestination?.(activeDestination)}
              />
            </>
          ) : null}

          {clusteredEntries.map((entry) => {
            if (entry.kind === 'cluster') {
              return (
                <Marker
                  key={entry.id}
                  coordinate={{
                    latitude: entry.latitude,
                    longitude: entry.longitude,
                  }}
                  anchor={{ x: 0.5, y: 0.84 }}
                  onPress={() => {
                    if (onSelectCluster) {
                      onSelectCluster(entry.items.map((m) => m.member.userId));
                      return;
                    }
                    mapRef.current?.fitToCoordinates(
                      entry.items.map((m) => ({
                        latitude: m.location.latitude,
                        longitude: m.location.longitude,
                      })),
                      {
                        edgePadding: { top: 120, right: 64, bottom: 240, left: 64 },
                        animated: true,
                      }
                    );
                  }}
                  tracksViewChanges={false}
                >
                  <ClusterMarkerPin
                    count={entry.items.length}
                    color={entry.primaryColor}
                  />
                </Marker>
              );
            }

            const item = entry.item;
            return (
              <GeoAnchoredMemberMarker
                key={item.member.userId}
                item={item}
                isSelected={selectedUserId === item.member.userId}
                isDark={theme.isDark}
                onPress={() => onSelectMember(item.member.userId)}
              />
            );
          })}
        </MapView>
        {!nativeMapReady ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              alignSelf: 'center',
              top: 120,
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 999,
              backgroundColor: theme.colors.backgroundCard,
              borderWidth: 1,
              borderColor: theme.colors.borderSubtle,
            }}
            testID="native-google-map-loading"
          >
            <Text style={{ color: theme.colors.textPrimary, fontSize: 12, fontWeight: '600' }}>
              Initializing Google Map...
            </Text>
          </View>
        ) : null}
      </View>
    );
  }
);

InteractiveMap.displayName = 'InteractiveMap';

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  map: {
    flex: 1,
  },
  routeStartWrap: {
    alignItems: 'center',
    gap: 2,
  },
  routeStartDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#2979FF',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
  routeStartBadge: {
    fontSize: 9,
    fontWeight: '800',
    color: '#2979FF',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 8,
    overflow: 'hidden',
  },
});
