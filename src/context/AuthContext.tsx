import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import { User } from '../types';
import {
  ApiRequestError,
  backgroundLocationCoordinator,
  ForgotPasswordResponseDto,
  locationApiService,
  locationWebSocketClient,
  peekPendingInviteCode,
  resolveApiBaseUrl,
  restAuthApiService,
  smartNotificationService,
  subscribeAuthSessionEvents,
  tokenStorage,
} from '../services';

interface LoginInput {
  email: string;
  password: string;
  rememberMe: boolean;
}

interface RegisterInput {
  fullName: string;
  username: string;
  email: string;
  password: string;
  avatarColor?: string;
  profileImageUrl?: string | null;
  bio?: string;
  termsAccepted?: boolean;
}

interface UpdateProfileInput {
  fullName: string;
  username: string;
  bio?: string;
  avatarColor?: string;
  profileImageUrl?: string | null;
  sharingPrecision?: 'PRECISE' | 'APPROXIMATE';
}

interface AuthContextValue {
  user: User | null;
  isAuthenticated: boolean;
  isRestoringSession: boolean;
  hasCompletedOnboarding: boolean;
  rememberMe: boolean;
  isLoading: boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  completeOnboarding: () => void;
  login: (input: LoginInput) => Promise<User>;
  demoLogin: (rememberMe?: boolean) => Promise<User>;
  register: (input: RegisterInput) => Promise<User>;
  requestPasswordReset: (email: string) => Promise<ForgotPasswordResponseDto>;
  validateResetToken: (token: string) => Promise<string>;
  resetPassword: (token: string, newPassword: string) => Promise<string>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<string>;
  requestEmailChange: (
    currentPassword: string,
    newEmail: string
  ) => Promise<ForgotPasswordResponseDto>;
  confirmEmailChange: (code: string) => Promise<User>;
  updateProfile: (input: UpdateProfileInput) => Promise<User>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState(true);
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const forceInvalidatingRef = useRef(false);
  const activeUserIdRef = useRef<string | null>(null);
  activeUserIdRef.current = user?.id ?? null;

  const forceEndSession = useCallback(async (reason: string) => {
    if (forceInvalidatingRef.current) {
      return;
    }
    forceInvalidatingRef.current = true;
    backgroundLocationCoordinator.stop?.().catch(() => undefined);
    await locationWebSocketClient.disconnect?.(true).catch(() => undefined);
    await tokenStorage.clearToken().catch(() => undefined);
    const shouldShowNotice = Boolean(activeUserIdRef.current);
    activeUserIdRef.current = null;
    setUser(null);
    if (shouldShowNotice) {
      setSessionNotice(reason);
      setHasCompletedOnboarding(true);
    }
  }, []);

