import { NativeModules, Platform } from 'react-native';
import { restAuthApiService } from '../services/api/restAuthClient';
import {
  ApiRequestError,
  checkBackendHealth,
  getApiErrorBannerTitle,
  resolveApiBaseUrl,
} from '../services/api/httpClient';
import { tokenStorage } from '../services/storage/tokenStorage';

describe('restAuthApiService & JWT tokenStorage', () => {
  const originalFetch = globalThis.fetch;
  const originalEnvUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
  const originalPlatformOS = Platform.OS;

  beforeEach(async () => {
    delete process.env.EXPO_PUBLIC_API_BASE_URL;
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: originalPlatformOS,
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
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: originalPlatformOS,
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
});
