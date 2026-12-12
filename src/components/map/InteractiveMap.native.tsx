import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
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
import { LIGHT_MAP_STYLE } from '../../theme';
import { DEFAULT_MAP_CENTER } from '../../constants';
import {
  AppMapType,
  InteractiveMapHandle,
  InteractiveMapProps,
} from './InteractiveMap.types';
import { InteractiveMapCanvas } from './InteractiveMapCanvas';
import { MemberMarkerPin } from './MemberMarkerPin';
import { CurrentLocationMarker } from './CurrentLocationMarker';

/**
 * Native Android/iOS Map component backed by Google Maps SDK (`PROVIDER_GOOGLE`).
 * Defaults to Google Maps Satellite View (`MAP_TYPES.SATELLITE`) and supports
 * seamless switching to Normal View (`MAP_TYPES.STANDARD`) while keeping GPS markers steady.
 */
export const InteractiveMap = forwardRef<InteractiveMapHandle, InteractiveMapProps>(
  (
    {
      markers,
      currentUserLocation,
      selectedUserId,
      mapType = MAP_TYPES.SATELLITE,
      onSelectMember,
      isFallbackForced = false,
      onMapModeNote,
    },
    ref
  ) => {
    const mapRef = useRef<MapView>(null);
    const fallbackRef = useRef<InteractiveMapHandle>(null);
    const hasAutoCenteredRef = useRef(false);
    const [useFallback] = useState(isFallbackForced);
    const [region, setRegion] = useState<Region>({
      latitude: currentUserLocation?.latitude ?? DEFAULT_MAP_CENTER.latitude,
      longitude: currentUserLocation?.longitude ?? DEFAULT_MAP_CENTER.longitude,
      latitudeDelta: currentUserLocation ? 0.012 : DEFAULT_MAP_CENTER.latitudeDelta,
      longitudeDelta: currentUserLocation ? 0.012 : DEFAULT_MAP_CENTER.longitudeDelta,
    });

    const showFallback = isFallbackForced || useFallback;

    // Auto-center smoothly only once on the first valid non-sample GPS lock.
    useEffect(() => {
      if (
        currentUserLocation &&
        !currentUserLocation.isSample &&
        !hasAutoCenteredRef.current
      ) {
        hasAutoCenteredRef.current = true;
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
    }, [currentUserLocation, showFallback]);

    useImperativeHandle(ref, () => ({
      zoomIn: () => {
        if (showFallback) {
          fallbackRef.current?.zoomIn();
          return;
        }
        const nextRegion: Region = {
          ...region,
          latitudeDelta: Math.max(0.0015, region.latitudeDelta * 0.55),
          longitudeDelta: Math.max(0.0015, region.longitudeDelta * 0.55),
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
          latitudeDelta: Math.min(0.6, region.latitudeDelta * 1.6),
          longitudeDelta: Math.min(0.6, region.longitudeDelta * 1.6),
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
      fitAllMembers: () => {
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
          edgePadding: { top: 96, right: 68, bottom: 260, left: 68 },
          animated: true,
        });
      },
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

    if (showFallback) {
      return (
        <InteractiveMapCanvas
          ref={fallbackRef}
          markers={markers}
          currentUserLocation={currentUserLocation}
          selectedUserId={selectedUserId}
          mapType={mapType}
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
      <View style={styles.container}>
        <MapView
          ref={mapRef}
          style={styles.map}
          provider={PROVIDER_GOOGLE}
          mapType={resolvedMapType}
          initialRegion={region}
          onRegionChangeComplete={(r) => setRegion(r)}
          customMapStyle={
            resolvedMapType === MAP_TYPES.STANDARD ? LIGHT_MAP_STYLE : undefined
          }
          userInterfaceStyle="light"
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
                  : 'rgba(120, 149, 121, 0.65)'
              }
              fillColor="rgba(120, 149, 121, 0.22)"
            />
          ) : null}

          {markers.map((item) => (
            <Marker
              key={item.member.id}
              coordinate={{
                latitude: item.location.latitude,
                longitude: item.location.longitude,
              }}
              onPress={() => onSelectMember(item.member.userId)}
              tracksViewChanges={item.isCurrentUser || selectedUserId === item.member.userId}
            >
              {item.isCurrentUser ? (
                <CurrentLocationMarker
                  initials={item.member.user.avatarInitials}
                  label="You (GPS)"
                  isSelected={selectedUserId === item.member.userId}
                />
              ) : (
                <MemberMarkerPin
                  initials={item.member.user.avatarInitials}
                  displayName={item.member.user.fullName}
                  color={item.member.markerColor}
                  isSharing={item.member.isSharingLocation}
                  isCurrentUser={false}
                  isSelected={selectedUserId === item.member.userId}
                />
              )}
            </Marker>
          ))}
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