  const syncNativeAuthState = useCallback(async () => {
    if (Platform.OS === 'web') return;
    const [token, refreshToken] = await Promise.all([
      tokenStorage.getToken().catch(() => null),
      tokenStorage.getRefreshToken?.().catch(() => null) ??
        Promise.resolve(null),
    ]);
    if (!token) return;
    await backgroundLocationCoordinator
      .syncAuthConfig?.(resolveApiBaseUrl(), token, refreshToken)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      try {
        void peekPendingInviteCode();
        void syncNativeAuthState();
        const existingToken = await tokenStorage.getToken();
        if (!existingToken) return;
        const currentUser = await restAuthApiService.getCurrentUser();
        if (active) {
          forceInvalidatingRef.current = false;
          setUser(currentUser);
          setHasCompletedOnboarding(true);
        }
        await syncNativeAuthState();
      } catch (err) {
        if (
          err instanceof ApiRequestError &&
          (err.status === 401 ||
            err.errorType === 'TOKEN_EXPIRED' ||
            err.errorType === 'UNAUTHORIZED')
        ) {
          await tokenStorage.clearToken();
          if (active && err.errorType === 'TOKEN_EXPIRED') {
            setSessionNotice('Your session has expired. Please sign in again.');
            setHasCompletedOnboarding(true);
          }
        }
      } finally {
        if (active) {
          setIsRestoringSession(false);
        }
      }
    };
    restoreSession();
    return () => {
      active = false;
    };
  }, [syncNativeAuthState]);

  useEffect(() => {
    const syncNativeTokens = async (accessToken: string, refreshToken: string | null) => {
      if (Platform.OS === 'web') return;
      await backgroundLocationCoordinator
        .syncAuthConfig?.(resolveApiBaseUrl(), accessToken, refreshToken)
        .catch(() => undefined);
    };

    const unsubHttp = subscribeAuthSessionEvents({
      onTokensRotated: ({ accessToken, refreshToken }) => {
        syncNativeTokens(accessToken, refreshToken).catch(() => undefined);
        locationWebSocketClient.reconnectKeepingSubscriptions?.().catch(() => undefined);
      },
      onSessionInvalidated: (reason) => {
        void forceEndSession(reason);
      },
    });

    const unsubWs = locationWebSocketClient.subscribeSessionReplaced?.((event) => {
      void forceEndSession(
        event.message ||
          'Your account was logged in on another device. You have been logged out.'
      );
    });

    const unsubNative = backgroundLocationCoordinator.subscribeNativeEvents?.({
      onNativeSessionReplaced: (event) => {
        void forceEndSession(
          event?.message ||
            'Your account was logged in on another device. You have been logged out.'
        );
      },
    });

    return () => {
      unsubHttp();
      unsubWs?.();
      unsubNative?.();
    };
  }, [forceEndSession]);

  useEffect(() => {
    if (!user || isRestoringSession) {
      return;
    }
    forceInvalidatingRef.current = false;
    locationWebSocketClient.connect?.().catch(() => undefined);
    let unsubTokenRefresh: (() => void) | undefined;
    if (Platform.OS !== 'web') {
      smartNotificationService
        ?.registerDevicePushTokenIfPermitted?.({ promptIfNeeded: true })
        .catch(() => undefined);
      unsubTokenRefresh = smartNotificationService?.subscribePushTokenRefresh?.();
    }
    return () => {
      unsubTokenRefresh?.();
    };
  }, [isRestoringSession, user]);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const completeOnboarding = useCallback(() => {
    setHasCompletedOnboarding(true);
  }, []);

  const login = useCallback(async (input: LoginInput): Promise<User> => {
    setIsLoading(true);
    try {
      const response = await restAuthApiService.login(input);
      forceInvalidatingRef.current = false;
      setUser(response.user);
      setRememberMe(input.rememberMe);
      setHasCompletedOnboarding(true);
      setSessionNotice(null);
      void syncNativeAuthState();
      return response.user;
    } finally {
      setIsLoading(false);
    }
  }, [syncNativeAuthState]);

  const demoLogin = useCallback(async (persistSession = true): Promise<User> => {
    setIsLoading(true);
    try {
      const response = await restAuthApiService.demoLogin(persistSession);
      forceInvalidatingRef.current = false;
      setUser(response.user);
      setRememberMe(persistSession);
      setHasCompletedOnboarding(true);
      setSessionNotice(null);
      void syncNativeAuthState();
      return response.user;
    } finally {
      setIsLoading(false);
    }
  }, [syncNativeAuthState]);

  const register = useCallback(async (input: RegisterInput): Promise<User> => {
    setIsLoading(true);
    try {
      const response = await restAuthApiService.register({
        fullName: input.fullName,
        username: input.username,
        email: input.email,
        password: input.password,
        avatarColor: input.avatarColor,
        profileImageUrl: input.profileImageUrl ?? null,
        bio: input.bio,
        termsAccepted: input.termsAccepted,
      });
      forceInvalidatingRef.current = false;
      setUser(response.user);
      setHasCompletedOnboarding(true);
      setSessionNotice(null);
      void syncNativeAuthState();
      return response.user;
    } finally {
      setIsLoading(false);
    }
  }, [syncNativeAuthState]);

  const requestPasswordReset = useCallback(
    async (email: string): Promise<ForgotPasswordResponseDto> => {
      setIsLoading(true);
      try {
        return await restAuthApiService.requestPasswordReset(email);
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const validateResetToken = useCallback(async (token: string): Promise<string> => {
    if (!restAuthApiService.validateResetToken) {
      return 'Reset link is valid.';
    }
    const res = await restAuthApiService.validateResetToken(token);
    return res.message;
  }, []);

  const resetPassword = useCallback(
    async (token: string, newPassword: string): Promise<string> => {
      setIsLoading(true);
      try {
        const res = await restAuthApiService.resetPassword({
          token,
          newPassword,
        });
        return res.message;
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<string> => {
      setIsLoading(true);
      try {
        if (!restAuthApiService.changePassword) {
          throw new Error('Password change endpoint is unavailable.');
        }
        const res = await restAuthApiService.changePassword({
          currentPassword,
          newPassword,
        });
        return res.message;
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const requestEmailChange = useCallback(
    async (
      currentPassword: string,
      newEmail: string
    ): Promise<ForgotPasswordResponseDto> => {
      setIsLoading(true);
      try {
        if (!restAuthApiService.requestEmailChange) {
          throw new Error('Email change endpoint is unavailable.');
        }
        return await restAuthApiService.requestEmailChange({
          currentPassword,
          newEmail,
        });
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const confirmEmailChange = useCallback(async (code: string): Promise<User> => {
    setIsLoading(true);
    try {
      if (!restAuthApiService.confirmEmailChange) {
        throw new Error('Email verification endpoint is unavailable.');
      }
      const response = await restAuthApiService.confirmEmailChange({ code });
      setUser(response.user);
      return response.user;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const updateProfile = useCallback(
    async (input: UpdateProfileInput): Promise<User> => {
      setIsLoading(true);
      try {
        const updated = await restAuthApiService.updateProfile({
          fullName: input.fullName.trim(),
          username: input.username.trim().toLowerCase(),
          bio: input.bio?.trim(),
          avatarColor: input.avatarColor,
          profileImageUrl: input.profileImageUrl,
          sharingPrecision: input.sharingPrecision,
        });
        setUser(updated);
        return updated;
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const logout = useCallback(async () => {
    setIsLoading(true);
    try {
      await smartNotificationService.unregisterDevicePushToken().catch(() => undefined);
      await locationApiService.stopSharing().catch(() => undefined);
      await locationWebSocketClient.disconnect(true).catch(() => undefined);
      await restAuthApiService.logout();
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: user !== null,
        isRestoringSession,
        hasCompletedOnboarding,
        rememberMe,
        isLoading,
        sessionNotice,
        clearSessionNotice,
        completeOnboarding,
        login,
        demoLogin,
        register,
        requestPasswordReset,
        validateResetToken,
        resetPassword,
        changePassword,
        requestEmailChange,
        confirmEmailChange,
        updateProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
