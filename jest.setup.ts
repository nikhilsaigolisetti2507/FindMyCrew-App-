const { NativeModules: SetupNativeModules } = require('react-native');
if (SetupNativeModules) {
  const fixedImageLoader = {
    prefetchImage: jest.fn(async () => true),
    getSize: jest.fn(
      async (_uri: string, success?: (width: number, height: number) => void) => {
        if (typeof success === 'function') {
          process.nextTick(() => success(320, 240));
        }
        return [320, 240];
      }
    ),
    getSizeWithHeaders: jest.fn(
      async (
        _uri: string,
        _headers: Record<string, string>,
        success?: (width: number, height: number) => void
      ) => {
        if (typeof success === 'function') {
          process.nextTick(() => success(320, 240));
        }
        return { width: 320, height: 240 };
      }
    ),
  };
  try {
    Object.defineProperty(SetupNativeModules, 'ImageLoader', {
      configurable: true,
      enumerable: true,
      value: fixedImageLoader,
    });
  } catch {
    // Fallback if non-configurable
  }
}

jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn(async () => true),
  getStringAsync: jest.fn(async () => ''),
}));

jest.mock('expo-battery', () => ({
  getBatteryLevelAsync: jest.fn(async () => 0.82),
}));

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
  ActivityType: {
    Other: 1,
    AutomotiveNavigation: 2,
    Fitness: 3,
    OtherNavigation: 4,
    Airborne: 5,
  },
  hasStartedLocationUpdatesAsync: jest.fn(async () => false),
  startLocationUpdatesAsync: jest.fn(async () => undefined),
  stopLocationUpdatesAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (k: string, v: string) => {
      store.set(k, v);
    }),
    getItemAsync: jest.fn(async (k: string) => store.get(k) ?? null),
    deleteItemAsync: jest.fn(async (k: string) => {
      store.delete(k);
    }),
  };
});

jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  const api = {
    setItem: jest.fn(async (k: string, v: string) => {
      store.set(k, v);
    }),
    getItem: jest.fn(async (k: string) => store.get(k) ?? null),
    removeItem: jest.fn(async (k: string) => {
      store.delete(k);
    }),
    clear: jest.fn(async () => {
      store.clear();
    }),
  };
  return {
    __esModule: true,
    default: api,
    ...api,
  };
});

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
  const MockPolyline = ({ ...props }: Record<string, unknown>) =>
    mockReact.createElement(View, { testID: 'mock-map-polyline', ...props });

  return {
    __esModule: true,
    default: MockMapView,
    Marker: MockMarker,
    Circle: MockCircle,
    Polyline: MockPolyline,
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

jest.mock('@react-native-community/netinfo', () => {
  const defaultState = {
    isConnected: true,
    isInternetReachable: true,
    type: 'wifi',
  };
  const fetchMock = jest.fn(async () => defaultState);
  const addEventListenerMock = jest.fn(() => jest.fn());
  const refreshMock = jest.fn(async () => defaultState);
  const netInfoApi = {
    fetch: fetchMock,
    addEventListener: addEventListenerMock,
    refresh: refreshMock,
  };
  return {
    __esModule: true,
    default: netInfoApi,
    ...netInfoApi,
  };
});

jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
  isTaskRegisteredAsync: jest.fn(async () => false),
  unregisterTaskAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-notifications', () => ({
  AndroidImportance: {
    DEFAULT: 3,
    HIGH: 4,
    MAX: 5,
    LOW: 2,
  },
  getPermissionsAsync: jest.fn(async () => ({ status: 'granted', granted: true })),
  requestPermissionsAsync: jest.fn(async () => ({ status: 'granted', granted: true })),
  getDevicePushTokenAsync: jest.fn(async () => ({
    type: 'fcm',
    data: 'mock-fcm-device-token',
  })),
  getExpoPushTokenAsync: jest.fn(async () => ({
    type: 'expo',
    data: 'ExponentPushToken[mock]',
  })),
  setNotificationHandler: jest.fn(),
  scheduleNotificationAsync: jest.fn(async () => 'mock-notif-id'),
  setNotificationChannelAsync: jest.fn(async () => null),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn(async () => null),
  addPushTokenListener: jest.fn(() => ({ remove: jest.fn() })),
}));

