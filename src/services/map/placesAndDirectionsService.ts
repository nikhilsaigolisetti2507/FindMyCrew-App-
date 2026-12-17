import { Platform } from 'react-native';
import { LatLngPoint, NavigationStep, TravelMode } from '../../types';
import { apiRequest } from '../api/httpClient';

const inFlightRouteRequests = new Map<string, Promise<RoadDirectionsResponse>>();

function buildRoadRouteCacheKey(
  origin: LatLngPoint,
  destination: LatLngPoint,
  mode: TravelMode
): string {
  return `${mode}:${origin.latitude.toFixed(4)},${origin.longitude.toFixed(
    4
  )}:${destination.latitude.toFixed(4)},${destination.longitude.toFixed(4)}`;
}

export function clearRoadRouteCache(): void {
  inFlightRouteRequests.clear();
}

export const ALTERNATIVE_ROUTE_COLORS = [
  '#2979FF',
  '#FF6D00',
  '#D500F9',
  '#00B8D4',
] as const;

export interface PlaceSearchSuggestion {
  id: string;
  name: string;
  address: string;
  placeId?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  source: 'google' | 'nominatim' | 'photon';
}

export interface ResolvedDestinationPlace {
  name: string;
  address: string;
  placeId: string | null;
  latitude: number;
  longitude: number;
  source: 'google' | 'nominatim' | 'photon';
}

export interface RouteDirectionOption {
  routeId: string;
  routeIndex: number;
  summary: string;
  mode: TravelMode;
  coordinates: LatLngPoint[];
  steps?: NavigationStep[];
  distanceMeters: number;
  durationSeconds: number;
  color: string;
  selected: boolean;
  source: 'google' | 'osrm';
}

export interface RoadDirectionsResponse {
  mode: TravelMode;
  source: 'google' | 'osrm';
  routes: RouteDirectionOption[];
}

export type RouteDirectionResult = RouteDirectionOption;

function getGoogleMapsKey(): string | undefined {
  const key = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim();
  return key ? key : undefined;
}

export function haversineDistanceMeters(a: LatLngPoint, b: LatLngPoint): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

export function decodeGooglePolyline(encoded: string): LatLngPoint[] {
  const points: LatLngPoint[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let byte = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    result = 0;
    shift = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    points.push({
      latitude: lat / 1e5,
      longitude: lng / 1e5,
    });
  }
  return points;
}

