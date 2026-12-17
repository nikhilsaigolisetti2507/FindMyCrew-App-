import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type * as LeafletNs from 'leaflet';
import {
  AppColorPalette,
  AppTheme,
  DARK_MAP_STYLE,
  LIGHT_MAP_STYLE,
  radius,
  spacing,
} from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { resolveMediaUrl } from '../../services/api/httpClient';
import { Location } from '../../types';
import {
  InteractiveMapHandle,
  InteractiveMapProps,
  MapMarkerItem,
} from './InteractiveMap.types';
import { InteractiveMapCanvas } from './InteractiveMapCanvas';
import { clusterMapMarkers, PositionedMapMarkerItem } from './markerClustering';

type GoogleMapsSdkStatus = 'NO_KEY' | 'LOADING' | 'READY' | 'ERROR';

interface GoogleMapsNamespace {
  maps: {
    Map: new (
      el: unknown,
      opts: Record<string, unknown>
    ) => {
      setCenter: (pos: { lat: number; lng: number }) => void;
      panTo: (pos: { lat: number; lng: number }) => void;
      setZoom: (z: number) => void;
      getZoom: () => number | undefined;
      fitBounds: (
        bounds: unknown,
        padding?: number | { top?: number; right?: number; bottom?: number; left?: number }
      ) => void;
      setMapTypeId: (mapTypeId: 'satellite' | 'roadmap') => void;
      setOptions: (opts: Record<string, unknown>) => void;
      addListener?: (event: string, handler: () => void) => { remove?: () => void };
    };
    LatLng: new (lat: number, lng: number) => unknown;
    LatLngBounds: new () => {
      extend: (pos: { lat: number; lng: number }) => void;
    };
    Circle: new (opts: Record<string, unknown>) => {
      setMap: (map: unknown) => void;
      setCenter: (pos: { lat: number; lng: number }) => void;
      setRadius: (r: number) => void;
      setOptions: (opts: Record<string, unknown>) => void;
    };
    Polyline?: new (opts: Record<string, unknown>) => {
      setMap: (map: unknown) => void;
    };
    OverlayView: new () => {
      setMap: (map: unknown) => void;
      getPanes: () => { overlayMouseTarget?: { appendChild: (n: unknown) => void } } | null;
      getProjection: () => {
        fromLatLngToDivPixel: (latLng: unknown) => { x: number; y: number } | null;
      } | null;
    };
  };
}

const MIN_MAP_ZOOM = 2;
const MAX_MAP_ZOOM = 20;

let googleMapsLoaderPromise: Promise<GoogleMapsNamespace> | null = null;

