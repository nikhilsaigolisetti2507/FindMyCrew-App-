export interface SlippyMapTilePreview {
  tileUrl: string;
  fallbackTileUrl: string;
  zoom: number;
  markerLeftPct: number;
  markerTopPct: number;
}

export function hasValidGeographicCoordinates(
  latitude: number | null | undefined,
  longitude: number | null | undefined
): boolean {
  return (
    typeof latitude === 'number' &&
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    typeof longitude === 'number' &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
  );
}

/**
 * Computes Web Mercator tile coordinates and intra-tile marker percentages
 * for lightweight chat location preview thumbnails without spawning heavyweight
 * native MapViews inside FlatList rows.
 */
export function getSlippyMapTilePreview(
  latitude: number,
  longitude: number,
  zoom = 15
): SlippyMapTilePreview | null {
  if (!hasValidGeographicCoordinates(latitude, longitude)) {
    return null;
  }

  const clampedLat = Math.max(-85.0511, Math.min(85.0511, latitude));
  const clampedZoom = Math.max(2, Math.min(18, Math.round(zoom)));
  const n = 2 ** clampedZoom;

  const xExact = ((longitude + 180) / 360) * n;
  const latRad = (clampedLat * Math.PI) / 180;
  const yExact =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const xTile = Math.max(0, Math.min(n - 1, Math.floor(xExact)));
  const yTile = Math.max(0, Math.min(n - 1, Math.floor(yExact)));

  const markerLeftPct = Math.max(10, Math.min(90, (xExact - xTile) * 100));
  const markerTopPct = Math.max(14, Math.min(86, (yExact - yTile) * 100));

  return {
    tileUrl: `https://mt1.google.com/vt/lyrs=m&x=${xTile}&y=${yTile}&z=${clampedZoom}`,
    fallbackTileUrl: `https://tile.openstreetmap.org/${clampedZoom}/${xTile}/${yTile}.png`,
    zoom: clampedZoom,
    markerLeftPct: Number(markerLeftPct.toFixed(1)),
    markerTopPct: Number(markerTopPct.toFixed(1)),
  };
}
