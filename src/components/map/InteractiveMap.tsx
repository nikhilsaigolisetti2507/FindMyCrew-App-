import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { StyleSheet, View } from 'react-native';
import { LIGHT_MAP_STYLE, colors } from '../../theme';
import { InteractiveMapHandle, InteractiveMapProps } from './InteractiveMap.types';
import { InteractiveMapCanvas } from './InteractiveMapCanvas';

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
      fitBounds: (bounds: unknown, padding?: number) => void;
      setMapTypeId: (mapTypeId: 'satellite' | 'roadmap') => void;
      setOptions: (opts: Record<string, unknown>) => void;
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
    OverlayView: new () => {
      setMap: (map: unknown) => void;
      getPanes: () => { overlayMouseTarget?: { appendChild: (n: unknown) => void } } | null;
      getProjection: () => {
        fromLatLngToDivPixel: (latLng: unknown) => { x: number; y: number } | null;
      } | null;
    };
  };
}

let googleMapsLoaderPromise: Promise<GoogleMapsNamespace> | null = null;

function getGoogleMapsWebApiKey(): string {
  return (
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY?.trim() ||
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ||
    ''
  );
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
 * Web Google Maps component supporting Satellite View (default, t=k / 'satellite')
 * and Normal Street View (t=m / 'roadmap').
 */
export const InteractiveMap = forwardRef<InteractiveMapHandle, InteractiveMapProps>(
  (
    {
      markers,
      currentUserLocation,
      selectedUserId,
      mapType = 'satellite',
      onSelectMember,
      isFallbackForced = false,
      onMapModeNote,
    },
    ref
  ) => {
    const apiKey = getGoogleMapsWebApiKey();
    const fallbackRef = useRef<InteractiveMapHandle>(null);
    const mapHostRef = useRef<unknown>(null);
    const googleRef = useRef<GoogleMapsNamespace | null>(null);
    const mapInstanceRef = useRef<InstanceType<GoogleMapsNamespace['maps']['Map']> | null>(null);
    const circleRef = useRef<InstanceType<GoogleMapsNamespace['maps']['Circle']> | null>(null);
    const overlaysRef = useRef<Array<{ setMap: (m: unknown) => void }>>([]);
    const hasCenteredRealGpsRef = useRef(false);

    const [sdkStatus, setSdkStatus] = useState<GoogleMapsSdkStatus>(
      apiKey ? 'LOADING' : 'NO_KEY'
    );
    const [embedState, setEmbedState] = useState<{
      lat: number | null;
      lng: number | null;
      zoom: number;
    }>({
      lat: currentUserLocation?.latitude ?? null,
      lng: currentUserLocation?.longitude ?? null,
      zoom: currentUserLocation ? 17 : 2,
    });

    useEffect(() => {
      if (isFallbackForced) return;
      if (!apiKey) {
        setSdkStatus('NO_KEY');
        onMapModeNote?.('GOOGLE_MAPS_EMBED_WEB');
        return;
      }

      let cancelled = false;
      setSdkStatus('LOADING');
      loadGoogleMapsSdk(apiKey)
        .then((googleNs) => {
          if (cancelled || !mapHostRef.current) return;
          googleRef.current = googleNs;

          const initialLat = currentUserLocation?.latitude ?? 20;
          const initialLng = currentUserLocation?.longitude ?? 0;
          const initialZoom = currentUserLocation ? 17 : 2;

          if (!mapInstanceRef.current) {
            mapInstanceRef.current = new googleNs.maps.Map(mapHostRef.current, {
              center: { lat: initialLat, lng: initialLng },
              zoom: initialZoom,
              mapTypeId: mapType === 'satellite' ? 'satellite' : 'roadmap',
              styles: mapType === 'standard' ? LIGHT_MAP_STYLE : undefined,
              disableDefaultUI: true,
              gestureHandling: 'greedy',
              clickableIcons: false,
            });
          }

          setSdkStatus('READY');
          onMapModeNote?.('GOOGLE_MAPS_JS_WEB');
        })
        .catch(() => {
          if (cancelled) return;
          setSdkStatus('ERROR');
          onMapModeNote?.('GOOGLE_MAPS_EMBED_WEB');
        });

      return () => {
        cancelled = true;
      };
    }, [apiKey, isFallbackForced]);

    // Sync Satellite / Normal View transitions smoothly on mounted Google Maps JS instance.
    useEffect(() => {
      if (sdkStatus !== 'READY' || !mapInstanceRef.current) return;
      mapInstanceRef.current.setMapTypeId(
        mapType === 'satellite' ? 'satellite' : 'roadmap'
      );
      mapInstanceRef.current.setOptions({
        styles: mapType === 'standard' ? LIGHT_MAP_STYLE : null,
      });
    }, [mapType, sdkStatus]);

    // Auto-center only on first valid non-stale GPS lock.
    useEffect(() => {
      if (
        currentUserLocation &&
        !currentUserLocation.isSample &&
        !hasCenteredRealGpsRef.current
      ) {
        hasCenteredRealGpsRef.current = true;
        setEmbedState({
          lat: currentUserLocation.latitude,
          lng: currentUserLocation.longitude,
          zoom: 17,
        });
        if (mapInstanceRef.current) {
          mapInstanceRef.current.panTo({
            lat: currentUserLocation.latitude,
            lng: currentUserLocation.longitude,
          });
          mapInstanceRef.current.setZoom(17);
        }
      } else if (
        currentUserLocation &&
        !currentUserLocation.isSample &&
        embedState.lat === null
      ) {
        setEmbedState({
          lat: currentUserLocation.latitude,
          lng: currentUserLocation.longitude,
          zoom: 17,
        });
      }
    }, [currentUserLocation, embedState.lat]);

    // Update accuracy circle and markers cleanly when coordinates or selection change.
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
          mapType === 'satellite' ? '#FFFFFF' : colors.accentPrimary;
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
            fillColor: colors.accentPrimary,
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

      markers.forEach((item) => {
        const isSelected = selectedUserId === item.member.userId;
        const circleBg = item.isCurrentUser
          ? colors.accentSecondary
          : item.member.markerColor;
        const borderCol = isSelected ? colors.textPrimary : colors.white;
        const dotCol = item.isCurrentUser
          ? colors.success
          : item.member.isSharingLocation
          ? colors.success
          : colors.warning;
        const label = item.isCurrentUser
          ? 'You (GPS)'
          : item.member.user.fullName.split(' ')[0];

        const html = `
          <div style="display:flex;flex-direction:column;align-items:center;font-family:system-ui,-apple-system,sans-serif;">
            <div style="padding:5px;border-radius:999px;border:1.5px solid ${isSelected ? colors.accentSecondary : colors.accentPrimary};background:rgba(120,149,121,0.22);">
              <div style="position:relative;width:42px;height:42px;border-radius:999px;background:${circleBg};border:2.5px solid ${borderCol};display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:13px;box-shadow:0 4px 12px rgba(41,43,40,0.18);">
                ${item.member.user.avatarInitials}
                <span style="position:absolute;top:-2px;right:-2px;width:11px;height:11px;border-radius:999px;background:${dotCol};border:2px solid #fff;"></span>
              </div>
            </div>
            <div style="margin-top:4px;background:${isSelected ? colors.accentSoft : colors.backgroundSecondary};border:1px solid ${item.isCurrentUser || isSelected ? colors.accentPrimary : colors.borderSubtle};border-radius:999px;padding:2px 8px;font-size:11px;font-weight:700;color:${isSelected ? colors.onPrimarySoft : colors.textPrimary};white-space:nowrap;box-shadow:0 2px 6px rgba(41,43,40,0.08);">
              ${label}
            </div>
          </div>
        `;

        const overlay = new HtmlMarkerOverlay(
          item.location.latitude,
          item.location.longitude,
          html,
          isSelected ? 40 : item.isCurrentUser ? 30 : 20,
          () => onSelectMember(item.member.userId)
        );
        overlay.setMap(map);
        overlaysRef.current.push(overlay);
      });

      return () => {
        overlaysRef.current.forEach((ov) => ov.setMap(null));
        overlaysRef.current = [];
      };
    }, [
      currentUserLocation,
      mapType,
      markers,
      onSelectMember,
      sdkStatus,
      selectedUserId,
    ]);

    useImperativeHandle(ref, () => ({
      zoomIn: () => {
        if (isFallbackForced) {
          fallbackRef.current?.zoomIn();
          return;
        }
        if (sdkStatus === 'READY' && mapInstanceRef.current) {
          const z = mapInstanceRef.current.getZoom() ?? 16;
          mapInstanceRef.current.setZoom(Math.min(21, z + 1));
          return;
        }
        setEmbedState((prev) => ({ ...prev, zoom: Math.min(21, prev.zoom + 1) }));
      },
      zoomOut: () => {
        if (isFallbackForced) {
          fallbackRef.current?.zoomOut();
          return;
        }
        if (sdkStatus === 'READY' && mapInstanceRef.current) {
          const z = mapInstanceRef.current.getZoom() ?? 16;
          mapInstanceRef.current.setZoom(Math.max(2, z - 1));
          return;
        }
        setEmbedState((prev) => ({ ...prev, zoom: Math.max(2, prev.zoom - 1) }));
      },
      recenterToUser: (overrideLocation) => {
        if (isFallbackForced) {
          fallbackRef.current?.recenterToUser(overrideLocation);
          return;
        }
        const targetLoc = overrideLocation ?? currentUserLocation;
        if (!targetLoc) return;
        if (sdkStatus === 'READY' && mapInstanceRef.current) {
          mapInstanceRef.current.panTo({
            lat: targetLoc.latitude,
            lng: targetLoc.longitude,
          });
          mapInstanceRef.current.setZoom(17);
          return;
        }
        setEmbedState({
          lat: targetLoc.latitude,
          lng: targetLoc.longitude,
          zoom: 17,
        });
      },
      fitAllMembers: () => {
        if (isFallbackForced) {
          fallbackRef.current?.fitAllMembers();
          return;
        }
        const targets =
          markers.length > 0
            ? markers.map((m) => m.location)
            : currentUserLocation
            ? [currentUserLocation]
            : [];
        if (targets.length === 0) return;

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
          mapInstanceRef.current.fitBounds(bounds, 84);
          return;
        }

        const avgLat =
          targets.reduce((acc, item) => acc + item.latitude, 0) / targets.length;
        const avgLng =
          targets.reduce((acc, item) => acc + item.longitude, 0) / targets.length;
        setEmbedState({
          lat: avgLat,
          lng: avgLng,
          zoom: targets.length === 1 ? 17 : 13,
        });
      },
      focusOnLocation: (latitude, longitude) => {
        if (isFallbackForced) {
          fallbackRef.current?.focusOnLocation(latitude, longitude);
          return;
        }
        if (sdkStatus === 'READY' && mapInstanceRef.current) {
          mapInstanceRef.current.panTo({ lat: latitude, lng: longitude });
          mapInstanceRef.current.setZoom(17);
          return;
        }
        setEmbedState({ lat: latitude, lng: longitude, zoom: 17 });
      },
    }));

    if (isFallbackForced) {
      return (
        <InteractiveMapCanvas
          ref={fallbackRef}
          markers={markers}
          currentUserLocation={currentUserLocation}
          selectedUserId={selectedUserId}
          mapType={mapType}
          onSelectMember={onSelectMember}
        />
      );
    }

    const activeCoord =
      embedState.lat !== null && embedState.lng !== null
        ? { lat: embedState.lat, lng: embedState.lng }
        : currentUserLocation
        ? { lat: currentUserLocation.latitude, lng: currentUserLocation.longitude }
        : null;
    const activeZoom =
      embedState.lat === null && currentUserLocation ? 17 : embedState.zoom;

    // t=k renders Google Maps Satellite View; t=m renders Normal Street Map View.
    const embedLayer = mapType === 'satellite' ? 'k' : 'm';
    const embedUrl = activeCoord
      ? `https://maps.google.com/maps?q=${activeCoord.lat},${activeCoord.lng}&z=${activeZoom}&t=${embedLayer}&hl=en&output=embed`
      : `https://maps.google.com/maps?ll=20,0&z=2&t=${embedLayer}&hl=en&output=embed`;

    return (
      <View style={styles.container}>
        {sdkStatus === 'READY' || sdkStatus === 'LOADING' ? (
          React.createElement('div', {
            ref: mapHostRef,
            style: {
              width: '100%',
              height: '100%',
              backgroundColor:
                mapType === 'satellite' ? '#1E2421' : '#F3F1EA',
            },
          })
        ) : (
          <View style={styles.embedWrap}>
            {React.createElement('iframe', {
              key: embedUrl,
              src: embedUrl,
              title:
                mapType === 'satellite'
                  ? 'FindMyCrew Google Satellite Map'
                  : 'FindMyCrew Google Normal Map',
              loading: 'lazy',
              referrerPolicy: 'no-referrer-when-downgrade',
              style: {
                width: '100%',
                height: '100%',
                border: 0,
              },
            })}
          </View>
        )}
      </View>
    );
  }
);

InteractiveMap.displayName = 'InteractiveMap';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.backgroundPrimary,
  },
  embedWrap: {
    flex: 1,
  },
});