export function formatRouteDistance(distanceMeters: number): string {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return '0 m';
  if (distanceMeters < 1000) {
    return `${Math.round(distanceMeters)} m`;
  }
  const km = distanceMeters / 1000;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

export function formatRouteEta(durationSeconds: number): string {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return '1 min';
  const mins = Math.max(1, Math.round(durationSeconds / 60));
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hours}h ${rem}m` : `${hours}h`;
}

async function fetchWithSearchTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 7000
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = options.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function searchDestinationPlaces(
  query: string,
  proximity?: LatLngPoint | null,
  signal?: AbortSignal
): Promise<PlaceSearchSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }

  let failureMessage: string | null = null;

  // 1. Authenticated FindMyCrew backend proxy (uses server Google key or compliant OSM headers + Photon fallback)
  try {
    if (signal?.aborted) {
      throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
    }
    const locParams = proximity
      ? `&lat=${encodeURIComponent(String(proximity.latitude))}&lng=${encodeURIComponent(
          String(proximity.longitude)
        )}`
      : '';
    const proxyRes = await apiRequest<{
      query?: string;
      source?: string;
      results?: Array<{
        id?: string;
        placeId?: string;
        name?: string;
        address?: string;
        latitude?: number;
        longitude?: number;
        source?: string;
      }>;
    }>(`/places/search?q=${encodeURIComponent(trimmed)}${locParams}`, {
      method: 'GET',
      authenticated: true,
      timeoutMs: 7500,
    });
    if (signal?.aborted) {
      throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
    }
    if (Array.isArray(proxyRes?.results)) {
      const normalized = proxyRes.results
        .filter(
          (item) =>
            typeof item?.latitude === 'number' &&
            typeof item?.longitude === 'number' &&
            Number.isFinite(item.latitude) &&
            Number.isFinite(item.longitude)
        )
        .map((item, idx) => ({
          id: item.id || `proxy-${idx}`,
          placeId: item.placeId ?? item.id ?? null,
          name: item.name?.trim() || 'Shared Destination',
          address: item.address?.trim() || item.name?.trim() || 'Selected destination',
          latitude: Number(item.latitude),
          longitude: Number(item.longitude),
          source: (item.source === 'google'
            ? 'google'
            : item.source === 'photon'
            ? 'photon'
            : 'nominatim') as 'google' | 'nominatim' | 'photon',
        }));
      if (normalized.length > 0 || proxyRes.results.length === 0) {
        return normalized;
      }
    }
  } catch (err) {
    const maybe = err as {
      name?: string;
      status?: number;
      code?: string;
      errorType?: string;
      message?: string;
    };
    if (maybe?.name === 'AbortError') {
      throw err;
    }
    if (
      maybe?.status === 429 ||
      maybe?.errorType === 'RATE_LIMIT_EXCEEDED' ||
      maybe?.code === 'PLACE_SEARCH_RATE_LIMITED' ||
      maybe?.code === 'PLACES_RATE_LIMITED'
    ) {
      failureMessage =
        maybe.message || 'Location search rate limit reached. Please wait a few seconds and retry.';
    } else if (
      maybe?.status === 504 ||
      maybe?.errorType === 'TIMEOUT' ||
      maybe?.code === 'PLACE_SEARCH_TIMEOUT' ||
      maybe?.code === 'PLACES_TIMEOUT'
    ) {
      failureMessage =
        maybe.message || 'Location search timed out. Check internet connectivity and retry.';
    } else if (maybe?.code === 'PLACE_SEARCH_KEY_ERROR') {
      failureMessage =
        maybe.message || 'Google Places key rejected or quota exceeded. Switching to backup map directory.';
    }
    // Otherwise fall through to direct native/client providers (also preserves offline/mocked tests)
  }

  const googleKey = getGoogleMapsKey();
  // 2. Direct Google Places Autocomplete REST on native when configured
  if (googleKey && Platform.OS !== 'web') {
    try {
      const locationBias = proximity
        ? `&location=${proximity.latitude},${proximity.longitude}&radius=50000`
        : '';
      const url = `https://maps.googleapis.com/maps/api/place/autocomplete/json?input=${encodeURIComponent(
        trimmed
      )}${locationBias}&key=${encodeURIComponent(googleKey)}`;
      const res = await fetchWithSearchTimeout(url, { signal }, 7000);
      if (res.ok) {
        const json = (await res.json()) as {
          status?: string;
          error_message?: string;
          predictions?: Array<{
            place_id: string;
            description: string;
            structured_formatting?: {
              main_text?: string;
              secondary_text?: string;
            };
          }>;
        };
        if (json.status === 'OK' && Array.isArray(json.predictions)) {
          return json.predictions.slice(0, 7).map((p) => ({
            id: p.place_id,
            placeId: p.place_id,
            name:
              p.structured_formatting?.main_text?.trim() ||
              p.description.split(',')[0].trim(),
            address:
              p.structured_formatting?.secondary_text?.trim() || p.description,
            latitude: null,
            longitude: null,
            source: 'google',
          }));
        }
        if (json.status === 'OVER_QUERY_LIMIT') {
          failureMessage = 'Google Places quota exceeded. Switching to backup search provider.';
        } else if (json.status === 'REQUEST_DENIED') {
          failureMessage =
            'Google Places API key denied or Places API disabled. Using backup search provider.';
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' && signal?.aborted) {
        throw err;
      }
      // Fallback to Nominatim / Photon below
    }
  }

  // 3. OpenStreetMap Nominatim with compliant User-Agent & timeout
  const viewbox = proximity
    ? `&viewbox=${(proximity.longitude - 0.8).toFixed(4)},${(
        proximity.latitude + 0.8
      ).toFixed(4)},${(proximity.longitude + 0.8).toFixed(4)},${(
        proximity.latitude - 0.8
      ).toFixed(4)}`
    : '';
  const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=7${viewbox}&q=${encodeURIComponent(
    trimmed
  )}`;

  try {
    const nomRes = await fetchWithSearchTimeout(
      nomUrl,
      {
        signal,
        headers: {
          Accept: 'application/json',
          'Accept-Language': 'en',
          'User-Agent': 'FindMyCrew/1.0 (https://findmycrew.app)',
        },
      },
      7000
    );
    if (nomRes.ok) {
      const items = (await nomRes.json()) as Array<{
        place_id: number | string;
        osm_id?: number | string;
        display_name?: string;
        name?: string;
        lat?: string;
        lon?: string;
      }>;

      if (!Array.isArray(items)) {
        return [];
      }

      return items
        .map((item) => {
          const lat = Number(item.lat);
          const lon = Number(item.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
            return null;
          }
          const displayName = item.display_name?.trim() || 'Shared Destination';
          const primaryName =
            item.name?.trim() || displayName.split(',')[0]?.trim() || displayName;
          return {
            id: `nom-${item.place_id}`,
            placeId: String(item.osm_id ?? item.place_id),
            name: primaryName,
            address: displayName,
            latitude: lat,
            longitude: lon,
            source: 'nominatim' as const,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
    }

    if (nomRes.status === 429) {
      failureMessage =
        'Location search rate limit reached. Retrying with backup map directory.';
    } else if (nomRes.status === 401 || nomRes.status === 403) {
      failureMessage =
        'Location directory blocked direct lookup (HTTP ' + nomRes.status + ').';
    } else {
      failureMessage =
        'Nominatim location search returned HTTP ' + nomRes.status + '.';
    }
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      if (signal?.aborted) {
        throw err;
      }
      failureMessage = 'Nominatim search timed out. Trying backup search provider.';
    } else if (!failureMessage) {
      failureMessage =
        'Unable to reach Nominatim search service. Trying backup search provider.';
    }
  }

  // 4. Photon Komoot OpenStreetMap fallback
  const photonBias = proximity
    ? `&lat=${encodeURIComponent(proximity.latitude.toFixed(5))}&lon=${encodeURIComponent(
        proximity.longitude.toFixed(5)
      )}`
    : '';
  const photonUrl = `https://photon.komoot.io/api/?limit=7${photonBias}&q=${encodeURIComponent(
    trimmed
  )}`;
  try {
    const photonRes = await fetchWithSearchTimeout(
      photonUrl,
      {
        signal,
        headers: {
          Accept: 'application/json',
          'Accept-Language': 'en',
          'User-Agent': 'FindMyCrew/1.0 (https://findmycrew.app)',
        },
      },
      7000
    );
    if (photonRes.ok) {
      const geoJson = (await photonRes.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: {
            osm_id?: number | string;
            name?: string;
            street?: string;
            housenumber?: string;
            city?: string;
            state?: string;
            country?: string;
          };
        }>;
      };
      const features = Array.isArray(geoJson?.features) ? geoJson.features : [];
      return features
        .map((feature, idx) => {
          const coords = feature?.geometry?.coordinates;
          if (!Array.isArray(coords) || coords.length < 2) return null;
          const lon = Number(coords[0]);
          const lat = Number(coords[1]);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
          const props = feature.properties ?? {};
          const name =
            props.name?.trim() ||
            [props.housenumber, props.street].filter(Boolean).join(' ').trim() ||
            props.city?.trim() ||
            'Shared Destination';
          const address =
            [props.name, props.street, props.city, props.state, props.country]
              .filter((v): v is string => Boolean(v && v.trim()))
              .join(', ') || name;
          return {
            id: `photon-${props.osm_id ?? idx}`,
            placeId: String(props.osm_id ?? `photon-${idx}`),
            name,
            address,
            latitude: lat,
            longitude: lon,
            source: 'photon' as const,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
    }

    if (photonRes.status === 429) {
      throw new Error(
        'Location search rate limit reached across providers. Please wait a few seconds and retry.'
      );
    }
    throw new Error(
      failureMessage ||
        `Location search providers returned HTTP ${photonRes.status}. Check connectivity and retry.`
    );
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      if (signal?.aborted) throw err;
      throw new Error(
        'Location search timed out. Check your internet connection and tap Retry.'
      );
    }
    throw err instanceof Error
      ? err
      : new Error(
          failureMessage ||
            'Unable to reach location search providers. Check connectivity and tap Retry.'
        );
  }
}

export async function resolvePlaceSelection(
  suggestion: PlaceSearchSuggestion
): Promise<ResolvedDestinationPlace> {
  if (
    typeof suggestion.latitude === 'number' &&
    typeof suggestion.longitude === 'number' &&
    Number.isFinite(suggestion.latitude) &&
    Number.isFinite(suggestion.longitude)
  ) {
    return {
      name: suggestion.name,
      address: suggestion.address,
      placeId: suggestion.placeId ?? null,
      latitude: suggestion.latitude,
      longitude: suggestion.longitude,
      source: suggestion.source,
    };
  }

  const googleKey = getGoogleMapsKey();
  if (suggestion.source === 'google' && suggestion.placeId && googleKey) {
    const url = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${encodeURIComponent(
      suggestion.placeId
    )}&fields=name,formatted_address,geometry&key=${encodeURIComponent(
      googleKey
    )}`;
    const res = await fetch(url);
    if (res.ok) {
      const json = (await res.json()) as {
        status?: string;
        result?: {
          name?: string;
          formatted_address?: string;
          geometry?: { location?: { lat?: number; lng?: number } };
        };
      };
      const loc = json.result?.geometry?.location;
      if (
        json.status === 'OK' &&
        typeof loc?.lat === 'number' &&
        typeof loc?.lng === 'number'
      ) {
        return {
          name: json.result?.name?.trim() || suggestion.name,
          address:
            json.result?.formatted_address?.trim() || suggestion.address,
          placeId: suggestion.placeId,
          latitude: loc.lat,
          longitude: loc.lng,
          source: 'google',
        };
      }
    }
  }

  throw new Error('Could not resolve coordinates for selected destination.');
}

function assertValidCoordinatePoint(point: LatLngPoint, label: string): void {
  if (
    !point ||
    typeof point.latitude !== 'number' ||
    typeof point.longitude !== 'number' ||
    !Number.isFinite(point.latitude) ||
    !Number.isFinite(point.longitude) ||
    point.latitude < -90 ||
    point.latitude > 90 ||
    point.longitude < -180 ||
    point.longitude > 180
  ) {
    throw new Error(`Invalid ${label} GPS coordinates.`);
  }
}

function createRoutingAbortError(): Error {
  const err = new Error('Route calculation cancelled.');
  err.name = 'AbortError';
  return err;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createRoutingAbortError();
  }
}

function stripHtmlTags(raw?: string): string {
  return (raw || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatOsrmStepInstruction(
  type?: string,
  modifier?: string,
  streetName?: string,
  exitNumber?: number
): string {
  const t = (type || '').toLowerCase();
  const m = (modifier || '').toLowerCase();
  const street = streetName?.trim() || '';
  const onto = street ? ` onto ${street}` : '';

  if (t === 'arrive') return street ? `Arrive at ${street}` : 'Arrive at destination';
  if (t === 'depart') return street ? `Head out on ${street}` : 'Start on route';
  if (t === 'roundabout' || t === 'rotary') {
    return typeof exitNumber === 'number' && exitNumber > 0
      ? `At roundabout, take exit ${exitNumber}${onto}`
      : `Enter roundabout${onto}`;
  }
  if (t === 'fork') {
    if (m.includes('left')) return `Keep left at fork${onto}`;
    if (m.includes('right')) return `Keep right at fork${onto}`;
  }
  if (m.includes('uturn')) return `Make a U-turn${onto}`;
  if (m.includes('sharp left')) return `Turn sharp left${onto}`;
  if (m.includes('sharp right')) return `Turn sharp right${onto}`;
  if (m.includes('slight left')) return `Keep slight left${onto}`;
  if (m.includes('slight right')) return `Keep slight right${onto}`;
  if (m.includes('left')) return `Turn left${onto}`;
  if (m.includes('right')) return `Turn right${onto}`;
  return street ? `Continue onto ${street}` : 'Continue straight';
}

function buildOsrmFallbackUrls(
  origin: LatLngPoint,
  destination: LatLngPoint,
  mode: TravelMode
): string[] {
  const coords = `${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}?overview=full&alternatives=3&geometries=geojson&steps=true`;
  if (mode === 'walking') {
    return [
      `https://routing.openstreetmap.de/routed-foot/route/v1/driving/${coords}`,
      `https://router.project-osrm.org/route/v1/foot/${coords}`,
    ];
  }
  if (mode === 'bicycling') {
    return [
      `https://routing.openstreetmap.de/routed-bike/route/v1/driving/${coords}`,
      `https://router.project-osrm.org/route/v1/bike/${coords}`,
    ];
  }
  return [
    `https://router.project-osrm.org/route/v1/driving/${coords}`,
    `https://routing.openstreetmap.de/routed-car/route/v1/driving/${coords}`,
  ];
}

export async function fetchRoadRoutesToDestination(
  origin: LatLngPoint,
  destination: LatLngPoint,
  mode: TravelMode = 'driving',
  signal?: AbortSignal,
  bypassCache = false
): Promise<RoadDirectionsResponse> {
  throwIfAborted(signal);
  assertValidCoordinatePoint(origin, 'origin');
  assertValidCoordinatePoint(destination, 'destination');

  const routeKey = buildRoadRouteCacheKey(origin, destination, mode);
  if (!bypassCache && !signal) {
    const existingFlight = inFlightRouteRequests.get(routeKey);
    if (existingFlight) {
      return existingFlight;
    }
  }

  const trackFlight = !bypassCache && !signal;
  let workPromise!: Promise<RoadDirectionsResponse>;
  workPromise = (async (): Promise<RoadDirectionsResponse> => {
    try {
      // 1. Prefer backend Spring Boot Directions proxy (avoids Web CORS, prefers Google Directions API when key configured)
      try {
      const query =
        `/directions?originLat=${encodeURIComponent(String(origin.latitude))}` +
        `&originLng=${encodeURIComponent(String(origin.longitude))}` +
        `&destLat=${encodeURIComponent(String(destination.latitude))}` +
        `&destLng=${encodeURIComponent(String(destination.longitude))}` +
        `&mode=${encodeURIComponent(mode)}`;
      const backendRes = await apiRequest<{
        mode?: string;
        source?: string;
        routes?: Array<{
          routeId?: string;
          routeIndex?: number;
          summary?: string;
          source?: string;
          mode?: string;
          distanceMeters?: number;
          durationSeconds?: number;
          color?: string;
          selected?: boolean;
          coordinates?: Array<{ latitude?: number; longitude?: number }>;
          steps?: Array<Partial<NavigationStep>>;
        }>;
      }>(query, {
        method: 'GET',
        authenticated: true,
        timeoutMs: 16000,
      });
    throwIfAborted(signal);

    if (Array.isArray(backendRes?.routes) && backendRes.routes.length > 0) {
      const normalized = backendRes.routes
        .map((r, idx): RouteDirectionOption | null => {
          const coords = (r.coordinates ?? []).filter(
            (pt): pt is LatLngPoint =>
              typeof pt?.latitude === 'number' &&
              typeof pt?.longitude === 'number' &&
              Number.isFinite(pt.latitude) &&
              Number.isFinite(pt.longitude)
          );
          if (coords.length < 2) return null;
          const src: 'google' | 'osrm' =
            r.source === 'google' ? 'google' : 'osrm';
          const normalizedSteps: NavigationStep[] = Array.isArray(r.steps)
            ? r.steps
                .filter(
                  (s) =>
                    typeof s?.startLat === 'number' &&
                    typeof s?.startLng === 'number' &&
                    typeof s?.endLat === 'number' &&
                    typeof s?.endLng === 'number'
                )
                .map((s) => ({
                  instruction: s.instruction?.trim() || 'Continue straight',
                  maneuverType: s.maneuverType || 'continue',
                  maneuverModifier: s.maneuverModifier ?? null,
                  streetName: s.streetName ?? null,
                  distanceMeters: Number(s.distanceMeters ?? 0),
                  durationSeconds: Number(s.durationSeconds ?? 0),
                  startLat: Number(s.startLat),
                  startLng: Number(s.startLng),
                  endLat: Number(s.endLat),
                  endLng: Number(s.endLng),
                }))
            : [];
          return {
            routeId: r.routeId || `${src}-${idx}`,
            routeIndex: typeof r.routeIndex === 'number' ? r.routeIndex : idx,
            summary:
              r.summary?.trim() ||
              (idx === 0 ? 'Primary road route' : `Alternative ${idx}`),
            mode,
            coordinates: coords,
            steps: normalizedSteps,
            distanceMeters: Number(r.distanceMeters ?? 0),
            durationSeconds: Number(r.durationSeconds ?? 0),
            color:
              r.color ||
              ALTERNATIVE_ROUTE_COLORS[idx % ALTERNATIVE_ROUTE_COLORS.length],
            selected: idx === 0,
            source: src,
          };
        })
        .filter((x): x is RouteDirectionOption => x !== null);

      if (normalized.length > 0) {
        return {
          mode,
          source: normalized[0].source,
          routes: normalized,
        };
      }
    }
  } catch (err) {
    throwIfAborted(signal);
    const maybe = err as { errorType?: string; message?: string; name?: string };
    if (maybe?.name === 'AbortError') {
      throw err;
    }
    if (maybe?.errorType === 'ROUTE_UNAVAILABLE') {
      throw new Error(
        maybe.message ||
          'Destination is unreachable by road for the selected travel mode.'
      );
    }
  }

  // 2. Direct Google Directions REST on native if backend unavailable/unauthenticated and key configured
  const googleKey = getGoogleMapsKey();
  if (googleKey && Platform.OS !== 'web') {
    throwIfAborted(signal);
    const url = `https://maps.googleapis.com/maps/api/directions/json?origin=${origin.latitude},${origin.longitude}&destination=${destination.latitude},${destination.longitude}&mode=${encodeURIComponent(
      mode
    )}&alternatives=true&key=${encodeURIComponent(googleKey)}`;
    const res = await fetch(url, signal ? { signal } : undefined);
    throwIfAborted(signal);
    if (res.ok) {
      const json = (await res.json()) as {
        status?: string;
        routes?: Array<{
          summary?: string;
          overview_polyline?: { points?: string };
          legs?: Array<{
            distance?: { value?: number };
            duration?: { value?: number };
            steps?: Array<{
              html_instructions?: string;
              maneuver?: string;
              distance?: { value?: number };
              duration?: { value?: number };
              start_location?: { lat?: number; lng?: number };
              end_location?: { lat?: number; lng?: number };
            }>;
          }>;
        }>;
      };
      if (json.status === 'ZERO_RESULTS' || json.status === 'NOT_FOUND') {
        throw new Error(
          'Destination is unreachable by road for the selected travel mode.'
        );
      }
      if (json.status === 'OK' && Array.isArray(json.routes)) {
        const parsed = json.routes
          .slice(0, 4)
          .map((r, idx): RouteDirectionOption | null => {
            const poly = r.overview_polyline?.points;
            if (!poly) return null;
            const coords = decodeGooglePolyline(poly);
            if (coords.length < 2) return null;
            const totalDist = (r.legs ?? []).reduce(
              (acc, l) => acc + (l.distance?.value ?? 0),
              0
            );
            const totalDur = (r.legs ?? []).reduce(
              (acc, l) => acc + (l.duration?.value ?? 0),
              0
            );
            const gSteps: NavigationStep[] = (r.legs ?? []).flatMap((leg) =>
              (leg.steps ?? [])
                .filter(
                  (s) =>
                    typeof s.start_location?.lat === 'number' &&
                    typeof s.start_location?.lng === 'number' &&
                    typeof s.end_location?.lat === 'number' &&
                    typeof s.end_location?.lng === 'number'
                )
                .map((s) => {
                  const man = (s.maneuver || '').toLowerCase();
                  return {
                    instruction:
                      stripHtmlTags(s.html_instructions) || 'Continue along route',
                    maneuverType: man.includes('roundabout')
                      ? 'roundabout'
                      : man
                      ? 'turn'
                      : 'continue',
                    maneuverModifier: man.replace('turn-', '').replace('-', ' ') || null,
                    streetName: null,
                    distanceMeters: s.distance?.value ?? 0,
                    durationSeconds: s.duration?.value ?? 0,
                    startLat: s.start_location!.lat!,
                    startLng: s.start_location!.lng!,
                    endLat: s.end_location!.lat!,
                    endLng: s.end_location!.lng!,
                  };
                })
            );
            return {
              routeId: `google-${idx}`,
              routeIndex: idx,
              summary:
                r.summary?.trim() ||
                (idx === 0 ? 'Fastest route' : `Alternative ${idx}`),
              mode,
              coordinates: coords,
              steps: gSteps,
              distanceMeters: totalDist,
              durationSeconds: totalDur,
              color: ALTERNATIVE_ROUTE_COLORS[idx % ALTERNATIVE_ROUTE_COLORS.length],
              selected: idx === 0,
              source: 'google',
            };
          })
          .filter((x): x is RouteDirectionOption => x !== null);
        if (parsed.length > 0) {
          return {
            mode,
            source: 'google',
            routes: parsed,
          };
        }
      }
    }
  }

  // 3. Direct OSRM full-geometry road-network fallback (never draws a straight line)
  const osrmUrls = buildOsrmFallbackUrls(origin, destination, mode);
  let sawNoRoute = false;
  let lastNetworkError: Error | null = null;

  for (const url of osrmUrls) {
    throwIfAborted(signal);
    const osrmTimeoutController = new AbortController();
    const onParentAbort = () => osrmTimeoutController.abort();
    if (signal) {
      signal.addEventListener('abort', onParentAbort);
    }
    const osrmTimer = setTimeout(() => osrmTimeoutController.abort(), 15000);
    try {
      const osrmRes = await fetch(url, { signal: osrmTimeoutController.signal });
      throwIfAborted(signal);
      if (!osrmRes.ok) {
        lastNetworkError = new Error('Road routing service is currently unavailable.');
        continue;
      }
      const osrmJson = (await osrmRes.json()) as {
        code?: string;
        routes?: Array<{
          distance?: number;
          duration?: number;
          geometry?: { coordinates?: Array<[number, number]> };
          legs?: Array<{
            steps?: Array<{
              distance?: number;
              duration?: number;
              name?: string;
              maneuver?: {
                type?: string;
                modifier?: string;
                exit?: number;
                location?: [number, number];
              };
            }>;
          }>;
        }>;
      };
      if (osrmJson.code === 'NoRoute' || osrmJson.code === 'NoSegment') {
        sawNoRoute = true;
        continue;
      }
      if (
        osrmJson.code !== 'Ok' ||
        !Array.isArray(osrmJson.routes) ||
        osrmJson.routes.length === 0
      ) {
        continue;
      }

      const osrmParsed = osrmJson.routes
        .slice(0, 4)
        .map((r, idx): RouteDirectionOption | null => {
          const rawCoords = r.geometry?.coordinates;
          if (!Array.isArray(rawCoords) || rawCoords.length < 2) return null;
          const coords = rawCoords.map(([lng, lat]) => ({
            latitude: lat,
            longitude: lng,
          }));
          const rawSteps = (r.legs ?? []).flatMap((l) => l.steps ?? []);
          const steps: NavigationStep[] = rawSteps
            .map((step, sIdx): NavigationStep | null => {
              const loc = step.maneuver?.location;
              if (!loc || loc.length < 2) return null;
              const startLat = loc[1];
              const startLng = loc[0];
              const nextLoc = rawSteps[sIdx + 1]?.maneuver?.location;
              const fallbackEnd = coords[coords.length - 1];
              const endLat = nextLoc && nextLoc.length >= 2 ? nextLoc[1] : fallbackEnd.latitude;
              const endLng = nextLoc && nextLoc.length >= 2 ? nextLoc[0] : fallbackEnd.longitude;
              return {
                instruction: formatOsrmStepInstruction(
                  step.maneuver?.type,
                  step.maneuver?.modifier,
                  step.name,
                  step.maneuver?.exit
                ),
                maneuverType: step.maneuver?.type || 'continue',
                maneuverModifier: step.maneuver?.modifier ?? null,
                streetName: step.name?.trim() || null,
                distanceMeters: step.distance ?? 0,
                durationSeconds: step.duration ?? 0,
                startLat,
                startLng,
                endLat,
                endLng,
              };
            })
            .filter((s): s is NavigationStep => s !== null);
          return {
            routeId: `osrm-${idx}`,
            routeIndex: idx,
            summary: idx === 0 ? 'Primary road route' : `Alternative ${idx}`,
            mode,
            coordinates: coords,
            steps,
            distanceMeters: r.distance ?? 0,
            durationSeconds: r.duration ?? 0,
            color: ALTERNATIVE_ROUTE_COLORS[idx % ALTERNATIVE_ROUTE_COLORS.length],
            selected: idx === 0,
            source: 'osrm',
          };
        })
        .filter((x): x is RouteDirectionOption => x !== null);

      if (osrmParsed.length > 0) {
        return {
          mode,
          source: 'osrm',
          routes: osrmParsed,
        };
      }
    } catch (err) {
      throwIfAborted(signal);
      if ((err as { name?: string })?.name === 'AbortError') {
        lastNetworkError = new Error('Road routing request timed out.');
        continue;
      }
      lastNetworkError =
        err instanceof Error
          ? err
          : new Error('Unable to reach road routing service.');
    } finally {
      clearTimeout(osrmTimer);
      if (signal) {
        signal.removeEventListener('abort', onParentAbort);
      }
    }
  }

      if (sawNoRoute) {
        throw new Error(
          'Destination is unreachable by road for the selected travel mode.'
        );
      }
      throw lastNetworkError ?? new Error('Road routing service is currently unavailable.');
    } finally {
      if (trackFlight && inFlightRouteRequests.get(routeKey) === workPromise) {
        inFlightRouteRequests.delete(routeKey);
      }
    }
  })();

  if (trackFlight) {
    inFlightRouteRequests.set(routeKey, workPromise);
  }

  return workPromise;
}

export async function fetchRouteToDestination(
  origin: LatLngPoint,
  destination: LatLngPoint,
  mode: TravelMode = 'driving'
): Promise<RouteDirectionResult> {
  const response = await fetchRoadRoutesToDestination(origin, destination, mode);
  return response.routes[0];
}
