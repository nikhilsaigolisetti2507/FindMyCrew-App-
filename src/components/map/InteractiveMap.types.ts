import {
  Location,
  MemberDestinationRoute,
  RoomDestination,
  RoomMember,
} from '../../types';

export type AppMapType = 'satellite' | 'standard';

export interface MapMarkerItem {
  member: RoomMember;
  location: Location;
  isCurrentUser: boolean;
}

export interface FollowLocationOptions {
  isNavigation?: boolean;
  pitch?: number;
  zoom?: number;
}

export interface InteractiveMapHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  recenterToUser: (overrideLocation?: Location) => void;
  fitAllMembers: () => void;
  focusOnLocation: (latitude: number, longitude: number) => void;
  resetNorth: () => void;
  followLocation?: (
    latitude: number,
    longitude: number,
    bearing?: number,
    options?: FollowLocationOptions
  ) => void;
}

export type MapModeNote =
  | 'GOOGLE_MAPS_NATIVE'
  | 'GOOGLE_MAPS_JS_WEB'
  | 'GOOGLE_MAPS_EMBED_WEB'
  | 'LEAFLET_WEB'
  | 'NATIVE_MAP'
  | 'VECTOR_FALLBACK';

export interface MapCompassState {
  bearing: number;
  pitch: number;
}

export interface InteractiveMapProps {
  roomId?: string | null;
  markers: MapMarkerItem[];
  currentUserLocation?: Location;
  selectedUserId?: string | null;
  mapType?: AppMapType;
  bottomPadding?: number;
  activeDestination?: RoomDestination | null;
  destinationRoutes?: MemberDestinationRoute[];
  onPressDestination?: (destination: RoomDestination) => void;
  onSelectMember: (userId: string) => void;
  onSelectCluster?: (userIds: string[]) => void;
  onSelectRouteIndex?: (routeIndex: number) => void;
  onCompassChange?: (compass: MapCompassState) => void;
  onUserGestureStart?: () => void;
  isFallbackForced?: boolean;
  onMapModeNote?: (mode: MapModeNote) => void;
}