function getGoogleMapsWebApiKey(): string {
  return (
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY?.trim() ||
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ||
    ''
  );
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderClusterMarkerHtml(
  count: number,
  palette: AppColorPalette,
  isDark: boolean
): string {
  const circleBg = isDark ? palette.backgroundCard : palette.accentSecondary;
  return `
    <div style="display:flex;flex-direction:column;align-items:center;font-family:system-ui,-apple-system,sans-serif;pointer-events:auto;">
      <div style="padding:5px;border-radius:999px;border:1.5px solid ${palette.accentPrimary};background:rgba(120,149,121,0.24);">
        <div style="width:42px;height:42px;border-radius:999px;background:${circleBg};border:2.5px solid ${isDark ? palette.accentSecondary : palette.white};display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:13px;box-shadow:0 4px 12px rgba(41,43,40,0.22);">
          ${count}
        </div>
      </div>
      <div style="margin-top:4px;background:${palette.backgroundCard};border:1px solid ${palette.borderSubtle};border-radius:999px;padding:2px 8px;font-size:11px;font-weight:700;color:${palette.textPrimary};white-space:nowrap;">
        ${count} crew
      </div>
    </div>
  `;
}

function renderDestinationMarkerHtml(
  label: string,
  palette: AppColorPalette
): string {
  const safeLabel = escapeHtml(label || 'Destination');
  return `
    <div style="display:flex;flex-direction:column;align-items:center;font-family:system-ui,-apple-system,sans-serif;pointer-events:auto;">
      <div style="padding:5px;border-radius:999px;border:1.5px solid ${palette.accentOrange};background:rgba(199,138,59,0.24);">
        <div style="width:42px;height:42px;border-radius:999px;background:${palette.accentOrange};border:2.5px solid #fff;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:16px;box-shadow:0 4px 12px rgba(41,43,40,0.26);">
          ⚑
        </div>
      </div>
      <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:7px solid ${palette.accentOrange};margin-top:-2px;"></div>
      <div style="margin-top:3px;background:${palette.backgroundCard};border:1.5px solid ${palette.accentOrange};border-radius:999px;padding:2px 9px;font-size:11px;font-weight:700;color:${palette.textPrimary};white-space:nowrap;box-shadow:0 2px 6px rgba(41,43,40,0.12);">
        ${safeLabel}
      </div>
    </div>
  `;
}

function renderRouteStartMarkerHtml(palette: AppColorPalette): string {
  return `
    <div style="display:flex;flex-direction:column;align-items:center;font-family:system-ui,-apple-system,sans-serif;pointer-events:none;">
      <div style="width:18px;height:18px;border-radius:999px;background:#2979FF;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></div>
      <div style="margin-top:2px;background:${palette.backgroundCard};border:1px solid #2979FF;border-radius:999px;padding:1px 6px;font-size:9px;font-weight:800;color:#2979FF;white-space:nowrap;">
        Start
      </div>
    </div>
  `;
}

function renderMemberMarkerHtml(
  item: PositionedMapMarkerItem | MapMarkerItem,
  isSelected: boolean,
  palette: AppColorPalette,
  isDark: boolean
): string {
  const circleBg = item.isCurrentUser
    ? isDark
      ? palette.backgroundCard
      : palette.accentSecondary
    : item.member.markerColor;
  const borderCol = isSelected
    ? palette.textPrimary
    : item.isCurrentUser && isDark
    ? palette.accentSecondary
    : palette.white;
  const dotCol = item.isCurrentUser
    ? palette.success
    : item.member.locationStatus === 'LIVE'
    ? palette.success
    : item.member.locationStatus === 'STALE'
    ? palette.warning
    : item.member.locationStatus === 'OFFLINE'
    ? palette.textMuted
    : item.member.isSharingLocation
    ? palette.success
    : palette.warning;
  const rawLabel = item.isCurrentUser
    ? 'You (GPS)'
    : item.member.user.fullName.split(' ')[0];
  const safeLabel = escapeHtml(rawLabel);
  const safeInitials = escapeHtml(item.member.user.avatarInitials);
  const rawPhoto = resolveMediaUrl(item.member.user.profileImageUrl);
  const safePhoto =
    rawPhoto && /^(https?:\/\/|data:image\/|\/api\/media\/)/i.test(rawPhoto)
      ? rawPhoto
      : null;
  const avatarInner = safePhoto
    ? `<img src="${escapeHtml(safePhoto)}" style="width:100%;height:100%;border-radius:999px;object-fit:cover;" onerror="this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.style.display='inline';" /><span style="display:none">${safeInitials}</span>`
    : `<span>${safeInitials}</span>`;

  return `
    <div style="display:flex;flex-direction:column;align-items:center;font-family:system-ui,-apple-system,sans-serif;pointer-events:auto;">
      <div style="padding:5px;border-radius:999px;border:1.5px solid ${isSelected ? palette.accentSecondary : palette.accentPrimary};background:rgba(120,149,121,0.22);">
        <div style="position:relative;width:42px;height:42px;border-radius:999px;background:${circleBg};border:2.5px solid ${borderCol};display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:13px;box-shadow:0 4px 12px rgba(41,43,40,0.18);">
          ${avatarInner}
          <span style="position:absolute;top:-2px;right:-2px;width:11px;height:11px;border-radius:999px;background:${dotCol};border:2px solid #fff;"></span>
        </div>
      </div>
      <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:7px solid ${isSelected ? palette.textPrimary : item.isCurrentUser && isDark ? palette.accentSecondary : circleBg};margin-top:-2px;"></div>
      <div style="margin-top:3px;background:${isSelected ? palette.accentSoft : palette.backgroundCard};border:1px solid ${item.isCurrentUser || isSelected ? palette.accentPrimary : palette.borderSubtle};border-radius:999px;padding:2px 8px;font-size:11px;font-weight:700;color:${isSelected ? palette.onPrimarySoft : palette.textPrimary};white-space:nowrap;box-shadow:0 2px 6px rgba(41,43,40,0.08);">
        ${safeLabel}
      </div>
    </div>
  `;
}

const LEAFLET_CORE_CSS = `
.leaflet-pane,.leaflet-tile,.leaflet-marker-icon,.leaflet-marker-shadow,.leaflet-tile-container,.leaflet-pane>svg,.leaflet-pane>canvas,.leaflet-zoom-box,.leaflet-image-layer,.leaflet-layer{position:absolute;left:0;top:0}
.leaflet-container{overflow:hidden;-webkit-tap-highlight-color:transparent;background:#1E2421;outline-offset:1px;font-family:system-ui,-apple-system,sans-serif}
.leaflet-tile,.leaflet-marker-icon,.leaflet-marker-shadow{-webkit-user-select:none;-moz-user-select:none;user-select:none;-webkit-user-drag:none}
.leaflet-marker-icon,.leaflet-marker-shadow{display:block}
.leaflet-container .leaflet-overlay-pane svg{max-width:none!important;max-height:none!important}
.leaflet-container .leaflet-marker-pane img,.leaflet-container .leaflet-tile-pane img,.leaflet-container .leaflet-tile{max-width:none!important;max-height:none!important;width:auto;padding:0}
.leaflet-container.leaflet-touch-zoom{-ms-touch-action:pan-x pan-y;touch-action:pan-x pan-y}
.leaflet-container.leaflet-touch-drag{-ms-touch-action:pinch-zoom;touch-action:none;touch-action:pinch-zoom}
.leaflet-container.leaflet-touch-drag.leaflet-touch-zoom{-ms-touch-action:none;touch-action:none}
.leaflet-tile{filter:inherit;visibility:hidden}
.leaflet-tile-loaded{visibility:inherit}
.leaflet-pane{z-index:400}
.leaflet-tile-pane{z-index:200}
.leaflet-overlay-pane{z-index:400}
.leaflet-marker-pane{z-index:600}
.leaflet-zoom-animated{-webkit-transform-origin:0 0;-ms-transform-origin:0 0;transform-origin:0 0}
.leaflet-zoom-anim .leaflet-zoom-animated{-webkit-transition:-webkit-transform 0.22s cubic-bezier(0,0,0.25,1);transition:transform 0.22s cubic-bezier(0,0,0.25,1)}
.leaflet-zoom-anim .leaflet-tile,.leaflet-pan-anim .leaflet-tile{transition:none}
.leaflet-zoom-anim .leaflet-zoom-hide{visibility:hidden}
.leaflet-interactive{cursor:pointer}
.leaflet-grab{cursor:grab}
.leaflet-dragging .leaflet-grab,.leaflet-dragging .leaflet-grab .leaflet-interactive{cursor:grabbing}
.leaflet-marker-icon,.leaflet-tile-container,.leaflet-pane>svg path{pointer-events:none}
.leaflet-marker-icon.leaflet-interactive,.leaflet-pane>svg path.leaflet-interactive{pointer-events:auto}
.findmycrew-leaflet-pin{background:transparent!important;border:none!important}
`;

function ensureLeafletCss(): void {
  const doc = (globalThis as unknown as {
    document?: {
      head?: { appendChild: (el: unknown) => void };
      getElementById?: (id: string) => unknown;
      createElement: (tag: string) => { id: string; textContent: string };
    };
  }).document;
  if (!doc || !doc.head) return;
  if (doc.getElementById?.('findmycrew-leaflet-css')) return;
  const styleEl = doc.createElement('style');
  styleEl.id = 'findmycrew-leaflet-css';
  styleEl.textContent = LEAFLET_CORE_CSS;
  doc.head.appendChild(styleEl);
}

function loadGoogleMapsSdk(apiKey: string): Promise<GoogleMapsNamespace> {
  const win = globalThis as unknown as {
    google?: GoogleMapsNamespace;
    document?: {
      head?: { appendChild: (el: unknown) => void };
      createElement: (tag: string) => {
        src: string;
        async: boolean;
        defer: boolean;
        onload: (() => void) | null;
        onerror: (() => void) | null;
      };
    };
    gm_authFailure?: () => void;
  };

  if (win.google?.maps?.Map) {
    return Promise.resolve(win.google);
  }

  if (googleMapsLoaderPromise) {
    return googleMapsLoaderPromise;
  }

  googleMapsLoaderPromise = new Promise((resolve, reject) => {
    if (!win.document || !win.document.head) {
      reject(new Error('DOM unavailable for Google Maps SDK'));
      return;
    }

    const prevAuthFailure = win.gm_authFailure;
    win.gm_authFailure = () => {
      prevAuthFailure?.();
      reject(new Error('Google Maps API key authentication failed'));
    };

    const script = win.document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}`;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (win.google?.maps?.Map) {
        resolve(win.google);
      } else {
        reject(new Error('Google Maps SDK failed to initialize'));
      }
    };
    script.onerror = () => {
      googleMapsLoaderPromise = null;
      reject(new Error('Unable to load Google Maps JavaScript API script'));
    };

    win.document.head.appendChild(script);
  });

  return googleMapsLoaderPromise;
}

/**
 * Web Map component supporting Google Maps JS SDK when configured (`GOOGLE_MAPS_JS_WEB`),
 * and HiDPI Google Maps tile layers on Leaflet (`LEAFLET_WEB`) when no Web API key is set.
 * All markers stay strictly geographically anchored without grey Esri placeholder tiles.
 */
export const InteractiveMap = forwardRef<InteractiveMapHandle, InteractiveMapProps>(
  (
    {
      roomId,
      markers,
      currentUserLocation,
      selectedUserId,
      mapType = 'satellite',
      bottomPadding = 96,
      activeDestination,
      destinationRoutes = [],
      onPressDestination,
      onSelectMember,
      onUserGestureStart,
      isFallbackForced = false,
      onMapModeNote,
    },
    ref
  ) => {
    const { theme } = useTheme();
    const styles = useMemo(() => createStyles(theme), [theme]);
    const apiKey = getGoogleMapsWebApiKey();
    const fallbackRef = useRef<InteractiveMapHandle>(null);

    // Google Maps JS SDK refs
    const mapHostRef = useRef<unknown>(null);
    const googleRef = useRef<GoogleMapsNamespace | null>(null);
    const mapInstanceRef = useRef<InstanceType<GoogleMapsNamespace['maps']['Map']> | null>(null);
    const circleRef = useRef<InstanceType<GoogleMapsNamespace['maps']['Circle']> | null>(null);
    const overlaysRef = useRef<Array<{ setMap: (m: unknown) => void }>>([]);

    // Leaflet geographical map refs
    const leafletHostRef = useRef<unknown>(null);
    const leafletLibRef = useRef<typeof LeafletNs | null>(null);
    const leafletMapRef = useRef<LeafletNs.Map | null>(null);
    const leafletLayersRef = useRef<{
      satellite: LeafletNs.TileLayer;
      street: LeafletNs.TileLayer;
    } | null>(null);
    const leafletMarkersRef = useRef<
      Map<string, { marker: LeafletNs.Marker; signature: string }>
    >(new Map());
    const leafletCircleRef = useRef<LeafletNs.Circle | null>(null);
    const leafletPolylinesRef = useRef<LeafletNs.Polyline[]>([]);
    const googlePolylinesRef = useRef<Array<{ setMap: (m: unknown) => void }>>([]);
    const tileFailureStreakRef = useRef(0);

    const autoFitStateRef = useRef<string | null>(null);
    const bottomPaddingRef = useRef(bottomPadding);
    bottomPaddingRef.current = bottomPadding;
    const onSelectMemberRef = useRef(onSelectMember);
    onSelectMemberRef.current = onSelectMember;
    const onUserGestureStartRef = useRef(onUserGestureStart);
    onUserGestureStartRef.current = onUserGestureStart;
    const markersRef = useRef(markers);
    markersRef.current = markers;
    const currentUserLocationRef = useRef(currentUserLocation);
    currentUserLocationRef.current = currentUserLocation;
    const activeDestinationRef = useRef(activeDestination);
    activeDestinationRef.current = activeDestination;
    const destinationRoutesRef = useRef(destinationRoutes);
    destinationRoutesRef.current = destinationRoutes;

    const [sdkStatus, setSdkStatus] = useState<GoogleMapsSdkStatus>(
      apiKey ? 'LOADING' : 'NO_KEY'
    );
    const [mapZoomLevel, setMapZoomLevel] = useState<number>(15);
    const [leafletReadyTick, setLeafletReadyTick] = useState(0);
    const [tileNetworkWarning, setTileNetworkWarning] = useState(false);

    const useLeafletMode =
      !isFallbackForced && (sdkStatus === 'NO_KEY' || sdkStatus === 'ERROR');

    // Initialize Google Maps JS SDK if API key is provided
    useEffect(() => {
      if (isFallbackForced) return;
      if (!apiKey) {
        setSdkStatus('NO_KEY');
        return;
      }

      let cancelled = false;
      let zoomListener: { remove?: () => void } | null = null;
      setSdkStatus('LOADING');
      loadGoogleMapsSdk(apiKey)
        .then((googleNs) => {
          if (cancelled || !mapHostRef.current) return;
          googleRef.current = googleNs;

          const initialLoc = currentUserLocationRef.current;
          const initialLat = initialLoc?.latitude ?? 20;
          const initialLng = initialLoc?.longitude ?? 0;
          const initialZoom = initialLoc ? 17 : MIN_MAP_ZOOM;

          if (!mapInstanceRef.current) {
            const map = new googleNs.maps.Map(mapHostRef.current, {
              center: { lat: initialLat, lng: initialLng },
              zoom: initialZoom,
              minZoom: MIN_MAP_ZOOM,
              maxZoom: MAX_MAP_ZOOM,
              mapTypeId: mapType === 'satellite' ? 'satellite' : 'roadmap',
              styles:
                mapType === 'standard'
                  ? theme.isDark
                    ? DARK_MAP_STYLE
                    : LIGHT_MAP_STYLE
                  : undefined,
              disableDefaultUI: true,
              gestureHandling: 'greedy',
              clickableIcons: false,
            });
            mapInstanceRef.current = map;
            zoomListener =
              map.addListener?.('zoom_changed', () => {
                const z = map.getZoom();
                if (typeof z === 'number') {
                  setMapZoomLevel(z);
                }
              }) ?? null;
          }

          setSdkStatus('READY');
          onMapModeNote?.('GOOGLE_MAPS_JS_WEB');
        })
        .catch(() => {
          if (cancelled) return;
          setSdkStatus('ERROR');
        });

      return () => {
        cancelled = true;
        zoomListener?.remove?.();
      };
    }, [apiKey, isFallbackForced]);

    // Sync Google Maps JS SDK map type transitions cleanly without rebuilding the map
    useEffect(() => {
      if (sdkStatus !== 'READY' || !mapInstanceRef.current) return;
      mapInstanceRef.current.setMapTypeId(
        mapType === 'satellite' ? 'satellite' : 'roadmap'
      );
      mapInstanceRef.current.setOptions({
        styles:
          mapType === 'standard'
            ? theme.isDark
              ? DARK_MAP_STYLE
              : LIGHT_MAP_STYLE
            : null,
      });
    }, [mapType, sdkStatus, theme.isDark]);

    // Initialize interactive Leaflet map with HiDPI Google Satellite & Normal tiles
    useEffect(() => {
      if (!useLeafletMode || !leafletHostRef.current) {
        return;
      }

      ensureLeafletCss();
      const L = require('leaflet') as typeof LeafletNs;
      leafletLibRef.current = L;

      const curMarkers = markersRef.current;
      const curLoc = currentUserLocationRef.current;
      const initialCenter: [number, number] =
        curMarkers.length > 0
          ? [curMarkers[0].location.latitude, curMarkers[0].location.longitude]
          : curLoc
          ? [curLoc.latitude, curLoc.longitude]
          : [20, 0];
      const initialZoom =
        curMarkers.length > 0 || curLoc ? 16 : MIN_MAP_ZOOM;

      const map = L.map(leafletHostRef.current as HTMLElement, {
        center: initialCenter,
        zoom: initialZoom,
        minZoom: MIN_MAP_ZOOM,
        maxZoom: MAX_MAP_ZOOM,
        zoomSnap: 0.25,
        zoomDelta: 0.5,
        wheelPxPerZoomLevel: 90,
        zoomControl: false,
        attributionControl: false,
        worldCopyJump: true,
      });

      const tileOpts: LeafletNs.TileLayerOptions = {
        subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
        minZoom: MIN_MAP_ZOOM,
        maxNativeZoom: MAX_MAP_ZOOM,
        maxZoom: MAX_MAP_ZOOM,
        keepBuffer: 4,
        updateWhenIdle: false,
      };

      // Google Hybrid Satellite (aerial imagery + clean road/campus labels, scale=2 HiDPI)
      const satellite = L.tileLayer(
        'https://{s}.google.com/vt/lyrs=y&hl=en&scale=2&x={x}&y={y}&z={z}',
        tileOpts
      );
      // Google Normal Road Map (scale=2 HiDPI)
      const street = L.tileLayer(
        'https://{s}.google.com/vt/lyrs=m&hl=en&scale=2&x={x}&y={y}&z={z}',
        tileOpts
      );

      const handleTileLoad = () => {
        tileFailureStreakRef.current = 0;
        setTileNetworkWarning(false);
      };
      const handleTileError = () => {
        tileFailureStreakRef.current += 1;
        if (tileFailureStreakRef.current >= 4) {
          setTileNetworkWarning(true);
        }
      };

      satellite.on('tileload', handleTileLoad);
      satellite.on('tileerror', handleTileError);
      street.on('tileload', handleTileLoad);
      street.on('tileerror', handleTileError);

      if (mapType === 'satellite') {
        satellite.addTo(map);
      } else {
        street.addTo(map);
      }

      leafletLayersRef.current = { satellite, street };
      leafletMapRef.current = map;
      tileFailureStreakRef.current = 0;
      setTileNetworkWarning(false);

      map.on('dragstart', () => {
        onUserGestureStartRef.current?.();
      });

      map.on('zoomend', () => {
        setMapZoomLevel(map.getZoom());
      });

      const handleOnline = () => {
        tileFailureStreakRef.current = 0;
        setTileNetworkWarning(false);
        satellite.redraw();
        street.redraw();
      };
      const winObj = globalThis as unknown as {
        addEventListener?: (t: string, cb: () => void) => void;
        removeEventListener?: (t: string, cb: () => void) => void;
      };
      winObj.addEventListener?.('online', handleOnline);

      onMapModeNote?.('LEAFLET_WEB');
      setLeafletReadyTick((t) => t + 1);

      return () => {
        winObj.removeEventListener?.('online', handleOnline);
        satellite.off('tileload', handleTileLoad);
        satellite.off('tileerror', handleTileError);
        street.off('tileload', handleTileLoad);
        street.off('tileerror', handleTileError);
        leafletMarkersRef.current.forEach(({ marker }) => marker.remove());
        leafletMarkersRef.current.clear();
        leafletPolylinesRef.current.forEach((line) => line.remove());
        leafletPolylinesRef.current = [];
        leafletCircleRef.current?.remove();
        leafletCircleRef.current = null;
        leafletLayersRef.current = null;
        leafletMapRef.current = null;
        map.remove();
      };
    }, [useLeafletMode]);

    // Switch Google Satellite <-> Google Normal road layers in-place preserving center & zoom
    useEffect(() => {
      const map = leafletMapRef.current;
      const layers = leafletLayersRef.current;
      if (!map || !layers) return;

      tileFailureStreakRef.current = 0;
      setTileNetworkWarning(false);

      if (mapType === 'satellite') {
        if (map.hasLayer(layers.street)) map.removeLayer(layers.street);
        if (!map.hasLayer(layers.satellite)) layers.satellite.addTo(map);
      } else {
        if (map.hasLayer(layers.satellite)) map.removeLayer(layers.satellite);
        if (!map.hasLayer(layers.street)) layers.street.addTo(map);
      }
    }, [mapType, leafletReadyTick]);

    const handleContainerLayout = useCallback((_e: LayoutChangeEvent) => {
      leafletMapRef.current?.invalidateSize({ animate: false });
    }, []);

    const fitAllMembersInternal = useCallback(() => {
      if (isFallbackForced) {
        fallbackRef.current?.fitAllMembers();
        return;
      }
      const curMarkers = markersRef.current;
      const curLoc = currentUserLocationRef.current;
      const curDest = activeDestinationRef.current;
      const curRoutes = destinationRoutesRef.current;
      const targets: Location[] =
        curMarkers.length > 0
          ? curMarkers.map((m) => m.location)
          : curLoc
          ? [curLoc]
          : [];
      if (curDest) {
        targets.push({
          id: 'dest-fit',
          userId: 'dest-fit',
          latitude: curDest.latitude,
          longitude: curDest.longitude,
          accuracyMeters: null,
          speedMps: null,
          placeLabel: curDest.name,
          isSample: false,
          updatedAt: curDest.updatedAt,
        });
      }
      curRoutes.forEach((route, rIdx) => {
        const pts = route.coordinates;
        if (!pts || pts.length === 0) return;
        const step = Math.max(1, Math.floor(pts.length / 8));
        for (let i = 0; i < pts.length; i += step) {
          targets.push({
            id: `rt-fit-${rIdx}-${i}`,
            userId: `rt-fit-${rIdx}`,
            latitude: pts[i].latitude,
            longitude: pts[i].longitude,
            accuracyMeters: null,
            speedMps: null,
            placeLabel: 'Route',
            isSample: false,
            updatedAt: '',
          });
        }
      });
      if (targets.length === 0) return;

      const padBottom = Math.max(92, Math.round(bottomPaddingRef.current + 16));

      if (sdkStatus === 'READY' && mapInstanceRef.current && googleRef.current) {
        if (targets.length === 1) {
          mapInstanceRef.current.panTo({
            lat: targets[0].latitude,
            lng: targets[0].longitude,
          });
          mapInstanceRef.current.setZoom(17);
          return;
        }
        const bounds = new googleRef.current.maps.LatLngBounds();
        targets.forEach((loc) =>
          bounds.extend({ lat: loc.latitude, lng: loc.longitude })
        );
        mapInstanceRef.current.fitBounds(bounds, {
          top: 112,
          right: 52,
          bottom: padBottom,
          left: 52,
        });
        return;
      }

      const lMap = leafletMapRef.current;
      const L = leafletLibRef.current;
      if (lMap && L) {
        lMap.invalidateSize({ animate: false });
        if (targets.length === 1) {
          lMap.setView([targets[0].latitude, targets[0].longitude], 17, {
            animate: true,
          });
          return;
        }
        const bounds = L.latLngBounds(
          targets.map((loc) => [loc.latitude, loc.longitude] as [number, number])
        );
        lMap.fitBounds(bounds, {
          paddingTopLeft: [48, 120],
          paddingBottomRight: [48, padBottom],
          maxZoom: 18,
          animate: true,
        });
      }
    }, [isFallbackForced, sdkStatus]);

    const fitAllMembersRef = useRef(fitAllMembersInternal);
    fitAllMembersRef.current = fitAllMembersInternal;

    const routedMemberIds = Array.from(
      new Set(destinationRoutes.map((route) => route.userId))
    )
      .sort()
      .join(',');
    const destSig = activeDestination
      ? `${activeDestination.latitude.toFixed(4)},${activeDestination.longitude.toFixed(4)}:self=${
          currentUserLocation ? '1' : '0'
        }:${destinationRoutes.length > 0 ? `routed:${routedMemberIds}` : 'pin'}`
      : 'none';

    // Auto-fit when opened room changes OR destination / road routes arrive/update
    useEffect(() => {
      if (isFallbackForced) return;
      const isMapReady =
        (sdkStatus === 'READY' && Boolean(mapInstanceRef.current)) ||
        (useLeafletMode && Boolean(leafletMapRef.current));
      if (!isMapReady) return;

      const roomKey = roomId ?? 'default';
      if (
        selectedUserId &&
        destSig === 'none' &&
        autoFitStateRef.current?.startsWith(`${roomKey}:`)
      ) {
        return;
      }
      if (markers.length > 0 || activeDestination) {
        const nextMode = `${roomKey}:${destSig}`;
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
        if (sdkStatus === 'READY' && mapInstanceRef.current) {
          mapInstanceRef.current.panTo({
            lat: currentUserLocation.latitude,
            lng: currentUserLocation.longitude,
          });
          mapInstanceRef.current.setZoom(17);
        } else if (leafletMapRef.current) {
          leafletMapRef.current.setView(
            [currentUserLocation.latitude, currentUserLocation.longitude],
            17,
            { animate: true }
          );
        }
      }
    }, [
      activeDestination,
      currentUserLocation,
      destSig,
      isFallbackForced,
      leafletReadyTick,
      markers.length,
      roomId,
      sdkStatus,
      selectedUserId,
      useLeafletMode,
    ]);

    // Update Leaflet geographically anchored markers + accuracy circle cleanly
    useEffect(() => {
      const map = leafletMapRef.current;
      const L = leafletLibRef.current;
      if (!useLeafletMode || !map || !L) return;

      if (
        currentUserLocation &&
        typeof currentUserLocation.accuracyMeters === 'number' &&
        currentUserLocation.accuracyMeters > 0
      ) {
        const strokeCol =
          mapType === 'satellite' ? '#FFFFFF' : theme.colors.accentPrimary;
        if (!leafletCircleRef.current) {
          leafletCircleRef.current = L.circle(
            [currentUserLocation.latitude, currentUserLocation.longitude],
            {
              radius: currentUserLocation.accuracyMeters,
              color: strokeCol,
              opacity: mapType === 'satellite' ? 0.85 : 0.65,
              weight: 1.75,
              fillColor: theme.colors.accentPrimary,
              fillOpacity: 0.22,
              interactive: false,
            }
          ).addTo(map);
        } else {
          leafletCircleRef.current.setLatLng([
            currentUserLocation.latitude,
            currentUserLocation.longitude,
          ]);
          leafletCircleRef.current.setRadius(currentUserLocation.accuracyMeters);
          leafletCircleRef.current.setStyle({
            color: strokeCol,
            opacity: mapType === 'satellite' ? 0.85 : 0.65,
          });
        }
      } else if (leafletCircleRef.current) {
        leafletCircleRef.current.remove();
        leafletCircleRef.current = null;
      }

      leafletPolylinesRef.current.forEach((line) => line.remove());
      leafletPolylinesRef.current = [];

      [...destinationRoutes]
        .sort((a, b) => Number(Boolean(a.isSelected)) - Number(Boolean(b.isSelected)))
        .forEach((route) => {
          if (!route.coordinates || route.coordinates.length < 2) return;
          const selected = route.isSelected !== false;
          const isAlt = Boolean(route.isAlternative);
          const poly = L.polyline(
            route.coordinates.map((c) => [c.latitude, c.longitude] as [number, number]),
            {
              color: route.color,
              weight: selected ? 6 : isAlt ? 3.5 : 4.5,
              opacity: selected ? 0.96 : isAlt ? 0.45 : 0.88,
            }
          ).addTo(map);
          if (selected && typeof (poly as unknown as { bringToFront?: () => void }).bringToFront === 'function') {
            (poly as unknown as { bringToFront: () => void }).bringToFront();
          }
          leafletPolylinesRef.current.push(poly);
        });

      const clustered = clusterMapMarkers(markers, mapZoomLevel, selectedUserId);
      const activeIds = new Set<string>();

      clustered.forEach((entry) => {
        if (
          entry.kind === 'marker' &&
          entry.item.isSpiderfied &&
          entry.item.spiderAnchorLatitude != null &&
          entry.item.spiderAnchorLongitude != null
        ) {
          const spiderLine = L.polyline(
            [
              [entry.item.spiderAnchorLatitude, entry.item.spiderAnchorLongitude],
              [entry.item.renderLatitude, entry.item.renderLongitude],
            ],
            {
              color: mapType === 'satellite' ? '#FFFFFF' : theme.colors.textSecondary,
              weight: 1.6,
              opacity: 0.8,
              dashArray: '4 4',
            }
          ).addTo(map);
          leafletPolylinesRef.current.push(spiderLine);
        }
      });

      if (activeDestination) {
        const primaryRoute =
          destinationRoutes.find((r) => r.isSelected !== false) ?? destinationRoutes[0];
        const startPt = primaryRoute?.coordinates?.[0];
        if (startPt) {
          const startKey = `route-start:${activeDestination.roomId}`;
          activeIds.add(startKey);
          const startHtml = renderRouteStartMarkerHtml(theme.colors);
          const startSig = `route-start:${theme.isDark}`;
          const existingStart = leafletMarkersRef.current.get(startKey);
          if (existingStart) {
            existingStart.marker.setLatLng([startPt.latitude, startPt.longitude]);
            existingStart.marker.setZIndexOffset(220);
          } else {
            const startMarker = L.marker([startPt.latitude, startPt.longitude], {
              icon: L.divIcon({
                className: 'findmycrew-leaflet-pin',
                html: startHtml,
                iconSize: [52, 42],
                iconAnchor: [26, 12],
              }),
              interactive: false,
              zIndexOffset: 220,
            }).addTo(map);
            leafletMarkersRef.current.set(startKey, {
              marker: startMarker,
              signature: startSig,
            });
          }
        }

        const destKey = `dest:${activeDestination.roomId}`;
        activeIds.add(destKey);
        const destHtml = renderDestinationMarkerHtml(activeDestination.name, theme.colors);
        const destSig = `dest:${activeDestination.name}:${theme.isDark}`;
        const existingDest = leafletMarkersRef.current.get(destKey);
        if (existingDest) {
          existingDest.marker.setLatLng([
            activeDestination.latitude,
            activeDestination.longitude,
          ]);
          existingDest.marker.setZIndexOffset(350);
          if (existingDest.signature !== destSig) {
            existingDest.marker.setIcon(
              L.divIcon({
                className: 'findmycrew-leaflet-pin',
                html: destHtml,
                iconSize: [130, 84],
                iconAnchor: [65, 62],
              })
            );
            existingDest.signature = destSig;
          }
        } else {
          const destMarker = L.marker(
            [activeDestination.latitude, activeDestination.longitude],
            {
              icon: L.divIcon({
                className: 'findmycrew-leaflet-pin',
                html: destHtml,
                iconSize: [130, 84],
                iconAnchor: [65, 62],
              }),
              zIndexOffset: 350,
            }
          ).addTo(map);
          destMarker.on('click', () => onPressDestination?.(activeDestination));
          leafletMarkersRef.current.set(destKey, {
            marker: destMarker,
            signature: destSig,
          });
        }
      }

      clustered.forEach((entry) => {
        activeIds.add(entry.id);

        if (entry.kind === 'cluster') {
          const html = renderClusterMarkerHtml(
            entry.items.length,
            theme.colors,
            theme.isDark
          );
          const sig = `cluster:${entry.items.length}:${theme.isDark}`;
          const existing = leafletMarkersRef.current.get(entry.id);

          if (existing) {
            existing.marker.setLatLng([entry.latitude, entry.longitude]);
            existing.marker.setZIndexOffset(250);
            if (existing.signature !== sig) {
              existing.marker.setIcon(
                L.divIcon({
                  className: 'findmycrew-leaflet-pin',
                  html,
                  iconSize: [86, 82],
                  iconAnchor: [43, 62],
                })
              );
              existing.signature = sig;
            }
          } else {
            const marker = L.marker([entry.latitude, entry.longitude], {
              icon: L.divIcon({
                className: 'findmycrew-leaflet-pin',
                html,
                iconSize: [86, 82],
                iconAnchor: [43, 62],
              }),
              zIndexOffset: 250,
            }).addTo(map);
            marker.on('click', () => {
              const bounds = L.latLngBounds(
                entry.items.map(
                  (m) => [m.location.latitude, m.location.longitude] as [number, number]
                )
              );
              map.fitBounds(bounds, {
                paddingTopLeft: [48, 120],
                paddingBottomRight: [48, Math.max(96, bottomPaddingRef.current + 16)],
                maxZoom: 18,
              });
            });
            leafletMarkersRef.current.set(entry.id, { marker, signature: sig });
          }
          return;
        }

        const item = entry.item;
        const isSelected = selectedUserId === item.member.userId;
        const zOffset = isSelected ? 400 : item.isCurrentUser ? 300 : 200;
        const html = renderMemberMarkerHtml(
          item,
          isSelected,
          theme.colors,
          theme.isDark
        );
        const sig = `${html}:${zOffset}`;
        const existing = leafletMarkersRef.current.get(entry.id);

        if (existing) {
          existing.marker.setLatLng([
            item.renderLatitude,
            item.renderLongitude,
          ]);
          existing.marker.setZIndexOffset(zOffset);
          if (existing.signature !== sig) {
            existing.marker.setIcon(
              L.divIcon({
                className: 'findmycrew-leaflet-pin',
                html,
                iconSize: [110, 84],
                iconAnchor: [55, 62],
              })
            );
            existing.signature = sig;
          }
        } else {
          const targetUserId = item.member.userId;
          const marker = L.marker(
            [item.renderLatitude, item.renderLongitude],
            {
              icon: L.divIcon({
                className: 'findmycrew-leaflet-pin',
                html,
                iconSize: [110, 84],
                iconAnchor: [55, 62],
              }),
              zIndexOffset: zOffset,
            }
          ).addTo(map);
          marker.on('click', () => onSelectMemberRef.current(targetUserId));
          leafletMarkersRef.current.set(entry.id, { marker, signature: sig });
        }
      });

      Array.from(leafletMarkersRef.current.entries()).forEach(([id, rec]) => {
        if (!activeIds.has(id)) {
          rec.marker.remove();
          leafletMarkersRef.current.delete(id);
        }
      });
    }, [
      activeDestination,
      currentUserLocation,
      destinationRoutes,
      leafletReadyTick,
      mapType,
      mapZoomLevel,
      markers,
      onPressDestination,
      selectedUserId,
      theme.colors,
      theme.isDark,
      useLeafletMode,
    ]);

    // Update Google Maps JS SDK overlays and accuracy circle when sdkStatus === 'READY'
    useEffect(() => {
      const map = mapInstanceRef.current;
      const googleNs = googleRef.current;
      if (sdkStatus !== 'READY' || !map || !googleNs) {
        return;
      }

      if (
        currentUserLocation &&
        typeof currentUserLocation.accuracyMeters === 'number' &&
        currentUserLocation.accuracyMeters > 0
      ) {
        const strokeColor =
          mapType === 'satellite' ? '#FFFFFF' : theme.colors.accentPrimary;
        if (!circleRef.current) {
          circleRef.current = new googleNs.maps.Circle({
            map,
            center: {
              lat: currentUserLocation.latitude,
              lng: currentUserLocation.longitude,
            },
            radius: currentUserLocation.accuracyMeters,
            strokeColor,
            strokeOpacity: mapType === 'satellite' ? 0.85 : 0.65,
            strokeWeight: 1.75,
            fillColor: theme.colors.accentPrimary,
            fillOpacity: 0.22,
          });
        } else {
          circleRef.current.setMap(map);
          circleRef.current.setCenter({
            lat: currentUserLocation.latitude,
            lng: currentUserLocation.longitude,
          });
          circleRef.current.setRadius(currentUserLocation.accuracyMeters);
          circleRef.current.setOptions({
            strokeColor,
            strokeOpacity: mapType === 'satellite' ? 0.85 : 0.65,
          });
        }
      } else if (circleRef.current) {
        circleRef.current.setMap(null);
      }

      overlaysRef.current.forEach((ov) => ov.setMap(null));
      overlaysRef.current = [];
      googlePolylinesRef.current.forEach((pl) => pl.setMap(null));
      googlePolylinesRef.current = [];

      if (googleNs.maps.Polyline) {
        [...destinationRoutes]
          .sort((a, b) => Number(Boolean(a.isSelected)) - Number(Boolean(b.isSelected)))
          .forEach((route) => {
            if (!route.coordinates || route.coordinates.length < 2) return;
            const selected = route.isSelected !== false;
            const isAlt = Boolean(route.isAlternative);
            const line = new googleNs.maps.Polyline!({
              path: route.coordinates.map((c) => ({ lat: c.latitude, lng: c.longitude })),
              geodesic: false,
              strokeColor: route.color,
              strokeOpacity: selected ? 0.96 : isAlt ? 0.45 : 0.88,
              strokeWeight: selected ? 6 : isAlt ? 3.5 : 4.5,
              zIndex: selected ? 20 : isAlt ? 8 : 14,
              map,
            });
            googlePolylinesRef.current.push(line);
          });
      }

      const doc = (globalThis as unknown as {
        document?: {
          createElement: (tag: string) => HTMLElement;
        };
      }).document;

      if (!doc) return;

      const BaseOverlay = googleNs.maps.OverlayView;

      class HtmlMarkerOverlay extends BaseOverlay {
        private div: HTMLElement | null = null;
        private lat: number;
        private lng: number;
        private htmlContent: string;
        private zIndex: number;
        private onClick: () => void;

        constructor(
          lat: number,
          lng: number,
          htmlContent: string,
          zIndex: number,
          onClick: () => void
        ) {
          super();
          this.lat = lat;
          this.lng = lng;
          this.htmlContent = htmlContent;
          this.zIndex = zIndex;
          this.onClick = onClick;
        }

        onAdd() {
          const el = doc!.createElement('div');
          el.style.position = 'absolute';
          el.style.transform = 'translate(-50%, -86%)';
          el.style.cursor = 'pointer';
          el.style.zIndex = String(this.zIndex);
          el.innerHTML = this.htmlContent;
          el.addEventListener('click', (e) => {
            e.stopPropagation();
            this.onClick();
          });
          this.div = el;
          const panes = this.getPanes();
          panes?.overlayMouseTarget?.appendChild(el);
        }

        draw() {
          if (!this.div || !googleNs) return;
          const projection = this.getProjection();
          if (!projection) return;
          const point = projection.fromLatLngToDivPixel(
            new googleNs.maps.LatLng(this.lat, this.lng)
          );
          if (point) {
            this.div.style.left = `${point.x}px`;
            this.div.style.top = `${point.y}px`;
          }
        }

        onRemove() {
          if (this.div && this.div.parentNode) {
            this.div.parentNode.removeChild(this.div);
            this.div = null;
          }
        }
      }

      const currentZoom = map.getZoom() ?? mapZoomLevel;
      const clustered = clusterMapMarkers(markers, currentZoom, selectedUserId);

      clustered.forEach((entry) => {
        if (entry.kind === 'cluster') {
          const clusterOverlay = new HtmlMarkerOverlay(
            entry.latitude,
            entry.longitude,
            renderClusterMarkerHtml(entry.items.length, theme.colors, theme.isDark),
            25,
            () => {
              const bounds = new googleNs.maps.LatLngBounds();
              entry.items.forEach((m) =>
                bounds.extend({ lat: m.location.latitude, lng: m.location.longitude })
              );
              map.fitBounds(bounds, {
                top: 112,
                right: 52,
                bottom: Math.max(96, Math.round(bottomPaddingRef.current + 16)),
                left: 52,
              });
            }
          );
          clusterOverlay.setMap(map);
          overlaysRef.current.push(clusterOverlay);
          return;
        }

        const item = entry.item;
        if (
          googleNs.maps.Polyline &&
          item.isSpiderfied &&
          item.spiderAnchorLatitude != null &&
          item.spiderAnchorLongitude != null
        ) {
          const leg = new googleNs.maps.Polyline!({
            path: [
              { lat: item.spiderAnchorLatitude, lng: item.spiderAnchorLongitude },
              { lat: item.renderLatitude, lng: item.renderLongitude },
            ],
            strokeColor: mapType === 'satellite' ? '#FFFFFF' : theme.colors.textSecondary,
            strokeOpacity: 0.8,
            strokeWeight: 1.5,
            map,
          });
          googlePolylinesRef.current.push(leg);
        }
        const isSelected = selectedUserId === item.member.userId;
        const targetId = item.member.userId;
        const overlay = new HtmlMarkerOverlay(
          item.renderLatitude,
          item.renderLongitude,
          renderMemberMarkerHtml(item, isSelected, theme.colors, theme.isDark),
          isSelected ? 40 : item.isCurrentUser ? 30 : 20,
          () => onSelectMemberRef.current(targetId)
        );
        overlay.setMap(map);
        overlaysRef.current.push(overlay);
      });

      if (activeDestination) {
        const primaryRoute =
          destinationRoutes.find((r) => r.isSelected !== false) ?? destinationRoutes[0];
        const startPt = primaryRoute?.coordinates?.[0];
        if (startPt) {
          const startOverlay = new HtmlMarkerOverlay(
            startPt.latitude,
            startPt.longitude,
            renderRouteStartMarkerHtml(theme.colors),
            24,
            () => undefined
          );
          startOverlay.setMap(map);
          overlaysRef.current.push(startOverlay);
        }

        const destOverlay = new HtmlMarkerOverlay(
          activeDestination.latitude,
          activeDestination.longitude,
          renderDestinationMarkerHtml(activeDestination.name, theme.colors),
          35,
          () => onPressDestination?.(activeDestination)
        );
        destOverlay.setMap(map);
        overlaysRef.current.push(destOverlay);
      }

      return () => {
        overlaysRef.current.forEach((ov) => ov.setMap(null));
        overlaysRef.current = [];
        googlePolylinesRef.current.forEach((pl) => pl.setMap(null));
        googlePolylinesRef.current = [];
      };
    }, [
      activeDestination,
      currentUserLocation,
      destinationRoutes,
      mapType,
      mapZoomLevel,
      markers,
      onPressDestination,
      sdkStatus,
      selectedUserId,
      theme.colors,
      theme.isDark,
    ]);

    useImperativeHandle(ref, () => ({
      zoomIn: () => {
        if (isFallbackForced) {
          fallbackRef.current?.zoomIn();
          return;
        }
        if (sdkStatus === 'READY' && mapInstanceRef.current) {
          const z = mapInstanceRef.current.getZoom() ?? 16;
          mapInstanceRef.current.setZoom(Math.min(MAX_MAP_ZOOM, z + 1));
          return;
        }
        if (leafletMapRef.current) {
          const z = leafletMapRef.current.getZoom();
          leafletMapRef.current.setZoom(Math.min(MAX_MAP_ZOOM, z + 1));
        }
      },
      zoomOut: () => {
        if (isFallbackForced) {
          fallbackRef.current?.zoomOut();
          return;
        }
        if (sdkStatus === 'READY' && mapInstanceRef.current) {
          const z = mapInstanceRef.current.getZoom() ?? 16;
          mapInstanceRef.current.setZoom(Math.max(MIN_MAP_ZOOM, z - 1));
          return;
        }
        if (leafletMapRef.current) {
          const z = leafletMapRef.current.getZoom();
          leafletMapRef.current.setZoom(Math.max(MIN_MAP_ZOOM, z - 1));
        }
      },
      recenterToUser: (overrideLocation) => {
        if (isFallbackForced) {
          fallbackRef.current?.recenterToUser(overrideLocation);
          return;
        }
        const targetLoc = overrideLocation ?? currentUserLocationRef.current;
        if (!targetLoc) return;
        if (sdkStatus === 'READY' && mapInstanceRef.current) {
          mapInstanceRef.current.panTo({
            lat: targetLoc.latitude,
            lng: targetLoc.longitude,
          });
          mapInstanceRef.current.setZoom(17);
          return;
        }
        leafletMapRef.current?.setView(
          [targetLoc.latitude, targetLoc.longitude],
          17,
          { animate: true }
        );
      },
      fitAllMembers: fitAllMembersInternal,
      focusOnLocation: (latitude, longitude) => {
        if (isFallbackForced) {
          fallbackRef.current?.focusOnLocation(latitude, longitude);
          return;
        }
        if (sdkStatus === 'READY' && mapInstanceRef.current) {
          mapInstanceRef.current.panTo({ lat: latitude, lng: longitude });
          const z = mapInstanceRef.current.getZoom() ?? 16;
          mapInstanceRef.current.setZoom(Math.min(MAX_MAP_ZOOM, Math.max(z, 17)));
          return;
        }
        if (leafletMapRef.current) {
          leafletMapRef.current.setView(
            [latitude, longitude],
            Math.min(MAX_MAP_ZOOM, Math.max(leafletMapRef.current.getZoom(), 17)),
            { animate: true }
          );
        }
      },
      resetNorth: () => {
        if (isFallbackForced) {
          fallbackRef.current?.resetNorth();
          return;
        }
        // Web MapView/Leaflet keeps north-up bearing by default; notify listeners cleanly
      },
      followLocation: (latitude, longitude, bearing, options) => {
        if (isFallbackForced) {
          fallbackRef.current?.focusOnLocation(latitude, longitude);
          return;
        }
        let targetCenter = { lat: latitude, lng: longitude };
        if (
          options?.isNavigation !== false &&
          typeof bearing === 'number' &&
          Number.isFinite(bearing)
        ) {
          const rad = (bearing * Math.PI) / 180;
          const metersAhead = 75;
          const dLat = (metersAhead * Math.cos(rad)) / 111320;
          const dLng =
            (metersAhead * Math.sin(rad)) /
            (111320 * Math.max(0.2, Math.cos((latitude * Math.PI) / 180)));
          targetCenter = {
            lat: latitude + dLat,
            lng: longitude + dLng,
          };
        }
        if (sdkStatus === 'READY' && mapInstanceRef.current) {
          mapInstanceRef.current.panTo(targetCenter);
          mapInstanceRef.current.setZoom(Math.min(MAX_MAP_ZOOM, options?.zoom ?? 17));
          return;
        }
        leafletMapRef.current?.setView(
          [targetCenter.lat, targetCenter.lng],
          options?.zoom ?? 17,
          { animate: true }
        );
      },
    }));

    if (isFallbackForced) {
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
        />
      );
    }

    return (
      <View style={styles.container} onLayout={handleContainerLayout}>
        {sdkStatus === 'READY' || sdkStatus === 'LOADING' ? (
          React.createElement('div', {
            ref: mapHostRef,
            style: {
              width: '100%',
              height: '100%',
              backgroundColor:
                mapType === 'satellite'
                  ? '#1E2421'
                  : theme.isDark
                  ? '#151E19'
                  : '#F3F1EA',
            },
          })
        ) : (
          React.createElement('div', {
            ref: leafletHostRef,
            'data-testid': 'leaflet-web-map',
            style: {
              width: '100%',
              height: '100%',
              backgroundColor:
                mapType === 'satellite'
                  ? '#1E2421'
                  : theme.isDark
                  ? '#151E19'
                  : '#F3F1EA',
            },
          })
        )}

        {tileNetworkWarning ? (
          <View style={[styles.tileWarningPill, theme.shadows.card]} pointerEvents="none">
            <Ionicons
              name="cloud-offline-outline"
              size={14}
              color={theme.colors.warning}
            />
            <Text style={styles.tileWarningText}>
              Map tiles temporarily unavailable — check internet connection
            </Text>
          </View>
        ) : null}
      </View>
    );
  }
);

InteractiveMap.displayName = 'InteractiveMap';

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.colors.backgroundPrimary,
      position: 'relative',
    },
    tileWarningPill: {
      position: 'absolute',
      alignSelf: 'center',
      bottom: 102,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: theme.colors.backgroundGlass,
      borderWidth: 1,
      borderColor: theme.colors.borderStrong,
      borderRadius: radius.full,
      paddingHorizontal: spacing.sm + 4,
      paddingVertical: 6,
      zIndex: 45,
    },
    tileWarningText: {
      color: theme.colors.textPrimary,
      fontSize: 11,
      fontWeight: '700',
    },
  });
