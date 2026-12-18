import { NativeModules, Platform } from 'react-native';
import { BackendHealthResult, DEFAULT_API_CONFIG } from './apiContracts';
import { tokenStorage } from '../storage/tokenStorage';

export type ApiErrorType =
  | 'BACKEND_UNAVAILABLE'
  | 'TUNNEL_UNAVAILABLE'
  | 'CORS_ERROR'
  | 'DATABASE_UNAVAILABLE'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_NOT_FOUND'
  | 'INVALID_REQUEST'
  | 'VALIDATION_ERROR'
  | 'CONFLICT'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'INVALID_INVITATION_CODE'
  | 'INVITATION_EXPIRED'
  | 'INVITATION_REVOKED'
  | 'INVITATION_FULL'
  | 'ADMIN_TRANSFER_REQUIRED'
  | 'EMAIL_DELIVERY_FAILED'
  | 'RESET_TOKEN_EXPIRED'
  | 'RESET_TOKEN_INVALID'
  | 'RESET_TOKEN_USED'
  | 'PASSWORD_REUSED'
  | 'INVALID_CURRENT_PASSWORD'
  | 'EMAIL_IN_USE'
  | 'SAME_EMAIL'
  | 'EMAIL_CHANGE_CODE_INVALID'
  | 'EMAIL_CHANGE_CODE_EXPIRED'
  | 'EMAIL_CHANGE_CODE_USED'
  | 'ROUTE_UNAVAILABLE'
  | 'INVALID_TOKEN'
  | 'TOKEN_EXPIRED'
  | 'TOKEN_REVOKED'
  | 'SESSION_REPLACED'
  | 'RATE_LIMIT_EXCEEDED'
  | 'UNAUTHORIZED'
  | 'INTERNAL_ERROR'
  | 'TIMEOUT'
  | 'UNKNOWN';

export class ApiRequestError extends Error {
  status: number;
  isNetworkError: boolean;
  errorType: ApiErrorType;
  code?: string;
  url?: string;
  validationErrors?: Record<string, string>;

  constructor(
    message: string,
    status = 0,
    isNetworkError = false,
    validationErrors?: Record<string, string>,
    errorType: ApiErrorType = 'UNKNOWN',
    code?: string,
    url?: string
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.isNetworkError = isNetworkError;
    this.validationErrors = validationErrors;
    this.errorType = errorType;
    this.code = code;
    this.url = url;
  }
}

export const PRODUCTION_API_BASE_URL =
  'https://findmycrew-app-production.up.railway.app/api';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '10.0.2.2']);
const TUNNEL_HOST_PATTERNS = [
  /\.devtunnels\.ms$/i,
  /\.ngrok(?:-free)?\.(?:app|io|dev)$/i,
  /\.github\.dev$/i,
  /\.loca\.lt$/i,
  /\.trycloudflare\.com$/i,
  /\.exp\.direct$/i,
];

function formatHostForUrl(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
}

function isTunnelHost(host: string): boolean {
  const clean = host.toLowerCase();
  return TUNNEL_HOST_PATTERNS.some((pattern) => pattern.test(clean));
}

function isPrivateOrLocalHost(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (LOOPBACK_HOSTS.has(clean)) return true;
  if (/^192\.168\.\d+\.\d+$/.test(clean)) return true;
  if (/^10\.\d+\.\d+\.\d+$/.test(clean)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+$/.test(clean)) return true;
  return false;
}

