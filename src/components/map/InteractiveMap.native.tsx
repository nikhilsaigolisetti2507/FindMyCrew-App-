import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, {
  Circle,
  MAP_TYPES,
  Marker,
  PROVIDER_GOOGLE,
  Region,
} from 'react-native-maps';
import { DARK_MAP_STYLE, LIGHT_MAP_STYLE } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { DEFAULT_MAP_CENTER } from '../../constants';
import {
  AppMapType,
  InteractiveMapHandle,
  InteractiveMapProps,
  MapMarkerItem,
} from './InteractiveMap.types';
import { InteractiveMapCanvas } from './InteractiveMapCanvas';
import { ClusterMarkerPin, MemberMarkerPin } from './MemberMarkerPin';
import { CurrentLocationMarker } from './CurrentLocationMarker';
import { clusterMapMarkers, longitudeDeltaToZoom } from './markerClustering';

/**
 * Native Google Maps marker anchored directly to real geographical coordinates.
 * Briefly tracks bitmap updates when avatar, status, or selection changes,
 * then freezes view capture for lag-free panning and zooming on Android/iOS.
 */
const GeoAnchoredMemberMarker: React.FC<{
  item: MapMarkerItem;
  isSelected: boolean;
  isDark: boolean;
  onPress: () => void;
}> = ({ item, isSelected, isDark, onPress }) => {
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
        latitude: item.location.latitude,
        longitude: item.location.longitude,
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
};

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
      onSelectMember,
      isFallbackForced = false,
      onMapModeNote,
    },
    ref
  ) => {
    const { theme } = useTheme();
    const mapRef = useRef<MapView>(null);
    const fallbackRef = useRef<InteractiveMapHandle>(null);
    const autoFitStateRef = useRef<string | null>(null);
    const [useFallback] = useState(isFallbackForced);
    const [region, setRegion] = useState<Region>({
      latitude: currentUserLocation?.latitude ?? DEFAULT_MAP_CENTER.latitude,
      longitude: currentUserLocation?.longitude ?? DEFAULT_MAP_CENTER.longitude,
      latitudeDelta: currentUserLocation ? 0.012 : DEFAULT_MAP_CENTER.latitudeDelta,
      longitudeDelta: currentUserLocation ? 0.012 : DEFAULT_MAP_CENTER.longitudeDelta,
    });

    const showFallback = isFallbackForced || useFallback;

    const fitAllMembersInternal = useCallback(() => {
      if (showFallback) {
        fallbackRef.current?.fitAllMembers();
        return;
      }
      if (markers.length === 0) {
        if (currentUserLocation) {
          const target: Region = {
            latitude: currentUserLocation.latitude,
            longitude: currentUserLocation.longitude,
            latitudeDelta: 0.008,
            longitudeDelta: 0.008,
          };
          setRegion(target);
          mapRef.current?.animateToRegion(target, 320);
        }
        return;
      }
      if (markers.length === 1) {
        const single = markers[0].location;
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
      const coords = markers.map((m) => ({
        latitude: m.location.latitude,
        longitude: m.location.longitude,
      }));
      mapRef.current?.fitToCoordinates(coords, {
        edgePadding: { top: 120, right: 64, bottom: 260, left: 64 },
        animated: true,
      });
    }, [currentUserLocation, markers, showFallback]);

    const fitAllMembersRef = useRef(fitAllMembersInternal);
    fitAllMembersRef.current = fitAllMembersInternal;

    // Auto-fit once per room when markers load (never resetting user camera on GPS ticks)
    useEffect(() => {
      const hasMulti = markers.length > 1;
      const roomKey = roomId ?? 'default';
      if (selectedUserId && autoFitStateRef.current?.startsWith(`${roomKey}:`)) {
        return;
      }
      if (markers.length > 0) {
        const nextMode = `${roomKey}:${hasMulti ? 'multi' : 'single'}`;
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
      currentUserLocation,
      markers.length,
      roomId,
      selectedUserId,
      showFallback,
    ]);

    useImperativeHandle(ref, () => ({
      zoomIn: () => {
        if (showFallback) {
          fallbackRef.current?.zoomIn();
          return;
        }
        const nextRegion: Region = {
          ...region,
          latitudeDelta: Math.max(0.0007, region.latitudeDelta * 0.55),
          longitudeDelta: Math.max(0.0007, region.longitudeDelta * 0.55),
        };
        setRegion(nextRegion);
        mapRef.current?.animateToRegion(nextRegion, 260);
      },
      zoomOut: () => {
        if (showFallback) {
          fallbackRef.current?.zoomOut();
          return;
        }
        const nextRegion: Region = {
          ...region,
          latitudeDelta: Math.min(45, region.latitudeDelta * 1.8),
          longitudeDelta: Math.min(45, region.longitudeDelta * 1.8),
        };
        setRegion(nextRegion);
        mapRef.current?.animateToRegion(nextRegion, 260);
      },
      recenterToUser: (overrideLocation) => {
        if (showFallback) {
          fallbackRef.current?.recenterToUser(overrideLocation);
          return;
        }
        const targetLoc = overrideLocation ?? currentUserLocation;
        if (!targetLoc) return;
        const target: Region = {
          latitude: targetLoc.latitude,
          longitude: targetLoc.longitude,
          latitudeDelta: 0.007,
          longitudeDelta: 0.007,
        };
        setRegion(target);
        mapRef.current?.animateToRegion(target, 380);
      },
      fitAllMembers: fitAllMembersInternal,
      focusOnLocation: (latitude, longitude) => {
        if (showFallback) {
          fallbackRef.current?.focusOnLocation(latitude, longitude);
          return;
        }
        const target: Region = {
          latitude,
          longitude,
          latitudeDelta: 0.007,
          longitudeDelta: 0.007,
        };
        setRegion(target);
        mapRef.current?.animateToRegion(target, 320);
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

    const resolvedBottomPadding = Math.max(88, Math.round(bottomPadding));

    return (
      <View style={styles.container}>
        <MapView
          ref={mapRef}
          style={styles.map}
          provider={PROVIDER_GOOGLE}
          mapType={resolvedMapType}
          initialRegion={region}
          minZoomLevel={2}
          maxZoomLevel={20}
          mapPadding={{
            top: 108,
            right: 12,
            bottom: resolvedBottomPadding,
            left: 12,
          }}
          onRegionChangeComplete={(r) => setRegion(r)}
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
          onMapReady={() => onMapModeNote?.('GOOGLE_MAPS_NATIVE')}
          onMapLoaded={() => onMapModeNote?.('GOOGLE_MAPS_NATIVE')}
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
});
