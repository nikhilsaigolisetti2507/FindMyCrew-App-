import { MapMarkerItem } from './InteractiveMap.types';

export type MapRenderClusterItem =
  | {
      kind: 'marker';
      id: string;
      item: MapMarkerItem;
    }
  | {
      kind: 'cluster';
      id: string;
      latitude: number;
      longitude: number;
      items: MapMarkerItem[];
      primaryColor: string;
    };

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

/**
 * Estimates an effective web/Mercator zoom level from a native region longitudeDelta.
 */
export function longitudeDeltaToZoom(longitudeDelta?: number): number {
  if (!longitudeDelta || !Number.isFinite(longitudeDelta) || longitudeDelta <= 0) {
    return 14;
  }
  const zoom = Math.log2(360 / longitudeDelta);
  return Math.max(1, Math.min(20, zoom));
}

/**
 * Groups dense or large-room markers into zoom-aware clusters while keeping
 * small distinct crew rooms (e.g. 2-7 spread friends) individually visible,
 * and keeping the selected member or current user directly visible whenever possible.
 */
export function clusterMapMarkers(
  markers: MapMarkerItem[],
  zoom: number,
  selectedUserId?: string | null
): MapRenderClusterItem[] {
  if (markers.length === 0) {
    return [];
  }

  // Small & medium rooms (< 8 members) always keep every friend's marker individually visible at all zoom levels.
  if (markers.length < 8) {
    return markers.map((item) => ({
      kind: 'marker',
      id: item.member.userId,
      item,
    }));
  }

  const pixelThreshold = zoom <= 15 ? 40 : 18;

  const output: MapRenderClusterItem[] = [];
  const candidates: MapMarkerItem[] = [];

  for (const item of markers) {
    if (item.isCurrentUser || item.member.userId === selectedUserId) {
      output.push({
        kind: 'marker',
        id: item.member.userId,
        item,
      });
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
      output.push({
        kind: 'marker',
        id: group[0].member.userId,
        item: group[0],
      });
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

  return output;
}
