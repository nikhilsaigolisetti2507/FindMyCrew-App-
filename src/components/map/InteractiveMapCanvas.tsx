import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  LayoutChangeEvent,
  PanResponder,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { DEFAULT_MAP_CENTER } from '../../constants';
import { AppTheme } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { InteractiveMapHandle, InteractiveMapProps } from './InteractiveMap.types';
import { ClusterMarkerPin, MemberMarkerPin } from './MemberMarkerPin';
import { DestinationMarkerPin } from './DestinationMarkerPin';
import { clusterMapMarkers } from './markerClustering';

/**
 * Stylized interactive map canvas fallback.
 * Supports drag-to-pan and zoom while keeping every marker anchored to its geographic offset.
 */
export const InteractiveMapCanvas = forwardRef<
  InteractiveMapHandle,
  InteractiveMapProps & { bannerNote?: string }
>(
  (
    {
      roomId,
      markers,
      currentUserLocation,
      selectedUserId,
      activeDestination,
      destinationRoutes = [],
      onPressDestination,
      onSelectMember,
      bannerNote,
    },
    ref
  ) => {
    const { theme } = useTheme();
    const styles = useMemo(() => createStyles(theme), [theme]);
    const [size, setSize] = useState({ width: 380, height: 480 });
    const [center, setCenter] = useState({
      latitude: currentUserLocation?.latitude ?? DEFAULT_MAP_CENTER.latitude,
      longitude: currentUserLocation?.longitude ?? DEFAULT_MAP_CENTER.longitude,
    });
    const [zoomLevel, setZoomLevel] = useState(1);
    const autoFitStateRef = useRef<string | null>(null);
    const panOriginRef = useRef<{ lat: number; lng: number } | null>(null);
    const centerRef = useRef(center);
    centerRef.current = center;
    const zoomRef = useRef(zoomLevel);
    zoomRef.current = zoomLevel;
    const sizeRef = useRef(size);
    sizeRef.current = size;

    const handleLayout = (e: LayoutChangeEvent) => {
      const { width, height } = e.nativeEvent.layout;
      if (width > 0 && height > 0) {
        setSize({ width, height });
      }
    };

    const panResponder = useMemo(
      () =>
        PanResponder.create({
          onStartShouldSetPanResponder: () => false,
          onMoveShouldSetPanResponder: (_evt, gesture) =>
            Math.hypot(gesture.dx, gesture.dy) > 6,
          onPanResponderGrant: () => {
            panOriginRef.current = {
              lat: centerRef.current.latitude,
              lng: centerRef.current.longitude,
            };
          },
          onPanResponderMove: (_evt, gesture) => {
            if (!panOriginRef.current) return;
            const z = zoomRef.current;
            const latSpan = 0.042 / z;
            const lngSpan = 0.046 / z;
            const w = Math.max(sizeRef.current.width, 1);
            const h = Math.max(sizeRef.current.height, 1);
            setCenter({
              latitude:
                panOriginRef.current.lat + (gesture.dy / h) * latSpan,
              longitude:
                panOriginRef.current.lng - (gesture.dx / w) * lngSpan,
            });
          },
          onPanResponderRelease: () => {
            panOriginRef.current = null;
          },
        }),
      []
    );

    const fitAllMarkers = useCallback(() => {
      const lats: number[] = markers.map((m) => m.location.latitude);
      const lngs: number[] = markers.map((m) => m.location.longitude);
      if (lats.length === 0 && currentUserLocation) {
        lats.push(currentUserLocation.latitude);
        lngs.push(currentUserLocation.longitude);
      }
      if (activeDestination) {
        lats.push(activeDestination.latitude);
        lngs.push(activeDestination.longitude);
      }
      destinationRoutes.forEach((r) => {
        if (!r.coordinates || r.coordinates.length === 0) return;
        const step = Math.max(1, Math.floor(r.coordinates.length / 8));
        for (let i = 0; i < r.coordinates.length; i += step) {
          lats.push(r.coordinates[i].latitude);
          lngs.push(r.coordinates[i].longitude);
        }
      });

      if (lats.length === 0) {
        return;
      }
      if (lats.length === 1) {
        setCenter({ latitude: lats[0], longitude: lngs[0] });
        setZoomLevel(1.25);
        return;
      }
      const minLat = Math.min(...lats);
      const maxLat = Math.max(...lats);
      const minLng = Math.min(...lngs);
      const maxLng = Math.max(...lngs);

      setCenter({
        latitude: (minLat + maxLat) / 2,
        longitude: (minLng + maxLng) / 2,
      });

      const latSpan = Math.max(0.008, (maxLat - minLat) * 1.45);
      const lngSpan = Math.max(0.008, (maxLng - minLng) * 1.45);
      const fittedZoom = Math.min(
        1.9,
        Math.max(0.4, 0.042 / Math.max(latSpan, lngSpan))
      );
      setZoomLevel(Number(fittedZoom.toFixed(2)));
    }, [activeDestination, currentUserLocation, destinationRoutes, markers]);

    const routedMemberIds = Array.from(
      new Set(destinationRoutes.map((route) => route.userId))
    )
      .sort()
      .join(',');
    const destCanvasFitSig = activeDestination
      ? `${activeDestination.latitude.toFixed(4)},${activeDestination.longitude.toFixed(4)}:${
          destinationRoutes.length > 0 ? `routed:${routedMemberIds}` : 'pin'
        }`
      : 'none';

    // Auto-fit once per room (and when shared destination / calculated routes arrive)
    useEffect(() => {
      const modeKey = `${roomId ?? 'default'}:${markers.length > 1 ? 'multi' : markers.length === 1 ? 'single' : 'none'}:${destCanvasFitSig}`;
      if (markers.length === 0 && !activeDestination) return;
      if (
        selectedUserId &&
        destCanvasFitSig === 'none' &&
        autoFitStateRef.current?.startsWith(`${roomId ?? 'default'}:`)
      ) {
        return;
      }
      if (autoFitStateRef.current !== modeKey) {
        autoFitStateRef.current = modeKey;
        fitAllMarkers();
      }
    }, [activeDestination, destCanvasFitSig, fitAllMarkers, markers.length, roomId, selectedUserId]);

    useImperativeHandle(ref, () => ({
      zoomIn: () => setZoomLevel((z) => Math.min(2.6, Number((z * 1.28).toFixed(2)))),
      zoomOut: () => setZoomLevel((z) => Math.max(0.4, Number((z / 1.28).toFixed(2)))),
      recenterToUser: (overrideLocation) => {
        const target = overrideLocation ?? currentUserLocation;
        if (target) {
          setCenter({
            latitude: target.latitude,
            longitude: target.longitude,
          });
          setZoomLevel(1.3);
        }
      },
      fitAllMembers: fitAllMarkers,
      focusOnLocation: (latitude, longitude) => {
        setCenter({ latitude, longitude });
        setZoomLevel((z) => Math.max(z, 1.35));
      },
      resetNorth: () => undefined,
      followLocation: (latitude, longitude) => {
        setCenter({ latitude, longitude });
        setZoomLevel((z) => Math.max(z, 1.45));
      },
    }));

    const projectedEntries = useMemo(() => {
      const latSpan = 0.042 / zoomLevel;
      const lngSpan = 0.046 / zoomLevel;
      const effectiveZoom = Math.max(8, Math.min(18, 13.5 + Math.log2(zoomLevel)));
      const clustered = clusterMapMarkers(markers, effectiveZoom, selectedUserId);

      return clustered.map((entry) => {
        const lat =
          entry.kind === 'marker' ? entry.item.renderLatitude : entry.latitude;
        const lng =
          entry.kind === 'marker' ? entry.item.renderLongitude : entry.longitude;

        const normX = (lng - (center.longitude - lngSpan / 2)) / lngSpan;
        const normY = ((center.latitude + latSpan / 2) - lat) / latSpan;

        const x = normX * size.width;
        const y = normY * size.height;

        return { entry, x, y };
      });
    }, [
      center.latitude,
      center.longitude,
      markers,
      selectedUserId,
      size.height,
      size.width,
      zoomLevel,
    ]);

    const projectedDestination = useMemo(() => {
      if (!activeDestination) return null;
      const latSpan = 0.042 / zoomLevel;
      const lngSpan = 0.046 / zoomLevel;
      const x =
        ((activeDestination.longitude - (center.longitude - lngSpan / 2)) /
          lngSpan) *
        size.width;
      const y =
        ((center.latitude + latSpan / 2 - activeDestination.latitude) /
          latSpan) *
        size.height;
      return { destination: activeDestination, x, y };
    }, [
      activeDestination,
      center.latitude,
      center.longitude,
      size.height,
      size.width,
      zoomLevel,
    ]);

    const projectedRoutes = useMemo(() => {
      const latSpan = 0.042 / zoomLevel;
      const lngSpan = 0.046 / zoomLevel;
      const projectPt = (lat: number, lng: number) => ({
        x: ((lng - (center.longitude - lngSpan / 2)) / lngSpan) * size.width,
        y: ((center.latitude + latSpan / 2 - lat) / latSpan) * size.height,
      });

      const segments: Array<{
        key: string;
        x1: number;
        y1: number;
        x2: number;
        y2: number;
        color: string;
        selected: boolean;
        isAlternative: boolean;
      }> = [];

      [...destinationRoutes]
        .sort((a, b) => Number(Boolean(a.isSelected)) - Number(Boolean(b.isSelected)))
        .forEach((route, rIdx) => {
          const selected = route.isSelected !== false;
          const isAlternative = Boolean(route.isAlternative);
          for (let i = 0; i < route.coordinates.length - 1; i += 1) {
            const p1 = projectPt(
              route.coordinates[i].latitude,
              route.coordinates[i].longitude
            );
            const p2 = projectPt(
              route.coordinates[i + 1].latitude,
              route.coordinates[i + 1].longitude
            );
            segments.push({
              key: `route-${route.userId}-${route.routeId ?? rIdx}-${i}`,
              x1: p1.x,
              y1: p1.y,
              x2: p2.x,
              y2: p2.y,
              color: route.color,
              selected,
              isAlternative,
            });
          }
        });

      return segments;
    }, [
      center.latitude,
      center.longitude,
      destinationRoutes,
      size.height,
      size.width,
      zoomLevel,
    ]);

  return (
    <View style={styles.canvas} onLayout={handleLayout} {...panResponder.panHandlers}>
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

      {/* Projected live member-to-destination route segments */}
      {projectedRoutes.map((seg) => {
        const dx = seg.x2 - seg.x1;
        const dy = seg.y2 - seg.y1;
        const length = Math.hypot(dx, dy);
        if (length < 1) return null;
        const angleRad = Math.atan2(dy, dx);
        const cx = (seg.x1 + seg.x2) / 2;
        const cy = (seg.y1 + seg.y2) / 2;
        return (
          <View
            key={seg.key}
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: cx - length / 2,
              top: cy - (seg.selected ? 2.5 : seg.isAlternative ? 1.25 : 2),
              width: length,
              height: seg.selected ? 5 : seg.isAlternative ? 2.5 : 4,
              backgroundColor: seg.color,
              borderRadius: 3,
              opacity: seg.selected ? 0.94 : seg.isAlternative ? 0.45 : 0.88,
              transform: [{ rotate: `${angleRad}rad` }],
              zIndex: seg.selected ? 14 : seg.isAlternative ? 9 : 12,
            }}
          />
        );
      })}

      {/* Room shared destination marker */}
      {projectedDestination &&
      projectedDestination.x >= -100 &&
      projectedDestination.x <= size.width + 100 &&
      projectedDestination.y >= -100 &&
      projectedDestination.y <= size.height + 100 ? (
        <View
          style={[
            styles.markerPosition,
            {
              left: projectedDestination.x - 32,
              top: projectedDestination.y - 40,
              zIndex: 35,
            },
          ]}
        >
          <DestinationMarkerPin
            label={projectedDestination.destination.name}
            onPress={() => onPressDestination?.(projectedDestination.destination)}
          />
        </View>
      ) : null}

      {/* Subtle neighborhood watermarks */}
      <Text style={[styles.areaLabel, { top: '22%', left: '14%' }]}>NORTH BEACH</Text>
      <Text style={[styles.areaLabel, { top: '36%', right: '10%' }]}>EMBARCADERO</Text>
      <Text style={[styles.areaLabel, { top: '48%', left: '34%' }]}>UNION SQUARE</Text>
      <Text style={[styles.areaLabel, { top: '65%', left: '16%' }]}>CIVIC CENTER</Text>

      {/* Plotted member markers anchored strictly to geographic projection */}
      {projectedEntries.map(({ entry, x, y }) => {
        if (
          x < -100 ||
          x > size.width + 100 ||
          y < -100 ||
          y > size.height + 100
        ) {
          return null;
        }
        if (entry.kind === 'cluster') {
          return (
            <View
              key={entry.id}
              style={[
                styles.markerPosition,
                {
                  left: x - 32,
                  top: y - 40,
                  zIndex: 25,
                },
              ]}
            >
              <ClusterMarkerPin
                count={entry.items.length}
                color={entry.primaryColor}
                onPress={() => {
                  setCenter({
                    latitude: entry.latitude,
                    longitude: entry.longitude,
                  });
                  setZoomLevel((z) => Math.min(2.6, Number((z * 1.45).toFixed(2))));
                }}
              />
            </View>
          );
        }

        const item = entry.item;
        const isSelected = selectedUserId === item.member.userId;
        return (
          <View
            key={item.member.userId}
            style={[
              styles.markerPosition,
              {
                left: x - 32,
                top: y - 40,
                zIndex: isSelected ? 40 : item.isCurrentUser ? 30 : 20,
              },
            ]}
          >
            <MemberMarkerPin
              initials={item.member.user.avatarInitials}
              displayName={item.member.user.fullName}
              color={item.member.markerColor}
              profileImageUrl={item.member.user.profileImageUrl}
              locationStatus={item.member.locationStatus}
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

const createStyles = (theme: AppTheme) => {
  const isDark = theme.isDark;
  const landBg = isDark ? '#151E19' : '#F3F1EA';
  const waterBg = isDark ? '#122428' : '#DCE7E4';
  const parkBg = isDark ? '#1B2D22' : '#DCE8D9';
  const roadBg = isDark ? '#25352C' : '#FFFFFF';
  const roadBorder = isDark ? '#32463A' : '#E4E2D8';

  return StyleSheet.create({
    canvas: {
      flex: 1,
      backgroundColor: landBg,
      overflow: 'hidden',
      position: 'relative',
    },
    waterBay: {
      position: 'absolute',
      top: -40,
      right: -60,
      width: '48%',
      height: '62%',
      backgroundColor: waterBg,
      borderBottomLeftRadius: 160,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(145, 184, 154, 0.14)' : 'rgba(95, 119, 114, 0.14)',
    },
    parkLeft: {
      position: 'absolute',
      top: '26%',
      left: '6%',
      width: 110,
      height: 92,
      borderRadius: 16,
      backgroundColor: parkBg,
    },
    parkRight: {
      position: 'absolute',
      bottom: '28%',
      right: '12%',
      width: 120,
      height: 86,
      borderRadius: 16,
      backgroundColor: parkBg,
    },
    roadHorizontal: {
      position: 'absolute',
      left: 0,
      right: 0,
      height: 5,
      backgroundColor: roadBg,
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: roadBorder,
    },
    roadVertical: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      width: 5,
      backgroundColor: roadBg,
      borderLeftWidth: 1,
      borderRightWidth: 1,
      borderColor: roadBorder,
    },
    highwayDiagonal: {
      position: 'absolute',
      left: -60,
      right: -60,
      top: '44%',
      height: 9,
      backgroundColor: roadBg,
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: roadBorder,
      transform: [{ rotate: '-18deg' }],
    },
    radarOuter: {
      position: 'absolute',
      width: 260,
      height: 260,
      borderRadius: 999,
      borderWidth: 1.5,
      borderColor: isDark ? 'rgba(145, 184, 154, 0.22)' : 'rgba(120, 149, 121, 0.24)',
      top: '30%',
      alignSelf: 'center',
    },
    radarInner: {
      position: 'absolute',
      width: 140,
      height: 140,
      borderRadius: 999,
      borderWidth: 1.5,
      borderColor: isDark ? 'rgba(145, 184, 154, 0.34)' : 'rgba(120, 149, 121, 0.34)',
      top: '38%',
      alignSelf: 'center',
    },
    areaLabel: {
      position: 'absolute',
      color: theme.colors.textMuted,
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
};
