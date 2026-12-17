import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Dynamic Expo configuration layered over app.json.
 * Reads Google Maps SDK API keys from environment variables without hardcoding secrets.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const androidMapsApiKey =
    process.env.GOOGLE_MAPS_ANDROID_API_KEY?.trim() ||
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY?.trim() ||
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ||
    '';

  const iosMapsApiKey =
    process.env.GOOGLE_MAPS_IOS_API_KEY?.trim() ||
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY?.trim() ||
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ||
    '';

  const webMapsApiKey =
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY?.trim() ||
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ||
    '';

  const existingPlugins = Array.isArray(config.plugins)
    ? config.plugins.filter((plugin) =>
        Array.isArray(plugin) ? plugin[0] !== 'react-native-maps' : plugin !== 'react-native-maps'
      )
    : [];

  const mapsPluginOptions: Record<string, string> = {};
  if (androidMapsApiKey) {
    mapsPluginOptions.androidGoogleMapsApiKey = androidMapsApiKey;
  }
  if (iosMapsApiKey) {
    mapsPluginOptions.iosGoogleMapsApiKey = iosMapsApiKey;
  }

  return {
    ...config,
    name: config.name ?? 'FindMyCrew',
    slug: config.slug ?? 'FindMyCrew',
    ios: {
      ...config.ios,
      config: {
        ...config.ios?.config,
        ...(iosMapsApiKey ? { googleMapsApiKey: iosMapsApiKey } : {}),
      },
    },
    android: {
      ...config.android,
      config: {
        ...config.android?.config,
        ...(androidMapsApiKey
          ? {
              googleMaps: {
                ...config.android?.config?.googleMaps,
                apiKey: androidMapsApiKey,
              },
            }
          : {}),
      },
    },
    extra: {
      ...config.extra,
      googleMaps: {
        hasAndroidApiKey: Boolean(androidMapsApiKey),
        hasIosApiKey: Boolean(iosMapsApiKey),
        hasWebApiKey: Boolean(webMapsApiKey),
      },
      androidDownload: {
        apkUrl: process.env.EXPO_PUBLIC_ANDROID_APK_URL?.trim() || '',
      },
    },
    plugins: [
      ...existingPlugins,
      Object.keys(mapsPluginOptions).length > 0
        ? ['react-native-maps', mapsPluginOptions]
        : 'react-native-maps',
    ],
  };
};
