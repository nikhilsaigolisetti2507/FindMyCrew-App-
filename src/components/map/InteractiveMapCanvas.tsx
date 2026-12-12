import React, { forwardRef, useImperativeHandle, useMemo, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import { DEFAULT_MAP_CENTER } from '../../constants';
import { InteractiveMapHandle, InteractiveMapProps } from './InteractiveMap.types';
import { MemberMarkerPin } from './MemberMarkerPin';

/**
 * Stylized interactive dark-navy map canvas.
 * Serves as the Web map surface and as a graceful fallback on native devices
 * when Google Maps SDK API keys are not yet configured.
 */
export const InteractiveMapCanvas = forwardRef<
  InteractiveMapHandle,
  InteractiveMapProps & { bannerNote?: string }
>(({ markers, currentUserLocation, selectedUserId, onSelectMember, bannerNote }, ref) => {
  const [size, setSize] = useState({ width: 380, height: 480 });
  const [center, setCenter] = useState({
    latitude: currentUserLocation?.latitude ?? DEFAULT_MAP_CENTER.latitude,
    longitude: currentUserLocation?.longitude ?? DEFAULT_MAP_CENTER.longitude,
  });
  const [zoomLevel, setZoomLevel] = useState(1);

  const handleLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setSize({ width, height });
    }
  };

  useImperativeHandle(ref, () => ({
    zoomIn: () => setZoomLevel((z) => Math.min(2.6, Number((z * 1.28).toFixed(2)))),
    zoomOut: () => setZoomLevel((z) => Math.max(0.55, Number((z / 1.28).toFixed(2)))),
    recenterToUser: (overrideLocation) => {
      const target = overrideLocation ?? currentUserLocation;
      if (target) {
        setCenter({
          latitude: target.latitude,
          longitude: target.longitude,
        });
        setZoomLevel(1.25);
      }
    },
    fitAllMembers: () => {
      if (markers.length === 0) return;
      const lats = markers.map((m) => m.location.latitude);
      const lngs = markers.map((m) => m.location.longitude);
      const minLat = Math.min(...lats);
      const maxLat = Math.max(...lats);
      const minLng = Math.min(...lngs);
      const maxLng = Math.max(...lngs);

      setCenter({
        latitude: (minLat + maxLat) / 2,
        longitude: (minLng + maxLng) / 2,
      });

      const latSpan = Math.max(0.012, maxLat - minLat);
      const lngSpan = Math.max(0.012, maxLng - minLng);
      const fittedZoom = Math.min(1.6, Math.max(0.75, 0.032 / Math.max(latSpan, lngSpan)));
      setZoomLevel(Number(fittedZoom.toFixed(2)));
    },
    focusOnLocation: (latitude, longitude) => {
      setCenter({ latitude, longitude });
      setZoomLevel((z) => Math.max(z, 1.35));
    },
  }));

  const projectedMarkers = useMemo(() => {
    const latSpan = 0.042 / zoomLevel;
    const lngSpan = 0.046 / zoomLevel;

    return markers.map((item) => {
      const normX = (item.location.longitude - (center.longitude - lngSpan / 2)) / lngSpan;
      const normY = ((center.latitude + latSpan / 2) - item.location.latitude) / latSpan;

      const x = Math.min(size.width - 42, Math.max(42, normX * size.width));
      const y = Math.min(size.height - 210, Math.max(124, normY * size.height));

      return { ...item, x, y };
    });
  }, [center.latitude, center.longitude, markers, size.height, size.width, zoomLevel]);

  return (
    <View style={styles.canvas} onLayout={handleLayout}>
      {/* Stylized bay water, soft parks & crisp white road network */}
      <View style={styles.waterBay} />
      <View style={styles.parkLeft} />
      <View style={styles.parkRight} />
      <View style={[styles.roadHorizontal, { top: '28%' }]} />
      <View style={[styles.roadHorizontal, { top: '54%' }]} />
      <View style={[styles.roadHorizontal, { top: '76%' }]} />
      <View style={[styles.roadVertical, { left: '24%' }]} />
      <View style={[styles.roadVertical, { left: '52%' }]} />
      <View style={[styles.roadVertical, { left: '78%' }]} />
      <View style={styles.highwayDiagonal} />

      {/* Subtle radar rings around center */}
      <View style={styles.radarOuter} pointerEvents="none" />
      <View style={styles.radarInner} pointerEvents="none" />

      {/* Subtle neighborhood watermarks */}
      <Text style={[styles.areaLabel, { top: '22%', left: '14%' }]}>NORTH BEACH</Text>
      <Text style={[styles.areaLabel, { top: '36%', right: '10%' }]}>EMBARCADERO</Text>
      <Text style={[styles.areaLabel, { top: '48%', left: '34%' }]}>UNION SQUARE</Text>
      <Text style={[styles.areaLabel, { top: '65%', left: '16%' }]}>CIVIC CENTER</Text>

      {/* Plotted member markers */}
      {projectedMarkers.map((item) => {
        const isSelected = selectedUserId === item.member.userId;
        return (
          <View
            key={item.member.id}
            style={[
              styles.markerPosition,
              {
                left: item.x - 32,
                top: item.y - 40,
                zIndex: isSelected ? 40 : item.isCurrentUser ? 30 : 20,
              },
            ]}
          >
            <MemberMarkerPin
              initials={item.member.user.avatarInitials}
              displayName={item.member.user.fullName}
              color={item.member.markerColor}
              isSharing={item.member.isSharingLocation}
              isCurrentUser={item.isCurrentUser}
              isSelected={isSelected}
              onPress={() => onSelectMember(item.member.userId)}
            />
          </View>
        );
      })}
    </View>
  );
});

InteractiveMapCanvas.displayName = 'InteractiveMapCanvas';

const styles = StyleSheet.create({
  canvas: {
    flex: 1,
    backgroundColor: '#F3F1EA',
    overflow: 'hidden',
    position: 'relative',
  },
  waterBay: {
    position: 'absolute',
    top: -40,
    right: -60,
    width: '48%',
    height: '62%',
    backgroundColor: '#DCE7E4',
    borderBottomLeftRadius: 160,
    borderWidth: 1,
    borderColor: 'rgba(95, 119, 114, 0.14)',
  },
  parkLeft: {
    position: 'absolute',
    top: '26%',
    left: '6%',
    width: 110,
    height: 92,
    borderRadius: 16,
    backgroundColor: '#DCE8D9',
  },
  parkRight: {
    position: 'absolute',
    bottom: '28%',
    right: '12%',
    width: 120,
    height: 86,
    borderRadius: 16,
    backgroundColor: '#DCE8D9',
  },
  roadHorizontal: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 5,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#E4E2D8',
  },
  roadVertical: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 5,
    backgroundColor: '#FFFFFF',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: '#E4E2D8',
  },
  highwayDiagonal: {
    position: 'absolute',
    left: -60,
    right: -60,
    top: '44%',
    height: 9,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#E4E2D8',
    transform: [{ rotate: '-18deg' }],
  },
  radarOuter: {
    position: 'absolute',
    width: 260,
    height: 260,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: 'rgba(120, 149, 121, 0.24)',
    top: '30%',
    alignSelf: 'center',
  },
  radarInner: {
    position: 'absolute',
    width: 140,
    height: 140,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: 'rgba(120, 149, 121, 0.34)',
    top: '38%',
    alignSelf: 'center',
  },
  areaLabel: {
    position: 'absolute',
    color: '#7A7C74',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  markerPosition: {
    position: 'absolute',
    width: 64,
    alignItems: 'center',
  },
});
