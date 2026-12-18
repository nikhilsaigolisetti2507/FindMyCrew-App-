import fs from 'fs';
import path from 'path';
import { NativeModules, Platform } from 'react-native';
import { restAuthApiService } from '../services/api/restAuthClient';
import {
  ApiRequestError,
  checkBackendHealth,
  getApiErrorBannerTitle,
  isAndroidEmulator,
  PRODUCTION_API_BASE_URL,
  resolveApiBaseUrl,
  resolveMediaUrl,
  resolveWsBaseUrl,
} from '../services/api/httpClient';
import { tokenStorage } from '../services/storage/tokenStorage';

describe('restAuthApiService & JWT tokenStorage', () => {
  const originalFetch = globalThis.fetch;
  const originalEnvUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
  const originalEnvEmulatorUrl = process.env.EXPO_PUBLIC_ANDROID_EMULATOR_API_BASE_URL;
  const originalEnvPhysicalUrl = process.env.EXPO_PUBLIC_ANDROID_PHYSICAL_API_BASE_URL;
  const originalEnvMobileUrl = process.env.EXPO_PUBLIC_MOBILE_API_BASE_URL;
  const originalEnvTunnelUrl = process.env.EXPO_PUBLIC_BACKEND_TUNNEL_URL;
  const originalEasProfile = process.env.EAS_BUILD_PROFILE;
  const originalPlatformOS = Platform.OS;
  const originalPlatformConstants = Platform.constants;

  beforeEach(async () => {
    delete process.env.EXPO_PUBLIC_API_BASE_URL;
    delete process.env.EXPO_PUBLIC_ANDROID_EMULATOR_API_BASE_URL;
    delete process.env.EXPO_PUBLIC_ANDROID_PHYSICAL_API_BASE_URL;
    delete process.env.EXPO_PUBLIC_MOBILE_API_BASE_URL;
    delete process.env.EXPO_PUBLIC_BACKEND_TUNNEL_URL;
    delete process.env.EAS_BUILD_PROFILE;
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: originalPlatformOS,
    });
    Object.defineProperty(Platform, 'constants', {
      configurable: true,
      value: originalPlatformConstants,
    });
    await tokenStorage.clearToken();
    jest.clearAllMocks();
  });

  afterAll(() => {
    globalThis.fetch = originalFetch;
    if (originalEnvUrl !== undefined) {
      process.env.EXPO_PUBLIC_API_BASE_URL = originalEnvUrl;
    } else {
      delete process.env.EXPO_PUBLIC_API_BASE_URL;
    }
    if (originalEnvEmulatorUrl !== undefined) {
      process.env.EXPO_PUBLIC_ANDROID_EMULATOR_API_BASE_URL = originalEnvEmulatorUrl;
    } else {
      delete process.env.EXPO_PUBLIC_ANDROID_EMULATOR_API_BASE_URL;
    }
    if (originalEnvPhysicalUrl !== undefined) {
      process.env.EXPO_PUBLIC_ANDROID_PHYSICAL_API_BASE_URL = originalEnvPhysicalUrl;
    } else {
      delete process.env.EXPO_PUBLIC_ANDROID_PHYSICAL_API_BASE_URL;
    }
    if (originalEnvMobileUrl !== undefined) {
      process.env.EXPO_PUBLIC_MOBILE_API_BASE_URL = originalEnvMobileUrl;
    } else {
      delete process.env.EXPO_PUBLIC_MOBILE_API_BASE_URL;
    }
    if (originalEnvTunnelUrl !== undefined) {
      process.env.EXPO_PUBLIC_BACKEND_TUNNEL_URL = originalEnvTunnelUrl;
    } else {
      delete process.env.EXPO_PUBLIC_BACKEND_TUNNEL_URL;
    }
    if (originalEasProfile !== undefined) {
      process.env.EAS_BUILD_PROFILE = originalEasProfile;
    } else {
      delete process.env.EAS_BUILD_PROFILE;
    }
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: originalPlatformOS,
    });
    Object.defineProperty(Platform, 'constants', {
      configurable: true,
      value: originalPlatformConstants,
    });
  });

  it('registers user, stores JWT token, and sends Bearer header on /users/me', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        text: async () =>
          JSON.stringify({
            user: {
              id: 'uuid-123',
              fullName: 'Maya Lin',
              username: 'maya.lin',
              email: 'maya@findmycrew.app',
              avatarColor: '#4F8460',
              avatarInitials: 'ML',
              profileImageUrl: null,
              createdAt: '2026-12-10T00:00:00Z',
            },
            accessToken: 'jwt-token-abc',
            tokenType: 'Bearer',
            expiresAt: '2026-12-11T00:00:00Z',
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 'uuid-123',
            fullName: 'Maya Lin',
            username: 'maya.lin',
            email: 'maya@findmycrew.app',
            avatarColor: '#4F8460',
            avatarInitials: 'ML',
            profileImageUrl: null,
            createdAt: '2026-12-10T00:00:00Z',
          }),
      });

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const auth = await restAuthApiService.register({
      fullName: 'Maya Lin',
      username: 'maya.lin',
      email: 'maya@findmycrew.app',
      password: 'password123',
      avatarColor: '#4F8460',
    });

    expect(auth.user.id).toBe('uuid-123');
    expect(await tokenStorage.getToken()).toBe('jwt-token-abc');

    const profile = await restAuthApiService.getCurrentUser();
    expect(profile.email).toBe('maya@findmycrew.app');

    const secondCallInit = fetchMock.mock.calls[1][1] as RequestInit;
    expect((secondCallInit.headers as Record<string, string>).Authorization).toBe(
      'Bearer jwt-token-abc'
    );
  });

  it('maps HTTP error payloads into ApiRequestError', async () => {
    globalThis.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () =>
        JSON.stringify({
          status: 401,
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid email or password.',
        }),
    }) as unknown as typeof fetch;

    await expect(
      restAuthApiService.login({
        email: 'alex@findmycrew.app',
        password: 'wrong',
        rememberMe: true,
      })
    ).rejects.toMatchObject({
      name: 'ApiRequestError',
      status: 401,
      errorType: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password.',
    } satisfies Partial<ApiRequestError>);
  });

  it('distinguishes database unavailable, expired token, invalid request, timeout, and unreachable backend errors', async () => {
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        text: async () =>
          JSON.stringify({
            status: 503,
            code: 'DATABASE_UNAVAILABLE',
            message: 'Database is currently unavailable.',
          }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: async () =>
          JSON.stringify({
            status: 401,
            code: 'TOKEN_EXPIRED',
            message: 'Your session has expired. Please sign in again.',
          }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () =>
          JSON.stringify({
            status: 400,
            code: 'VALIDATION_ERROR',
            message: 'Please provide a valid email address.',
          }),
      })
      .mockRejectedValueOnce(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch')) as unknown as typeof fetch;

    await expect(
      restAuthApiService.login({ email: 'a@b.com', password: 'password123', rememberMe: true })
    ).rejects.toMatchObject({ errorType: 'DATABASE_UNAVAILABLE', status: 503 });

    await expect(restAuthApiService.getCurrentUser()).rejects.toMatchObject({
      errorType: 'TOKEN_EXPIRED',
      status: 401,
    });

    await expect(
      restAuthApiService.login({ email: 'bad', password: 'password123', rememberMe: true })
    ).rejects.toMatchObject({ errorType: 'VALIDATION_ERROR', status: 400 });

    await expect(
      restAuthApiService.login({ email: 'a@b.com', password: 'password123', rememberMe: true })
    ).rejects.toMatchObject({ errorType: 'TIMEOUT', isNetworkError: true });

    await expect(
      restAuthApiService.login({ email: 'a@b.com', password: 'password123', rememberMe: true })
    ).rejects.toMatchObject({ errorType: 'BACKEND_UNAVAILABLE', isNetworkError: true });

    expect(
      getApiErrorBannerTitle(
        new ApiRequestError('Offline', 0, true, undefined, 'BACKEND_UNAVAILABLE')
      )
    ).toBe('Backend Server Unreachable');
    expect(
      getApiErrorBannerTitle(
        new ApiRequestError('Bad creds', 401, false, undefined, 'INVALID_CREDENTIALS')
      )
    ).toBe('Incorrect Email or Password');
    expect(
      getApiErrorBannerTitle(
        new ApiRequestError('Missing', 404, false, undefined, 'ACCOUNT_NOT_FOUND')
      )
    ).toBe('Account Not Found');
    expect(
      getApiErrorBannerTitle(
        new ApiRequestError('Tunnel down', 502, true, undefined, 'TUNNEL_UNAVAILABLE')
      )
    ).toBe('Development Tunnel Unavailable');
  });

  it('classifies ACCOUNT_NOT_FOUND, INVALID_TOKEN, INTERNAL_ERROR, and demoLogin JWT storage', async () => {
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () =>
          JSON.stringify({
            status: 404,
            code: 'ACCOUNT_NOT_FOUND',
            message: 'No FindMyCrew account was found for that email address.',
          }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: async () =>
          JSON.stringify({
            status: 401,
            code: 'INVALID_TOKEN',
            message: 'Your authentication token is invalid. Please sign in again.',
          }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: async () =>
          JSON.stringify({
            status: 500,
            code: 'INTERNAL_ERROR',
            message: 'An unexpected error occurred.',
          }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () =>
          JSON.stringify({
            status: 404,
            code: 'ACCOUNT_NOT_FOUND',
            message:
              'No account exists with this email address. Please check your email or create an account.',
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            user: {
              id: 'usr-demo',
              fullName: 'Alex Mercer',
              username: 'alex.mercer',
              email: 'alex@findmycrew.app',
              avatarColor: '#789579',
              avatarInitials: 'AM',
              createdAt: '2026-12-10T00:00:00Z',
            },
            accessToken: 'real-demo-jwt',
            tokenType: 'Bearer',
            expiresAt: '2026-12-11T00:00:00Z',
          }),
      }) as unknown as typeof fetch;

    await expect(
      restAuthApiService.login({ email: 'nobody@findmycrew.app', password: 'password123', rememberMe: true })
    ).rejects.toMatchObject({ errorType: 'ACCOUNT_NOT_FOUND', status: 404 });

    await expect(restAuthApiService.getCurrentUser()).rejects.toMatchObject({
      errorType: 'INVALID_TOKEN',
      status: 401,
    });

    await expect(restAuthApiService.getCurrentUser()).rejects.toMatchObject({
      errorType: 'INTERNAL_ERROR',
      status: 500,
    });

    await expect(
      restAuthApiService.requestPasswordReset('  unregistered@findmycrew.app  ')
    ).rejects.toMatchObject({
      errorType: 'ACCOUNT_NOT_FOUND',
      status: 404,
      message:
        'No account exists with this email address. Please check your email or create an account.',
    });

    const demoAuth = await restAuthApiService.demoLogin(true);
    expect(demoAuth.user.email).toBe('alex@findmycrew.app');
    expect(await tokenStorage.getToken()).toBe('real-demo-jwt');
  });

  it('resolves API base URL across tunnel web origin, Metro LAN host, Android emulator, and JSON health check', async () => {
    const prevSourceCode = NativeModules.SourceCode;
    const prevLocation = (globalThis as { location?: unknown }).location;
    try {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
      Object.defineProperty(globalThis, 'location', {
        configurable: true,
        value: {
          protocol: 'https:',
          hostname: 's00wjj2l-8082.inc1.devtunnels.ms',
          origin: 'https://s00wjj2l-8082.inc1.devtunnels.ms',
        },
      });
      expect(resolveApiBaseUrl()).toBe('https://s00wjj2l-8082.inc1.devtunnels.ms/api');

      Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
      NativeModules.SourceCode = { scriptURL: 'http://localhost:8081/index.bundle' };
      expect(resolveApiBaseUrl()).toBe('http://10.0.2.2:8080/api');

      NativeModules.SourceCode = { scriptURL: 'http://192.168.55.106:8081/index.bundle' };
      expect(resolveApiBaseUrl()).toBe('http://192.168.55.106:8080/api');

      process.env.EXPO_PUBLIC_API_BASE_URL = 'http://custom-host:8080';
      expect(resolveApiBaseUrl()).toBe('http://custom-host:8080/api');
      process.env.EXPO_PUBLIC_API_BASE_URL = 'http://custom-host:8080/api/';
      expect(resolveApiBaseUrl()).toBe('http://custom-host:8080/api');
    } finally {
      NativeModules.SourceCode = prevSourceCode;
      Object.defineProperty(globalThis, 'location', {
        configurable: true,
        value: prevLocation,
      });
    }

    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            status: 'UP',
            application: 'FindMyCrew',
            message: 'FindMyCrew Backend is Running!',
            demoEnabled: true,
            database: { connected: true },
          }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        text: async () =>
          JSON.stringify({
            status: 'DOWN',
            code: 'DATABASE_UNAVAILABLE',
            message: 'Database is unavailable.',
            database: { connected: false },
          }),
      }) as unknown as typeof fetch;

    const healthUp = await checkBackendHealth();
    expect(healthUp.reachable).toBe(true);
    expect(healthUp.demoEnabled).toBe(true);
    expect(healthUp.databaseConnected).toBe(true);

    const healthDown = await checkBackendHealth();
    expect(healthDown.reachable).toBe(false);
    expect(healthDown.errorType).toBe('DATABASE_UNAVAILABLE');
  });

  it('clears stored token on logout even if backend is unreachable', async () => {
    await tokenStorage.saveToken('jwt-temp', true);
    globalThis.fetch = jest
      .fn()
      .mockRejectedValueOnce(new Error('Network down')) as unknown as typeof fetch;

    await restAuthApiService.logout();
    expect(await tokenStorage.getToken()).toBeNull();
  });

  it('keeps localhost:8080 for local desktop, upgrades mobile tunnel URLs to HTTPS, and distinguishes CORS from stopped server', async () => {
    const prevLocation = (globalThis as { location?: unknown }).location;
    const prevTunnel = process.env.EXPO_PUBLIC_BACKEND_TUNNEL_URL;
    try {
      process.env.EXPO_PUBLIC_BACKEND_TUNNEL_URL = 'http://api-8080.inc1.devtunnels.ms';

      Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
      Object.defineProperty(globalThis, 'location', {
        configurable: true,
        value: {
          protocol: 'http:',
          hostname: 'localhost',
          origin: 'http://localhost:8081',
        },
      });
      // Desktop localhost:8081 still uses direct local backend localhost:8080
      expect(resolveApiBaseUrl()).toBe('http://localhost:8080/api');

      // Mobile / HTTPS Dev Tunnel uses explicit tunnel URL upgraded safely to https:// (no mixed content)
      Object.defineProperty(globalThis, 'location', {
        configurable: true,
        value: {
          protocol: 'https:',
          hostname: 'web-8081.inc1.devtunnels.ms',
          origin: 'https://web-8081.inc1.devtunnels.ms',
        },
      });
      expect(resolveApiBaseUrl()).toBe('https://api-8080.inc1.devtunnels.ms/api');

      // When cross-origin fetch fails on localhost:8081:
      // Case A: probe rejects -> backend port 8080 is down -> BACKEND_UNAVAILABLE
      Object.defineProperty(globalThis, 'location', {
        configurable: true,
        value: {
          protocol: 'http:',
          hostname: 'localhost',
          origin: 'http://localhost:8081',
        },
      });
      globalThis.fetch = jest
        .fn()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockRejectedValueOnce(new TypeError('Connection refused')) as unknown as typeof fetch;

      await expect(checkBackendHealth()).resolves.toMatchObject({
        reachable: false,
        errorType: 'BACKEND_UNAVAILABLE',
      });

      // Case B: fetch fails + no-cors probe resolves opaque -> backend is UP, blocked by CORS -> CORS_ERROR
      globalThis.fetch = jest
        .fn()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce({ type: 'opaque', ok: false }) as unknown as typeof fetch;

      await expect(checkBackendHealth()).resolves.toMatchObject({
        reachable: false,
        errorType: 'CORS_ERROR',
      });
    } finally {
      if (prevTunnel !== undefined) {
        process.env.EXPO_PUBLIC_BACKEND_TUNNEL_URL = prevTunnel;
      } else {
        delete process.env.EXPO_PUBLIC_BACKEND_TUNNEL_URL;
      }
      Object.defineProperty(globalThis, 'location', {
        configurable: true,
        value: prevLocation,
      });
    }
  });

  it('separates physical Android URL from emulator URL and never uses 10.0.2.2 on physical phones', () => {
    const prevSourceCode = NativeModules.SourceCode;
    try {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
      NativeModules.SourceCode = undefined;

      // Physical Android phone (CPH2707)
      Object.defineProperty(Platform, 'constants', {
        configurable: true,
        value: {
          Brand: 'OnePlus',
          Manufacturer: 'OnePlus',
          Model: 'CPH2707',
          Fingerprint:
            'OnePlus/CPH2707IN/OP6131L1:16/UKQ1.231108.001/V.R4T2.430cd91-1c01564-1c1392c:user/release-keys',
        },
      });
      expect(isAndroidEmulator()).toBe(false);

      // Even without physical env var, a physical device must not fall back to 10.0.2.2.
      expect(resolveApiBaseUrl()).not.toBe('http://10.0.2.2:8080/api');

      process.env.EXPO_PUBLIC_ANDROID_EMULATOR_API_BASE_URL = 'http://10.0.2.2:8080/api';
      process.env.EXPO_PUBLIC_ANDROID_PHYSICAL_API_BASE_URL = 'http://192.168.1.50:8080/api';
      expect(resolveApiBaseUrl()).toBe('http://192.168.1.50:8080/api');
      expect(resolveWsBaseUrl()).toBe('ws://192.168.1.50:8080/ws');

      // Trailing slash on physical device URL is normalized cleanly without double slashes
      process.env.EXPO_PUBLIC_ANDROID_PHYSICAL_API_BASE_URL = 'http://192.168.55.105:8080/api/';
      expect(resolveApiBaseUrl()).toBe('http://192.168.55.105:8080/api');
      expect(resolveWsBaseUrl()).toBe('ws://192.168.55.105:8080/ws');

      // Android emulator
      Object.defineProperty(Platform, 'constants', {
        configurable: true,
        value: {
          Brand: 'google',
          Manufacturer: 'Google',
          Model: 'sdk_gphone64_x86_64',
          Fingerprint: 'google/sdk_gphone64_x86_64/emu64xa:16/BP22.250325.006/123456:userdebug/dev-keys',
        },
      });
      expect(isAndroidEmulator()).toBe(true);
      expect(resolveApiBaseUrl()).toBe('http://10.0.2.2:8080/api');
      expect(resolveWsBaseUrl()).toBe('ws://10.0.2.2:8080/ws');

      // Production override ignores private LAN IPs completely
      process.env.EXPO_PUBLIC_API_BASE_URL = 'https://findmycrew-app-production.up.railway.app/api';
      expect(resolveApiBaseUrl()).toBe('https://findmycrew-app-production.up.railway.app/api');
      expect(resolveWsBaseUrl()).toBe('wss://findmycrew-app-production.up.railway.app/ws');
    } finally {
      NativeModules.SourceCode = prevSourceCode;
    }
  });

  it('configures EAS production to target Railway HTTPS backend and blocks localhost/LAN fallbacks in Android production', async () => {
    const easJson = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../eas.json'), 'utf8')
    ) as {
      build?: {
        production?: {
          env?: Record<string, string>;
          android?: { buildType?: string };
        };
      };
    };

    expect(easJson.build?.production?.env?.EXPO_PUBLIC_API_BASE_URL).toBe(
      'https://findmycrew-app-production.up.railway.app/api'
    );
    expect(easJson.build?.production?.env?.EXPO_PUBLIC_FRONTEND_URL).toBe(
      'https://findmycrew.app'
    );
    expect(easJson.build?.production?.android?.buildType).toBe('app-bundle');

    const prevSourceCode = NativeModules.SourceCode;
    const prevDev = (globalThis as { __DEV__?: boolean }).__DEV__;
    try {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
      NativeModules.SourceCode = { scriptURL: 'http://192.168.55.105:8081/index.bundle' };

      // 1. EXPO_PUBLIC_API_BASE_URL prioritizes Railway HTTPS over emulator, LAN, and tunnel vars
      process.env.EXPO_PUBLIC_API_BASE_URL =
        'https://findmycrew-app-production.up.railway.app';
      process.env.EXPO_PUBLIC_ANDROID_EMULATOR_API_BASE_URL = 'http://10.0.2.2:8080/api';
      process.env.EXPO_PUBLIC_ANDROID_PHYSICAL_API_BASE_URL = 'http://192.168.55.105:8080/api/';
      process.env.EXPO_PUBLIC_BACKEND_TUNNEL_URL = 'https://stale-tunnel.devtunnels.ms/api';

      expect(resolveApiBaseUrl()).toBe(PRODUCTION_API_BASE_URL);
      expect(resolveWsBaseUrl()).toBe('wss://findmycrew-app-production.up.railway.app/ws');
      expect(resolveMediaUrl('/api/media/photo-123')).toBe(
        'https://findmycrew-app-production.up.railway.app/api/media/photo-123'
      );
      expect(
        resolveMediaUrl('http://findmycrew-app-production.up.railway.app/api/media/photo-123')
      ).toBe('https://findmycrew-app-production.up.railway.app/api/media/photo-123');

      // 2. Production profile ignores private LAN/emulator env vars even if present in .env
      delete process.env.EXPO_PUBLIC_API_BASE_URL;
      process.env.EAS_BUILD_PROFILE = 'production';
      expect(resolveApiBaseUrl()).toBe(PRODUCTION_API_BASE_URL);
      expect(resolveWsBaseUrl()).toBe('wss://findmycrew-app-production.up.railway.app/ws');

      // 3. Release runtime (__DEV__ === false) without local dev overrides never falls back to localhost or 10.0.2.2
      delete process.env.EAS_BUILD_PROFILE;
      delete process.env.EXPO_PUBLIC_ANDROID_EMULATOR_API_BASE_URL;
      delete process.env.EXPO_PUBLIC_ANDROID_PHYSICAL_API_BASE_URL;
      delete process.env.EXPO_PUBLIC_BACKEND_TUNNEL_URL;
      NativeModules.SourceCode = undefined;
      (globalThis as { __DEV__?: boolean }).__DEV__ = false;

      expect(resolveApiBaseUrl()).toBe(PRODUCTION_API_BASE_URL);
      expect(resolveWsBaseUrl()).toBe('wss://findmycrew-app-production.up.railway.app/ws');

      // Public production failures report internet diagnostics instead of local port 8080/Wi-Fi guidance
      globalThis.fetch = jest
        .fn()
        .mockRejectedValue(new TypeError('Network request failed')) as unknown as typeof fetch;

      await expect(checkBackendHealth()).resolves.toMatchObject({
        reachable: false,
        baseUrl: PRODUCTION_API_BASE_URL,
        errorType: 'BACKEND_UNAVAILABLE',
        message: expect.not.stringMatching(/Windows Firewall allows TCP 8080|port 8080/i),
      });
    } finally {
      NativeModules.SourceCode = prevSourceCode;
      (globalThis as { __DEV__?: boolean }).__DEV__ = prevDev;
    }
  });

  it('verifies Railway /api/health HTTP 200 UP parsing, transient Android retry, timeout, and no auth header leakage', async () => {
    const prevSourceCode = NativeModules.SourceCode;
    const prevDev = (globalThis as { __DEV__?: boolean }).__DEV__;
    try {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
      NativeModules.SourceCode = undefined;
      (globalThis as { __DEV__?: boolean }).__DEV__ = false;
      process.env.EXPO_PUBLIC_API_BASE_URL =
        'http://findmycrew-app-production.up.railway.app/api/';

      // Public non-private Railway HTTP URL upgrades automatically to HTTPS on Android
      expect(resolveApiBaseUrl()).toBe('https://findmycrew-app-production.up.railway.app/api');

      // Store a stale JWT token and confirm /api/health still sends no Authorization header
      await tokenStorage.saveToken('stale-jwt-should-not-be-sent', true);

      // 1. HTTP 200 JSON with status: "UP"
      const okFetchMock = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            status: 'UP',
            application: 'FindMyCrew',
            message: 'FindMyCrew Backend is Running!',
            database: { connected: true, product: 'PostgreSQL' },
          }),
      });
      globalThis.fetch = okFetchMock as unknown as typeof fetch;

      await expect(checkBackendHealth()).resolves.toMatchObject({
        reachable: true,
        baseUrl: 'https://findmycrew-app-production.up.railway.app/api',
        databaseConnected: true,
        message: 'FindMyCrew Backend is Running!',
      });
      expect(okFetchMock).toHaveBeenCalledTimes(1);
      expect(okFetchMock.mock.calls[0][0]).toBe(
        'https://findmycrew-app-production.up.railway.app/api/health'
      );
      const reqInit = okFetchMock.mock.calls[0][1] as RequestInit;
      expect(reqInit.method).toBe('GET');
      expect((reqInit.headers as Record<string, string>).Authorization).toBeUndefined();

      // 2. Transient Android network error recovers cleanly on /api/health retry
      const retryFetchMock = jest
        .fn()
        .mockRejectedValueOnce(new TypeError('Network request failed'))
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ status: 'UP', application: 'FindMyCrew' }),
        });
      globalThis.fetch = retryFetchMock as unknown as typeof fetch;

      await expect(checkBackendHealth()).resolves.toMatchObject({
        reachable: true,
        baseUrl: 'https://findmycrew-app-production.up.railway.app/api',
        databaseConnected: true,
      });
      expect(retryFetchMock).toHaveBeenCalledTimes(2);

      // 3. Request timeout maps cleanly to TIMEOUT
      globalThis.fetch = jest
        .fn()
        .mockRejectedValue(
          Object.assign(new Error('Aborted'), { name: 'AbortError' })
        ) as unknown as typeof fetch;

      await expect(checkBackendHealth(1200)).resolves.toMatchObject({
        reachable: false,
        baseUrl: 'https://findmycrew-app-production.up.railway.app/api',
        errorType: 'TIMEOUT',
      });

      // 4. Genuine persistent network failure maps to BACKEND_UNAVAILABLE
      globalThis.fetch = jest
        .fn()
        .mockRejectedValue(new TypeError('Network request failed')) as unknown as typeof fetch;

      await expect(checkBackendHealth()).resolves.toMatchObject({
        reachable: false,
        baseUrl: 'https://findmycrew-app-production.up.railway.app/api',
        errorType: 'BACKEND_UNAVAILABLE',
      });

      // 5. Captive portal / HTML returned with HTTP 200 is rejected cleanly
      globalThis.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => '<!doctype html><html><body>Sign in to Wi-Fi</body></html>',
      }) as unknown as typeof fetch;

      await expect(checkBackendHealth()).resolves.toMatchObject({
        reachable: false,
        errorType: 'BACKEND_UNAVAILABLE',
      });
    } finally {
      NativeModules.SourceCode = prevSourceCode;
      (globalThis as { __DEV__?: boolean }).__DEV__ = prevDev;
    }
  });
});