function extractHostFromUrl(rawUrl: string): string | null {
  const match = rawUrl.trim().match(/^https?:\/\/([^/:?#]+|\[[^\]]+\])/i);
  return match ? match[1].toLowerCase() : null;
}

export function normalizeApiBaseUrl(rawUrl: string): string {
  let trimmed = rawUrl.trim().replace(/\/+$/, '');

  // Prevent mixed-content blocking on HTTPS web pages and accidental cleartext HTTP
  // requests to Railway or non-local public hosts in native release builds.
  if (/^http:\/\//i.test(trimmed)) {
    const targetHost = extractHostFromUrl(trimmed);
    const webProtocol =
      Platform.OS === 'web' &&
      typeof globalThis !== 'undefined' &&
      'location' in globalThis
        ? (globalThis as { location?: { protocol?: string } }).location?.protocol
        : undefined;
    const isRailwayProdHost =
      targetHost === 'findmycrew-app-production.up.railway.app';
    const shouldUpgradeOnCurrentPlatform =
      (Platform.OS === 'web' && webProtocol === 'https:') ||
      (Platform.OS !== 'web' && (isRailwayProdHost || isReleaseRuntime()));
    if (shouldUpgradeOnCurrentPlatform && targetHost && !isPrivateOrLocalHost(targetHost)) {
      trimmed = trimmed.replace(/^http:\/\//i, 'https://');
    }
  }

  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
}

function normalizeEndpointPath(path: string): string {
  const prefixed = path.startsWith('/') ? path : `/${path}`;
  return prefixed.startsWith('/api/') || prefixed === '/api'
    ? prefixed.slice(4) || '/'
    : prefixed;
}

function extractNativeMetroOrigin(): {
  protocol: string;
  host: string;
  origin: string;
} | null {
  try {
    const sourceCode = NativeModules?.SourceCode as { scriptURL?: string } | undefined;
    const scriptUrl = sourceCode?.scriptURL;
    if (!scriptUrl) return null;
    const match = scriptUrl.match(/^(https?):\/\/([^/:?#]+|\[[^\]]+\])(?::(\d+))?/i);
    if (!match) return null;
    const protocol = match[1].toLowerCase();
    const host = match[2].replace(/^\[|\]$/g, '');
    const port = match[3] ? `:${match[3]}` : '';
    return {
      protocol,
      host,
      origin: `${protocol}://${formatHostForUrl(host)}${port}`,
    };
  } catch {
    return null;
  }
}

const ANDROID_EMULATOR_SIGNAL_REGEX =
  /sdk_gphone|google_sdk|android sdk built for|emulator|simulator|\b(ranchu|goldfish|vbox86|genymotion|droid4x|bluestacks|ldplayer|nox)\b/i;

export function isAndroidEmulator(): boolean {
  if (Platform.OS !== 'android') {
    return false;
  }

  const constants = (Platform.constants ?? {}) as {
    Brand?: unknown;
    Manufacturer?: unknown;
    Model?: unknown;
    Fingerprint?: unknown;
    Hardware?: unknown;
    Product?: unknown;
  };

  const entries = [
    constants.Brand,
    constants.Manufacturer,
    constants.Model,
    constants.Fingerprint,
    constants.Hardware,
    constants.Product,
  ]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .map((value) => value.trim());

  if (entries.length === 0) {
    // Synthetic test environments mocking Platform.OS = 'android' without Build constants default to emulator.
    return true;
  }

  if (
    typeof constants.Fingerprint === 'string' &&
    /^(generic|unknown)/i.test(constants.Fingerprint.trim())
  ) {
    return true;
  }
  if (typeof constants.Brand === 'string' && /^(generic|unknown)$/i.test(constants.Brand.trim())) {
    return true;
  }
  if (
    typeof constants.Manufacturer === 'string' &&
    /^(generic|unknown)$/i.test(constants.Manufacturer.trim())
  ) {
    return true;
  }

  return entries.some((value) => ANDROID_EMULATOR_SIGNAL_REGEX.test(value));
}

function isExplicitProductionProfile(): boolean {
  const profile = (
    process.env.EAS_BUILD_PROFILE ||
    process.env.EXPO_PUBLIC_APP_ENV ||
    ''
  )
    .trim()
    .toLowerCase();
  return profile === 'production';
}

function isReleaseRuntime(): boolean {
  if (typeof __DEV__ === 'boolean') {
    return !__DEV__;
  }
  return process.env.NODE_ENV === 'production';
}

export function resolveApiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (configured && configured.trim().length > 0) {
    return normalizeApiBaseUrl(configured);
  }

  if (Platform.OS === 'android' && isExplicitProductionProfile()) {
    return PRODUCTION_API_BASE_URL;
  }

  const configuredTunnelBackend =
    process.env.EXPO_PUBLIC_BACKEND_TUNNEL_URL?.trim() ||
    process.env.EXPO_PUBLIC_MOBILE_API_BASE_URL?.trim() ||
    '';

  if (Platform.OS === 'web') {
    const webLoc =
      typeof globalThis !== 'undefined' && 'location' in globalThis
        ? (globalThis as {
            location?: { protocol?: string; hostname?: string; origin?: string };
          }).location
        : undefined;

    const webHost =
      typeof webLoc?.hostname === 'string' ? webLoc.hostname.trim() : '';
    const webProtocol =
      typeof webLoc?.protocol === 'string' ? webLoc.protocol.trim() : '';
    const webOrigin =
      typeof webLoc?.origin === 'string' &&
      webLoc.origin !== 'null' &&
      webLoc.origin.trim().length > 0
        ? webLoc.origin.trim().replace(/\/+$/, '')
        : '';

    if (webHost.length > 0) {
      const isRemoteOrTunnelWeb =
        Boolean(webOrigin) &&
        (webProtocol === 'https:' ||
          isTunnelHost(webHost) ||
          !isPrivateOrLocalHost(webHost));

      if (isRemoteOrTunnelWeb) {
        // Use explicit HTTPS backend Dev Tunnel URL if provided, otherwise use
        // the same-origin Metro /api proxy forwarding safely to 127.0.0.1:8080.
        if (configuredTunnelBackend) {
          return normalizeApiBaseUrl(configuredTunnelBackend);
        }
        return `${webOrigin}/api`;
      }
      return `http://${formatHostForUrl(webHost)}:8080/api`;
    }
    return DEFAULT_API_CONFIG.restBaseUrl;
  }

  const metroInfo = extractNativeMetroOrigin();
  if (metroInfo) {
    if (metroInfo.protocol === 'https' || isTunnelHost(metroInfo.host)) {
      if (configuredTunnelBackend) {
        return normalizeApiBaseUrl(configuredTunnelBackend);
      }
      return `${metroInfo.origin}/api`;
    }
    if (!LOOPBACK_HOSTS.has(metroInfo.host.toLowerCase())) {
      return `http://${formatHostForUrl(metroInfo.host)}:8080/api`;
    }
  }

  if (Platform.OS === 'android') {
    if (isAndroidEmulator()) {
      const configuredEmulatorBackend =
        process.env.EXPO_PUBLIC_ANDROID_EMULATOR_API_BASE_URL?.trim() || '';
      if (configuredEmulatorBackend) {
        return normalizeApiBaseUrl(configuredEmulatorBackend);
      }
      if (configuredTunnelBackend) {
        return normalizeApiBaseUrl(configuredTunnelBackend);
      }
      if (isReleaseRuntime()) {
        return PRODUCTION_API_BASE_URL;
      }
      return 'http://10.0.2.2:8080/api';
    }

    const configuredPhysicalBackend =
      process.env.EXPO_PUBLIC_ANDROID_PHYSICAL_API_BASE_URL?.trim() || '';
    if (configuredPhysicalBackend) {
      return normalizeApiBaseUrl(configuredPhysicalBackend);
    }
    if (configuredTunnelBackend) {
      return normalizeApiBaseUrl(configuredTunnelBackend);
    }
    if (isReleaseRuntime()) {
      return PRODUCTION_API_BASE_URL;
    }
    // Never fall back to 10.0.2.2 on a physical Android device.
    return DEFAULT_API_CONFIG.restBaseUrl;
  }

  if (configuredTunnelBackend) {
    return normalizeApiBaseUrl(configuredTunnelBackend);
  }
  return DEFAULT_API_CONFIG.restBaseUrl;
}

function extractOrigin(url: string): string | null {
  const match = url.match(/^(https?:\/\/[^/?#]+)/i);
  return match ? match[1].toLowerCase() : null;
}

function classifyHttpError(
  status: number,
  code?: string,
  validationErrors?: Record<string, string>,
  fallbackMessage?: string,
  rawText?: string,
  isTunnelRequest = false
): { errorType: ApiErrorType; message: string } {
  const looksLikeHtmlGateway =
    Boolean(rawText) && /^\s*<!doctype|^\s*<html/i.test(rawText ?? '');

  if (
    isTunnelRequest &&
    (status === 502 ||
      status === 504 ||
      status === 407 ||
      looksLikeHtmlGateway)
  ) {
    return {
      errorType: 'TUNNEL_UNAVAILABLE',
      message:
        'Development tunnel gateway is unreachable or requires authentication. Verify the tunnel is active or use the local development URL.',
    };
  }
  if (code === 'BACKEND_UNAVAILABLE') {
    return {
      errorType: 'BACKEND_UNAVAILABLE',
      message:
        fallbackMessage ??
        'Unable to reach the FindMyCrew backend server on port 8080.',
    };
  }
  if (code === 'EMAIL_DELIVERY_FAILED') {
    return {
      errorType: 'EMAIL_DELIVERY_FAILED',
      message:
        fallbackMessage ??
        "We couldn't send the reset email. Please try again later.",
    };
  }
  if (code === 'RESET_TOKEN_EXPIRED') {
    return {
      errorType: 'RESET_TOKEN_EXPIRED',
      message:
        fallbackMessage ??
        'This reset code has expired. Request a new code.',
    };
  }
  if (code === 'RESET_TOKEN_INVALID' || code === 'RESET_TOKEN_USED') {
    return {
      errorType: code,
      message:
        fallbackMessage ??
        'This reset code is invalid or has already been used.',
    };
  }
  if (code === 'PASSWORD_REUSED') {
    return {
      errorType: 'PASSWORD_REUSED',
      message:
        fallbackMessage ??
        'You have already used this password. Choose a different password.',
    };
  }
  if (code === 'DATABASE_UNAVAILABLE' || status === 503) {
    return {
      errorType: 'DATABASE_UNAVAILABLE',
      message:
        fallbackMessage ??
        'Database is currently unavailable. Please verify PostgreSQL or the configured database is running.',
    };
  }
  if (code === 'TOKEN_EXPIRED') {
    return {
      errorType: 'TOKEN_EXPIRED',
      message: fallbackMessage ?? 'Your session has expired. Please sign in again.',
    };
  }
  if (code === 'TOKEN_REVOKED') {
    return {
      errorType: 'TOKEN_REVOKED',
      message:
        fallbackMessage ??
        'Your session was signed out or revoked. Please sign in again.',
    };
  }
  if (code === 'SESSION_REPLACED') {
    return {
      errorType: 'SESSION_REPLACED',
      message:
        fallbackMessage ??
        'Your account was logged in on another device. You have been logged out.',
    };
  }
  if (code === 'INVALID_TOKEN') {
    return {
      errorType: 'INVALID_TOKEN',
      message:
        fallbackMessage ?? 'Your authentication token is invalid. Please sign in again.',
    };
  }
  if (status === 429 || code === 'RATE_LIMIT_EXCEEDED') {
    return {
      errorType: 'RATE_LIMIT_EXCEEDED',
      message:
        fallbackMessage ??
        'Too many requests from this device. Please wait a moment and try again.',
    };
  }
  if (code === 'INVALID_CREDENTIALS') {
    return {
      errorType: 'INVALID_CREDENTIALS',
      message: fallbackMessage ?? 'Invalid email or password.',
    };
  }
  if (code === 'ACCOUNT_NOT_FOUND') {
    return {
      errorType: 'ACCOUNT_NOT_FOUND',
      message:
        fallbackMessage ??
        'No FindMyCrew account was found for that email address.',
    };
  }
  if (status === 401 || code === 'UNAUTHORIZED') {
    return {
      errorType: 'UNAUTHORIZED',
      message:
        fallbackMessage ?? 'Authentication required. Please sign in again.',
    };
  }
  if (
    status === 403 ||
    code === 'ROOM_ACCESS_DENIED' ||
    code === 'ADMIN_REQUIRED' ||
    code === 'FORBIDDEN' ||
    code === 'INVITATION_FOR_OTHER_USER' ||
    code === 'DEMO_UNAVAILABLE'
  ) {
    return {
      errorType: 'FORBIDDEN',
      message:
        fallbackMessage ?? 'You do not have permission to perform this action.',
    };
  }
  if (
    status === 404 ||
    code === 'ROOM_NOT_FOUND' ||
    code === 'ROOM_INACTIVE' ||
    code === 'INVITATION_NOT_FOUND' ||
    code === 'MEMBER_NOT_FOUND' ||
    code === 'NOT_FOUND'
  ) {
    return {
      errorType: 'NOT_FOUND',
      message:
        fallbackMessage ?? 'The requested resource could not be found.',
    };
  }
  if (code === 'INVALID_CURRENT_PASSWORD') {
    return {
      errorType: 'INVALID_CURRENT_PASSWORD',
      message: fallbackMessage ?? 'Current password is incorrect.',
    };
  }
  if (code === 'EMAIL_IN_USE') {
    return {
      errorType: 'EMAIL_IN_USE',
      message: fallbackMessage ?? 'An account with this email already exists.',
    };
  }
  if (code === 'SAME_EMAIL') {
    return {
      errorType: 'SAME_EMAIL',
      message:
        fallbackMessage ??
        'New email address must be different from your current email.',
    };
  }
  if (code === 'EMAIL_CHANGE_CODE_INVALID') {
    return {
      errorType: 'EMAIL_CHANGE_CODE_INVALID',
      message:
        fallbackMessage ??
        'This verification code is invalid or has already been used.',
    };
  }
  if (code === 'EMAIL_CHANGE_CODE_EXPIRED') {
    return {
      errorType: 'EMAIL_CHANGE_CODE_EXPIRED',
      message:
        fallbackMessage ??
        'This verification code has expired. Request a new code.',
    };
  }
  if (code === 'EMAIL_CHANGE_CODE_USED') {
    return {
      errorType: 'EMAIL_CHANGE_CODE_USED',
      message:
        fallbackMessage ??
        'This verification code is invalid or has already been used.',
    };
  }
  if (code === 'ROUTE_UNAVAILABLE' || code === 'ROUTING_UNAVAILABLE') {
    return {
      errorType: 'ROUTE_UNAVAILABLE',
      message:
        fallbackMessage ??
        'Destination is unreachable by road for the selected travel mode.',
    };
  }
  if (status === 409 || code === 'CONFLICT' || code === 'ALREADY_MEMBER') {
    return {
      errorType: 'CONFLICT',
      message:
        fallbackMessage ?? 'A conflicting record already exists.',
    };
  }
  if (code === 'INVALID_INVITATION_CODE') {
    return {
      errorType: 'INVALID_INVITATION_CODE',
      message:
        fallbackMessage ?? 'Invalid invitation code. Verify the code and try again.',
    };
  }
  if (code === 'INVITATION_EXPIRED') {
    return {
      errorType: 'INVITATION_EXPIRED',
      message:
        fallbackMessage ?? 'This invitation code has expired. Ask an admin for a new code.',
    };
  }
  if (code === 'INVITATION_REVOKED') {
    return {
      errorType: 'INVITATION_REVOKED',
      message:
        fallbackMessage ?? 'This invitation code has been revoked.',
    };
  }
  if (code === 'INVITATION_FULL') {
    return {
      errorType: 'INVITATION_FULL',
      message:
        fallbackMessage ?? 'This invitation code has reached its maximum number of uses.',
    };
  }
  if (
    code === 'ADMIN_TRANSFER_REQUIRED' ||
    code === 'CANNOT_REMOVE_LAST_ADMIN' ||
    code === 'CANNOT_DEMOTE_LAST_ADMIN'
  ) {
    return {
      errorType: 'ADMIN_TRANSFER_REQUIRED',
      message:
        fallbackMessage ?? 'Transfer administrator privileges to another member first.',
    };
  }
  if (
    code === 'VALIDATION_ERROR' ||
    (validationErrors && Object.keys(validationErrors).length > 0)
  ) {
    const firstFieldMsg = validationErrors
      ? Object.values(validationErrors)[0]
      : undefined;
    return {
      errorType: 'VALIDATION_ERROR',
      message: fallbackMessage ?? firstFieldMsg ?? 'One or more fields are invalid.',
    };
  }
  if (status === 400 || status === 422 || code === 'INVALID_REQUEST') {
    return {
      errorType: 'INVALID_REQUEST',
      message: fallbackMessage ?? 'Invalid request payload.',
    };
  }
  if (status >= 500 || code === 'INTERNAL_ERROR') {
    return {
      errorType: 'INTERNAL_ERROR',
      message:
        fallbackMessage ?? 'An internal server error occurred. Please try again shortly.',
    };
  }
  return {
    errorType: 'UNKNOWN',
    message: fallbackMessage ?? `Request failed with status ${status}.`,
  };
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  authenticated?: boolean;
  timeoutMs?: number;
  accept?: string;
}

export interface AuthSessionRotationPayload {
  accessToken: string;
  refreshToken: string | null;
}

export interface AuthSessionEventListener {
  onTokensRotated?: (payload: AuthSessionRotationPayload) => void;
  onSessionInvalidated?: (reason: string) => void;
}

const authSessionListeners = new Set<AuthSessionEventListener>();
let inFlightRefreshPromise: Promise<string | null> | null = null;

export function subscribeAuthSessionEvents(
  listener: AuthSessionEventListener
): () => void {
  authSessionListeners.add(listener);
  return () => {
    authSessionListeners.delete(listener);
  };
}

function notifyTokensRotated(payload: AuthSessionRotationPayload) {
  authSessionListeners.forEach((listener) => {
    try {
      listener.onTokensRotated?.(payload);
    } catch {
      // Ignore subscriber errors
    }
  });
}

function notifySessionInvalidated(reason: string) {
  authSessionListeners.forEach((listener) => {
    try {
      listener.onSessionInvalidated?.(reason);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export async function refreshAccessTokenSingleFlight(): Promise<string | null> {
  if (inFlightRefreshPromise) {
    return inFlightRefreshPromise;
  }
  inFlightRefreshPromise = (async () => {
    const refreshToken = await tokenStorage.getRefreshToken();
    if (!refreshToken) {
      return null;
    }
    const baseUrl = resolveApiBaseUrl();
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), DEFAULT_API_CONFIG.timeoutMs);
    try {
      const response = await fetch(`${baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ refreshToken }),
        signal: controller.signal,
      });
      const rawText = await response.text();
      let parsed: Record<string, unknown> | null = null;
      if (rawText) {
        try {
          parsed = JSON.parse(rawText) as Record<string, unknown>;
        } catch {
          parsed = null;
        }
      }
      if (!response.ok || !parsed || typeof parsed.accessToken !== 'string') {
        if (response.status === 401 || response.status === 403) {
          await tokenStorage.clearToken();
          const errCode = parsed && typeof parsed.code === 'string' ? parsed.code : null;
          const msg =
            (parsed && typeof parsed.message === 'string' && parsed.message) ||
            (errCode === 'SESSION_REPLACED'
              ? 'Your account was logged in on another device. You have been logged out.'
              : 'Your session expired or was signed out. Please sign in again.');
          notifySessionInvalidated(msg);
        }
        return null;
      }
      const nextAccess = parsed.accessToken;
      const nextRefresh =
        typeof parsed.refreshToken === 'string' ? parsed.refreshToken : refreshToken;
      const remember = await tokenStorage.getRememberSession();
      await tokenStorage.saveTokens(nextAccess, nextRefresh, remember);
      notifyTokensRotated({ accessToken: nextAccess, refreshToken: nextRefresh });
      return nextAccess;
    } catch {
      return null;
    } finally {
      clearTimeout(timeoutHandle);
    }
  })().finally(() => {
    inFlightRefreshPromise = null;
  });

  return inFlightRefreshPromise;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  const {
    method = 'GET',
    body,
    authenticated = false,
    timeoutMs = DEFAULT_API_CONFIG.timeoutMs,
    accept = 'application/json',
  } = options;

  const baseUrl = resolveApiBaseUrl();
  const normalizedPath = normalizeEndpointPath(path);
  const url = `${baseUrl}${normalizedPath}`;
  const isTunnelRequest = (() => {
    const match = baseUrl.match(/^https?:\/\/([^/:]+)/i);
    return match ? isTunnelHost(match[1]) : false;
  })();

  const headers: Record<string, string> = {
    Accept: accept,
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (authenticated) {
    const token = await tokenStorage.getToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const performFetchWithTransientGetRetry = async (): Promise<Response> => {
    try {
      return await fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
    } catch (firstErr) {
      const isTimeoutAbort =
        firstErr instanceof Error && firstErr.name === 'AbortError';
      if (
        Platform.OS !== 'web' &&
        method === 'GET' &&
        !isTimeoutAbort
      ) {
        await new Promise((r) => setTimeout(r, 350));
        return fetch(url, {
          method,
          headers,
          body: undefined,
          signal: controller.signal,
        });
      }
      throw firstErr;
    }
  };

  try {
    const response = await performFetchWithTransientGetRetry();

    const text = await response.text();
    let parsedJson: unknown = null;
    if (text) {
      try {
        parsedJson = JSON.parse(text.replace(/^\uFEFF/, '').trim());
      } catch {
        parsedJson = null;
      }
    }

    if (!response.ok) {
      const errorBody = parsedJson as {
        code?: string;
        message?: string;
        validationErrors?: Record<string, string>;
      } | null;

      if (
        response.status === 401 &&
        authenticated &&
        (errorBody?.code === 'SESSION_REPLACED' || errorBody?.code === 'TOKEN_REVOKED') &&
        !path.startsWith('/auth/login') &&
        !path.startsWith('/auth/register') &&
        !path.startsWith('/auth/demo')
      ) {
        const classifiedImmediate = classifyHttpError(
          response.status,
          errorBody?.code,
          errorBody?.validationErrors,
          errorBody?.message,
          text,
          isTunnelRequest
        );
        await tokenStorage.clearToken();
        notifySessionInvalidated(classifiedImmediate.message);
        throw new ApiRequestError(
          classifiedImmediate.message,
          response.status,
          false,
          errorBody?.validationErrors,
          classifiedImmediate.errorType,
          errorBody?.code,
          url
        );
      }

      if (
        response.status === 401 &&
        authenticated &&
        !(options as RequestOptions & { _retriedAfterRefresh?: boolean })
          ._retriedAfterRefresh &&
        !path.startsWith('/auth/refresh') &&
        !path.startsWith('/auth/login') &&
        !path.startsWith('/auth/register') &&
        !path.startsWith('/auth/logout') &&
        !path.startsWith('/auth/demo')
      ) {
        const refreshedAccessToken = await refreshAccessTokenSingleFlight();
        if (refreshedAccessToken) {
          return apiRequest<T>(path, {
            ...options,
            _retriedAfterRefresh: true,
          } as RequestOptions);
        }
      }

      const classified = classifyHttpError(
        response.status,
        errorBody?.code,
        errorBody?.validationErrors,
        errorBody?.message,
        text,
        isTunnelRequest
      );

      throw new ApiRequestError(
        classified.message,
        response.status,
        classified.errorType === 'BACKEND_UNAVAILABLE' ||
          classified.errorType === 'TUNNEL_UNAVAILABLE',
        errorBody?.validationErrors,
        classified.errorType,
        errorBody?.code,
        url
      );
    }

    return (parsedJson !== null ? parsedJson : text) as T;
  } catch (err) {
    if (err instanceof ApiRequestError) {
      throw err;
    }
    const baseHost = extractHostFromUrl(baseUrl);
    const isLocalOrLanTarget = Boolean(baseHost && isPrivateOrLocalHost(baseHost));

    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiRequestError(
        isLocalOrLanTarget
          ? `Connection timed out waiting for the FindMyCrew backend at ${baseUrl}. Ensure the server is responsive on port 8080.`
          : `Connection timed out waiting for the FindMyCrew server at ${baseUrl}. Check your internet connection and try again.`,
        0,
        true,
        undefined,
        'TIMEOUT',
        'TIMEOUT',
        url
      );
    }

    const isOffline =
      typeof navigator !== 'undefined' && navigator.onLine === false;

    if (isOffline) {
      throw new ApiRequestError(
        'No network connection detected on this device. Reconnect and try again.',
        0,
        true,
        undefined,
        'BACKEND_UNAVAILABLE',
        'BACKEND_UNAVAILABLE',
        url
      );
    }

    if (isTunnelRequest) {
      throw new ApiRequestError(
        `Unable to reach the FindMyCrew development tunnel at ${baseUrl}. Ensure the tunnel is active and forwarding to the backend.`,
        0,
        true,
        undefined,
        'TUNNEL_UNAVAILABLE',
        'TUNNEL_UNAVAILABLE',
        url
      );
    }

    const webOrigin =
      Platform.OS === 'web' &&
      typeof globalThis !== 'undefined' &&
      'location' in globalThis
        ? (globalThis as { location?: { origin?: string } }).location?.origin
            ?.toLowerCase() ?? null
        : null;
    const targetOrigin = extractOrigin(baseUrl);
    if (webOrigin && targetOrigin && webOrigin !== targetOrigin && webOrigin !== 'null') {
      // Probe with mode: 'no-cors' so we distinguish a stopped backend (ECONNREFUSED)
      // from a genuine CORS policy rejection while backend is running.
      let serverReachableDespiteCors = false;
      try {
        const probeController = new AbortController();
        const probeTimer = setTimeout(() => probeController.abort(), 1500);
        try {
          const probeRes = await fetch(`${baseUrl}/health`, {
            method: 'GET',
            mode: 'no-cors',
            signal: probeController.signal,
          });
          serverReachableDespiteCors = Boolean(
            probeRes && (probeRes.type === 'opaque' || probeRes.ok)
          );
        } finally {
          clearTimeout(probeTimer);
        }
      } catch {
        serverReachableDespiteCors = false;
      }

      if (serverReachableDespiteCors) {
        throw new ApiRequestError(
          `Cross-origin request from ${webOrigin} to ${baseUrl} was blocked by CORS. Ensure Spring Boot allows ${webOrigin} in CORS configuration.`,
          0,
          true,
          undefined,
          'CORS_ERROR',
          'CORS_ERROR',
          url
        );
      }

      throw new ApiRequestError(
        `Unable to reach the FindMyCrew backend at ${baseUrl}. Ensure the Spring Boot server is running on port 8080.`,
        0,
        true,
        undefined,
        'BACKEND_UNAVAILABLE',
        'BACKEND_UNAVAILABLE',
        url
      );
    }

    throw new ApiRequestError(
      isLocalOrLanTarget
        ? `Unable to reach the FindMyCrew backend at ${baseUrl}. Ensure your laptop & Spring Boot API are running on port 8080, Windows Firewall allows TCP 8080, and this phone is on the same Wi-Fi.`
        : `Unable to reach the FindMyCrew server at ${baseUrl}. Check your internet connection and try again.`,
      0,
      true,
      undefined,
      'BACKEND_UNAVAILABLE',
      'BACKEND_UNAVAILABLE',
      url
    );
  } finally {
    clearTimeout(timer);
  }
}

interface HealthEndpointJson {
  status?: string;
  application?: string;
  message?: string;
  demoEnabled?: boolean;
  database?: {
    connected?: boolean;
  };
}

export async function checkBackendHealth(
  timeoutMs = DEFAULT_API_CONFIG.timeoutMs
): Promise<BackendHealthResult> {
  const baseUrl = resolveApiBaseUrl();
  try {
    const payload = await apiRequest<HealthEndpointJson | string>('/health', {
      method: 'GET',
      authenticated: false,
      timeoutMs,
      accept: 'application/json, text/plain',
    });
    if (typeof payload === 'string') {
      const trimmed = payload.trim();
      if (/^\s*<!doctype|^\s*<html/i.test(trimmed)) {
        return {
          reachable: false,
          baseUrl,
          message: `Unexpected HTML response from ${baseUrl}/health. Check internet or captive portal connectivity.`,
          errorType: 'BACKEND_UNAVAILABLE',
        };
      }
      return {
        reachable: true,
        baseUrl,
        message: trimmed || 'FindMyCrew Backend is Running!',
      };
    }
    const normalizedStatus =
      typeof payload?.status === 'string'
        ? payload.status.trim().toUpperCase()
        : '';
    const isStatusUp = normalizedStatus === 'UP';
    const isStatusDown = normalizedStatus === 'DOWN';
    const dbConnected =
      typeof payload?.database?.connected === 'boolean'
        ? payload.database.connected
        : isStatusUp;

    if (isStatusDown) {
      return {
        reachable: false,
        baseUrl,
        message:
          payload?.message ??
          'FindMyCrew backend is running, but the database is unavailable.',
        errorType: 'DATABASE_UNAVAILABLE',
        demoEnabled: payload?.demoEnabled,
        databaseConnected: false,
      };
    }

    return {
      reachable: true,
      baseUrl,
      message: payload?.message ?? 'FindMyCrew Backend is Running!',
      demoEnabled: payload?.demoEnabled,
      databaseConnected: dbConnected,
    };
  } catch (err) {
    if (err instanceof ApiRequestError) {
      return {
        reachable: false,
        baseUrl,
        message: err.message,
        errorType: err.errorType,
        demoEnabled: err.errorType === 'DATABASE_UNAVAILABLE' ? false : undefined,
        databaseConnected: err.errorType === 'DATABASE_UNAVAILABLE' ? false : undefined,
      };
    }
    return {
      reachable: false,
      baseUrl,
      message: `Unable to reach the FindMyCrew backend at ${baseUrl}.`,
      errorType: 'BACKEND_UNAVAILABLE',
    };
  }
}

export function getApiErrorBannerTitle(
  error: unknown,
  defaultTitle = 'Request Error'
): string {
  if (!(error instanceof ApiRequestError)) {
    return defaultTitle;
  }
  switch (error.errorType) {
    case 'BACKEND_UNAVAILABLE':
      return 'Backend Server Unreachable';
    case 'TUNNEL_UNAVAILABLE':
      return 'Development Tunnel Unavailable';
    case 'CORS_ERROR':
      return 'CORS / Connection Blocked';
    case 'DATABASE_UNAVAILABLE':
      return 'Database Unavailable';
    case 'TIMEOUT':
      return 'Network Timeout';
    case 'TOKEN_EXPIRED':
      return 'Session Expired';
    case 'TOKEN_REVOKED':
      return 'Session Signed Out';
    case 'SESSION_REPLACED':
      return 'Signed Out';
    case 'RATE_LIMIT_EXCEEDED':
      return 'Too Many Requests';
    case 'INVALID_TOKEN':
      return 'Invalid Session Token';
    case 'ACCOUNT_NOT_FOUND':
      return 'Account Not Found';
    case 'INVALID_CREDENTIALS':
    case 'UNAUTHORIZED':
      return 'Incorrect Email or Password';
    case 'FORBIDDEN':
      return 'Insufficient Permissions';
    case 'NOT_FOUND':
      return 'Room Not Found';
    case 'INVALID_INVITATION_CODE':
      return 'Invalid Invitation Code';
    case 'INVITATION_EXPIRED':
      return 'Invitation Expired';
    case 'INVITATION_REVOKED':
      return 'Invitation Revoked';
    case 'INVITATION_FULL':
      return 'Usage Limit Reached';
    case 'ADMIN_TRANSFER_REQUIRED':
      return 'Admin Transfer Required';
    case 'EMAIL_DELIVERY_FAILED':
      return 'Email Delivery Failed';
    case 'RESET_TOKEN_EXPIRED':
      return 'Reset Code Expired';
    case 'RESET_TOKEN_INVALID':
    case 'RESET_TOKEN_USED':
      return 'Invalid Reset Code';
    case 'PASSWORD_REUSED':
      return 'Password Already Used';
    case 'VALIDATION_ERROR':
    case 'INVALID_REQUEST':
    case 'CONFLICT':
      return 'Invalid Request';
    case 'INTERNAL_ERROR':
      return 'Server Internal Error';
    default:
      return defaultTitle;
  }
}

export function resolveMediaUrl(rawUrl?: string | null): string | null {
  if (!rawUrl) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }
  const apiBase = resolveApiBaseUrl().replace(/\/+$/, '');
  const origin = apiBase.endsWith('/api') ? apiBase.slice(0, -4) : apiBase;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('http://') && apiBase.toLowerCase().startsWith('https://')) {
    const mediaHost = extractHostFromUrl(trimmed);
    const apiHost = extractHostFromUrl(apiBase);
    if (mediaHost && apiHost && mediaHost === apiHost) {
      return trimmed.replace(/^http:\/\//i, 'https://');
    }
  }
  if (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('file://') ||
    lower.startsWith('content://') ||
    lower.startsWith('blob:') ||
    lower.startsWith('data:')
  ) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    return `${origin}${trimmed}`;
  }
  return `${origin}/${trimmed}`;
}

export function resolveWsBaseUrl(): string {
  const explicitWs = process.env.EXPO_PUBLIC_WS_URL?.trim();
  if (explicitWs) {
    return explicitWs.replace(/\/+$/, '');
  }

  const apiBase = resolveApiBaseUrl();
  if (apiBase.startsWith('/')) {
    const win = globalThis as unknown as {
      location?: { protocol?: string; host?: string };
    };
    const host = win.location?.host?.trim();
    if (host) {
      const wsProto = win.location?.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${host}/ws`;
    }
    return 'ws://localhost:8080/ws';
  }

  const normalized = apiBase.replace(/\/+$/, '');
  const withoutApi = normalized.endsWith('/api')
    ? normalized.slice(0, -4)
    : normalized;
  const wsOrigin = withoutApi
    .replace(/^https:\/\//i, 'wss://')
    .replace(/^http:\/\//i, 'ws://');

  return `${wsOrigin}/ws`;
}