jest.mock('expo-sqlite', () => {
  const rows: Array<Record<string, any>> = [];
  return {
    openDatabaseAsync: jest.fn(async () => ({
      execAsync: jest.fn(async () => undefined),
      runAsync: jest.fn(async (sql: string, params: any[] = []) => {
        if (sql.startsWith('DELETE FROM offline_location_fixes WHERE device_timestamp <')) {
          const cutoff = Number(params[0] ?? 0);
          for (let i = rows.length - 1; i >= 0; i--) {
            if (rows[i].device_timestamp < cutoff) rows.splice(i, 1);
          }
        } else if (sql.startsWith('DELETE FROM offline_location_fixes WHERE client_fix_id IN')) {
          const idSet = new Set(params);
          for (let i = rows.length - 1; i >= 0; i--) {
            if (idSet.has(rows[i].client_fix_id)) rows.splice(i, 1);
          }
        } else if (sql === 'DELETE FROM offline_location_fixes') {
          rows.length = 0;
        } else if (sql.startsWith('INSERT OR IGNORE INTO offline_location_fixes')) {
          const [
            client_fix_id,
            latitude,
            longitude,
            accuracy,
            altitude,
            speed,
            heading,
            device_timestamp,
            update_sequence,
            created_at,
          ] = params;
          if (!rows.some((r) => r.client_fix_id === client_fix_id)) {
            rows.push({
              client_fix_id,
              latitude,
              longitude,
              accuracy,
              altitude,
              speed,
              heading,
              device_timestamp,
              update_sequence,
              created_at,
            });
          }
        }
        return { changes: 1, lastInsertRowId: rows.length };
      }),
      getAllAsync: jest.fn(async (_sql: string, params: any[] = []) => {
        const limit = Number(params[0] ?? 100);
        return [...rows]
          .sort(
            (a, b) =>
              a.device_timestamp - b.device_timestamp ||
              a.update_sequence - b.update_sequence
          )
          .slice(0, limit);
      }),
      getFirstAsync: jest.fn(async () => ({ count: rows.length })),
    })),
  };
});

jest.mock('expo-image-picker', () => ({
  PermissionStatus: {
    UNDETERMINED: 'undetermined',
    GRANTED: 'granted',
    DENIED: 'denied',
  },
  requestCameraPermissionsAsync: jest.fn(async () => ({
    status: 'granted',
    granted: true,
    canAskAgain: true,
  })),
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({
    status: 'granted',
    granted: true,
    canAskAgain: true,
  })),
  launchCameraAsync: jest.fn(async () => ({
    canceled: true,
    assets: [],
  })),
  launchImageLibraryAsync: jest.fn(async () => ({
    canceled: true,
    assets: [],
  })),
}));

jest.mock('expo-image-manipulator', () => ({
  SaveFormat: {
    JPEG: 'jpeg',
    PNG: 'png',
    WEBP: 'webp',
  },
  manipulateAsync: jest.fn(async (uri: string) => ({
    uri,
    width: 512,
    height: 512,
  })),
}));

jest.mock('expo-camera', () => {
  const mockReact = require('react');
  const { View } = require('react-native');
  return {
    CameraView: ({ children, ...props }: { children?: React.ReactNode }) =>
      mockReact.createElement(View, { testID: 'mock-camera-view', ...props }, children),
    useCameraPermissions: jest.fn(() => [
      { granted: true, canAskAgain: true, status: 'granted' },
      jest.fn(async () => ({ granted: true, canAskAgain: true, status: 'granted' })),
    ]),
  };
});
