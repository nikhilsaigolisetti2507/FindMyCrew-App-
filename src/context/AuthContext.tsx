import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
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
  resetPassword: (token: string, newPassword: string) => Promise<string>;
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

  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      try {
        const existingToken = await tokenStorage.getToken();
        if (!existingToken) return;
        const currentUser = await restAuthApiService.getCurrentUser();
        if (active) {
          setUser(currentUser);
          setHasCompletedOnboarding(true);
        }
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
  }, []);

  useEffect(() => {
    const syncNativeTokens = async (accessToken: string, refreshToken: string | null) => {
      if (Platform.OS === 'web') return;
      await backgroundLocationCoordinator
        .syncAuthConfig?.(resolveApiBaseUrl(), accessToken, refreshToken)
        .catch(() => undefined);
    };

    return subscribeAuthSessionEvents({
      onTokensRotated: ({ accessToken, refreshToken }) => {
        syncNativeTokens(accessToken, refreshToken).catch(() => undefined);
        locationWebSocketClient.reconnectKeepingSubscriptions().catch(() => undefined);
      },
      onSessionInvalidated: (reason) => {
        setUser((prev) => {
          if (prev) {
            setSessionNotice(reason);
          }
          return null;
        });
      },
    });
  }, []);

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
      setUser(response.user);
      setRememberMe(input.rememberMe);
      setHasCompletedOnboarding(true);
      setSessionNotice(null);
      return response.user;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const demoLogin = useCallback(async (persistSession = true): Promise<User> => {
    setIsLoading(true);
    try {
      const response = await restAuthApiService.demoLogin(persistSession);
      setUser(response.user);
      setRememberMe(persistSession);
      setHasCompletedOnboarding(true);
      setSessionNotice(null);
      return response.user;
    } finally {
      setIsLoading(false);
    }
  }, []);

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
        termsAccepted: input.termsAccepted,
      });
      setUser(response.user);
      setHasCompletedOnboarding(true);
      return response.user;
    } finally {
      setIsLoading(false);
    }
  }, []);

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
        resetPassword,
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
