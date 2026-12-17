import { MapMarkerItem } from './InteractiveMap.types';

export interface PositionedMapMarkerItem extends MapMarkerItem {
  renderLatitude: number;
  renderLongitude: number;
  isSpiderfied?: boolean;
  spiderAnchorLatitude?: number;
  spiderAnchorLongitude?: number;
}

export type MapRenderClusterItem =
  | {
      kind: 'marker';
      id: string;
      item: PositionedMapMarkerItem;
    }
  | {
      kind: 'cluster';
      id: string;
      latitude: number;
      longitude: number;
      items: MapMarkerItem[];
      primaryColor: string;
    };

const CLUSTER_PIXEL_THRESHOLD_LARGE_ROOM = 40;
const CLUSTER_PIXEL_THRESHOLD_HIGH_ZOOM = 18;
const SPIDERFY_PIXEL_THRESHOLD = 30;
const SAME_SPOT_DISTANCE_METERS = 85;

function toMercatorPixel(
  latitude: number,
  longitude: number,
  zoom: number
): { x: number; y: number } {
  const scale = 256 * Math.pow(2, zoom);
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, latitude));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const x = ((longitude + 180) / 360) * scale;
  const y =
    (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function fromMercatorPixel(
  px: number,
  py: number,
  zoom: number
): { latitude: number; longitude: number } {
  const scale = 256 * Math.pow(2, zoom);
  const longitude = (px / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * py) / scale;
  const latitude =
    (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    latitude: Math.max(-85, Math.min(85, latitude)),
    longitude: Math.max(-180, Math.min(180, longitude)),
  };
}

function approxDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * sinLon * sinLon;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

export function longitudeDeltaToZoom(longitudeDelta?: number): number {
  if (!longitudeDelta || !Number.isFinite(longitudeDelta) || longitudeDelta <= 0) {
    return 14;
  }
  const zoom = Math.log2(360 / longitudeDelta);
  return Math.max(1, Math.min(20, zoom));
}

function spiderfyMarkerIndividuals(
  individuals: MapMarkerItem[],
  zoom: number
): PositionedMapMarkerItem[] {
  const visited = new Set<string>();
  const projected = individuals.map((item) => ({
    item,
    pt: toMercatorPixel(item.location.latitude, item.location.longitude, zoom),
  }));

  const positioned: PositionedMapMarkerItem[] = [];

  for (let i = 0; i < projected.length; i += 1) {
    const seed = projected[i];
    if (visited.has(seed.item.member.userId)) continue;
    visited.add(seed.item.member.userId);

    const group: typeof projected = [seed];
    for (let j = i + 1; j < projected.length; j += 1) {
      const other = projected[j];
      if (visited.has(other.item.member.userId)) continue;

      const pxDist = Math.hypot(seed.pt.x - other.pt.x, seed.pt.y - other.pt.y);
      const geoMeters = approxDistanceMeters(
        seed.item.location.latitude,
        seed.item.location.longitude,
        other.item.location.latitude,
        other.item.location.longitude
      );

      // Spread ONLY when markers visually overlap at street/detail zoom OR share virtually identical physical GPS coords
      const shouldSpread =
        geoMeters <= SAME_SPOT_DISTANCE_METERS ||
        (zoom >= 15 && pxDist <= SPIDERFY_PIXEL_THRESHOLD);

      if (shouldSpread) {
        visited.add(other.item.member.userId);
        group.push(other);
      }
    }

    if (group.length === 1) {
      const single = group[0].item;
      positioned.push({
        ...single,
        renderLatitude: single.location.latitude,
        renderLongitude: single.location.longitude,
        isSpiderfied: false,
      });
      continue;
    }

    const sorted = [...group].sort((a, b) =>
      a.item.member.userId.localeCompare(b.item.member.userId)
    );
    const anchorLat =
      sorted.reduce((sum, entry) => sum + entry.item.location.latitude, 0) /
      sorted.length;
    const anchorLng =
      sorted.reduce((sum, entry) => sum + entry.item.location.longitude, 0) /
      sorted.length;
    const anchorPx = toMercatorPixel(anchorLat, anchorLng, zoom);
    const radiusPx = sorted.length === 2 ? 32 : sorted.length <= 4 ? 40 : 48;

    sorted.forEach((entry, idx) => {
      const angle = (2 * Math.PI * idx) / sorted.length - Math.PI / 2;
      const offsetPt = {
        x: anchorPx.x + radiusPx * Math.cos(angle),
        y: anchorPx.y + radiusPx * Math.sin(angle),
      };
      const offsetGeo = fromMercatorPixel(offsetPt.x, offsetPt.y, zoom);
      positioned.push({
        ...entry.item,
        renderLatitude: offsetGeo.latitude,
        renderLongitude: offsetGeo.longitude,
        isSpiderfied: true,
        spiderAnchorLatitude: anchorLat,
        spiderAnchorLongitude: anchorLng,
      });
    });
  }

  return positioned;
}

/**
 * Handles overlapping, co-located, and dense crew markers cleanly without ever mutating true GPS coordinates:
 * - Large/crowded groups cluster non-selected peers when zoomed out.
 * - Co-located friends in small rooms at the exact same spot cluster when zoomed far out OR spiderfy into distinct clickable avatars with leader lines.
 * - Spread friends (< 8 members > 85m apart) always remain unclustered and individually clickable.
 */
export function clusterMapMarkers(
  markers: MapMarkerItem[],
  zoom: number,
  selectedUserId?: string | null
): MapRenderClusterItem[] {
  if (markers.length === 0) {
    return [];
  }

  const output: MapRenderClusterItem[] = [];
  const individualPool: MapMarkerItem[] = [];

  if (markers.length < 8) {
    // Check if there are tightly co-located non-self/non-selected markers when zoomed out (< 15)
    if (zoom < 15) {
      const candidates: MapMarkerItem[] = [];
      for (const item of markers) {
        if (item.isCurrentUser || item.member.userId === selectedUserId) {
          individualPool.push(item);
        } else {
          candidates.push(item);
        }
      }

      const visited = new Set<string>();
      for (let i = 0; i < candidates.length; i += 1) {
        const seed = candidates[i];
        if (visited.has(seed.member.userId)) continue;
        visited.add(seed.member.userId);

        const group: MapMarkerItem[] = [seed];
        for (let j = i + 1; j < candidates.length; j += 1) {
          const other = candidates[j];
          if (visited.has(other.member.userId)) continue;
          const meters = approxDistanceMeters(
            seed.location.latitude,
            seed.location.longitude,
            other.location.latitude,
            other.location.longitude
          );
          if (meters <= SAME_SPOT_DISTANCE_METERS) {
            visited.add(other.member.userId);
            group.push(other);
          }
        }

        if (group.length === 1) {
          individualPool.push(group[0]);
        } else {
          const avgLat =
            group.reduce((sum, m) => sum + m.location.latitude, 0) / group.length;
          const avgLng =
            group.reduce((sum, m) => sum + m.location.longitude, 0) / group.length;
          output.push({
            kind: 'cluster',
            id: `cluster:${group
              .map((m) => m.member.userId)
              .sort()
              .join(',')}`,
            latitude: avgLat,
            longitude: avgLng,
            items: group,
            primaryColor: group[0].member.markerColor,
          });
        }
      }

      const spreadIndividuals = spiderfyMarkerIndividuals(individualPool, zoom);
      spreadIndividuals.forEach((posItem) => {
        output.push({
          kind: 'marker',
          id: posItem.member.userId,
          item: posItem,
        });
      });
      return output;
    }

    // Zoom >= 15 for small rooms: keep every member unclustered, and spiderfy any overlapping pins!
    const spread = spiderfyMarkerIndividuals(markers, zoom);
    return spread.map((posItem) => ({
      kind: 'marker',
      id: posItem.member.userId,
      item: posItem,
    }));
  }

  const pixelThreshold =
    zoom <= 15 ? CLUSTER_PIXEL_THRESHOLD_LARGE_ROOM : CLUSTER_PIXEL_THRESHOLD_HIGH_ZOOM;
  const candidates: MapMarkerItem[] = [];

  for (const item of markers) {
    if (item.isCurrentUser || item.member.userId === selectedUserId) {
      individualPool.push(item);
    } else {
      candidates.push(item);
    }
  }

  const visited = new Set<string>();
  const projected = candidates.map((item) => ({
    item,
    pt: toMercatorPixel(item.location.latitude, item.location.longitude, zoom),
  }));

  for (let i = 0; i < projected.length; i += 1) {
    const seed = projected[i];
    if (visited.has(seed.item.member.userId)) continue;
    visited.add(seed.item.member.userId);

    const group: MapMarkerItem[] = [seed.item];
    for (let j = i + 1; j < projected.length; j += 1) {
      const other = projected[j];
      if (visited.has(other.item.member.userId)) continue;
      const dx = seed.pt.x - other.pt.x;
      const dy = seed.pt.y - other.pt.y;
      if (Math.hypot(dx, dy) <= pixelThreshold) {
        visited.add(other.item.member.userId);
        group.push(other.item);
      }
    }

    if (group.length === 1) {
      individualPool.push(group[0]);
    } else {
      const avgLat =
        group.reduce((sum, m) => sum + m.location.latitude, 0) / group.length;
      const avgLng =
        group.reduce((sum, m) => sum + m.location.longitude, 0) / group.length;
      output.push({
        kind: 'cluster',
        id: `cluster:${group
          .map((m) => m.member.userId)
          .sort()
          .join(',')}`,
        latitude: avgLat,
        longitude: avgLng,
        items: group,
        primaryColor: group[0].member.markerColor,
      });
    }
  }

  const spreadIndividuals = spiderfyMarkerIndividuals(individualPool, zoom);
  spreadIndividuals.forEach((posItem) => {
    output.push({
      kind: 'marker',
      id: posItem.member.userId,
      item: posItem,
    });
  });

  return output;
}
