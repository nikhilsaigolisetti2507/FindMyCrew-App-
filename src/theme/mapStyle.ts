/**
 * Custom Google Maps warm light cream styling aligned with FindMyCrew's palette.
 * Applied on Android/iOS via `customMapStyle` when Google Maps provider is active.
 */
export const LIGHT_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#F3F1EA' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#666861' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#F8F7F2' }] },
  {
    featureType: 'administrative',
    elementType: 'geometry',
    stylers: [{ color: '#D8D6CE' }],
  },
  {
    featureType: 'administrative.neighborhood',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#7A7C74' }],
  },
  {
    featureType: 'poi.park',
    elementType: 'geometry',
    stylers: [{ color: '#DCE8D9' }],
  },
  {
    featureType: 'poi.park',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#5D7359' }],
  },
  {
    featureType: 'road',
    elementType: 'geometry.fill',
    stylers: [{ color: '#FFFFFF' }],
  },
  {
    featureType: 'road',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#E4E2D8' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry.fill',
    stylers: [{ color: '#FFFFFF' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#D8D6CE' }],
  },
  {
    featureType: 'transit',
    elementType: 'geometry',
    stylers: [{ color: '#ECEBE5' }],
  },
  {
    featureType: 'water',
    elementType: 'geometry',
    stylers: [{ color: '#DCE7E4' }],
  },
  {
    featureType: 'water',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#5F7772' }],
  },
];

export const DARK_MAP_STYLE = LIGHT_MAP_STYLE;
