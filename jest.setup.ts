jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn(async () => true),
  getStringAsync: jest.fn(async () => ''),
}));

jest.mock('expo-linear-gradient', () => {
  const mockReact = require('react');
  const { View } = require('react-native');
  return {
    LinearGradient: ({
      children,
      ...props
    }: {
      children?: React.ReactNode;
    }) => mockReact.createElement(View, props, children),
  };
});

jest.mock('@expo/vector-icons', () => {
  const mockReact = require('react');
  const { Text } = require('react-native');
  const IconMock = ({ name, ...props }: { name?: string }) =>
    mockReact.createElement(Text, props, name ?? 'icon');
  return {
    Ionicons: IconMock,
    MaterialIcons: IconMock,
    MaterialCommunityIcons: IconMock,
  };
});

jest.mock('expo-location', () => ({
  Accuracy: {
    Lowest: 1,
    Low: 2,
    Balanced: 3,
    High: 4,
    Highest: 5,
    BestForNavigation: 6,
  },
  LocationAccuracy: {
    Lowest: 1,
    Low: 2,
    Balanced: 3,
    High: 4,
    Highest: 5,
    BestForNavigation: 6,
  },
  PermissionStatus: {
    UNDETERMINED: 'undetermined',
    GRANTED: 'granted',
    DENIED: 'denied',
  },
  getForegroundPermissionsAsync: jest.fn(async () => ({
    status: 'undetermined',
    granted: false,
    canAskAgain: true,
    expires: 'never',
  })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({
    status: 'granted',
    granted: true,
    canAskAgain: true,
    expires: 'never',
  })),
  getBackgroundPermissionsAsync: jest.fn(async () => ({
    status: 'undetermined',
    granted: false,
    canAskAgain: true,
    expires: 'never',
  })),
  requestBackgroundPermissionsAsync: jest.fn(async () => ({
    status: 'undetermined',
    granted: false,
    canAskAgain: false,
    expires: 'never',
  })),
  hasServicesEnabledAsync: jest.fn(async () => true),
  getProviderStatusAsync: jest.fn(async () => ({
    locationServicesEnabled: true,
    backgroundModeEnabled: false,
    gpsAvailable: true,
    networkAvailable: true,
  })),
  getCurrentPositionAsync: jest.fn(async () => ({
    coords: {
      latitude: 28.6139,
      longitude: 77.209,
      accuracy: 12,
      altitude: 216,
      altitudeAccuracy: 6,
      heading: 90,
      speed: 0,
    },
    timestamp: Date.now(),
    mocked: false,
  })),
  getLastKnownPositionAsync: jest.fn(async () => null),
  watchPositionAsync: jest.fn(async () => ({
    remove: jest.fn(),
  })),
}));

jest.mock('react-native-maps', () => {
  const mockReact = require('react');
  const { View } = require('react-native');
  const MockMapView = mockReact.forwardRef(
    ({ children, ...props }: { children?: React.ReactNode }, ref: unknown) => {
      mockReact.useImperativeHandle(ref, () => ({
        animateToRegion: jest.fn(),
        fitToCoordinates: jest.fn(),
      }));
      return mockReact.createElement(
        View,
        { testID: 'mock-map-view', ...props },
        children
      );
    }
  );
  const MockMarker = ({ children, ...props }: { children?: React.ReactNode }) =>
    mockReact.createElement(View, props, children);
  const MockCircle = ({ ...props }: Record<string, unknown>) =>
    mockReact.createElement(View, { testID: 'mock-map-circle', ...props });

  return {
    __esModule: true,
    default: MockMapView,
    Marker: MockMarker,
    Circle: MockCircle,
    MAP_TYPES: {
      STANDARD: 'standard',
      SATELLITE: 'satellite',
      HYBRID: 'hybrid',
      TERRAIN: 'terrain',
      NONE: 'none',
      MUTEDSTANDARD: 'mutedStandard',
      SATELLITE_FLYOVER: 'satelliteFlyover',
      HYBRID_FLYOVER: 'hybridFlyover',
    },
    PROVIDER_DEFAULT: 'default',
    PROVIDER_GOOGLE: 'google',
  };
});
