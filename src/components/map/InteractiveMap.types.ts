import { Location, RoomMember } from '../../types';

export type AppMapType = 'satellite' | 'standard';

export interface MapMarkerItem {
  member: RoomMember;
  location: Location;
  isCurrentUser: boolean;
}

export interface InteractiveMapHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  recenterToUser: (overrideLocation?: Location) => void;
  fitAllMembers: () => void;
  focusOnLocation: (latitude: number, longitude: number) => void;
}

export type MapModeNote =
  | 'GOOGLE_MAPS_NATIVE'
  | 'GOOGLE_MAPS_JS_WEB'
  | 'GOOGLE_MAPS_EMBED_WEB'
  | 'LEAFLET_WEB'
  | 'NATIVE_MAP'
  | 'VECTOR_FALLBACK';

export interface InteractiveMapProps {
  roomId?: string | null;
  markers: MapMarkerItem[];
  currentUserLocation?: Location;
  selectedUserId?: string | null;
  mapType?: AppMapType;
  bottomPadding?: number;
  onSelectMember: (userId: string) => void;
  isFallbackForced?: boolean;
  onMapModeNote?: (mode: MapModeNote) => void;
}
