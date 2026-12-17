import {
  AuthResponseDto,
  BackendHealthResult,
  ChangePasswordRequestDto,
  ConfirmEmailChangeDto,
  ForgotPasswordResponseDto,
  IAuthApiService,
  LoginRequestDto,
  RegisterRequestDto,
  RequestEmailChangeDto,
  ResetPasswordRequestDto,
  UpdateProfileRequestDto,
} from './apiContracts';
import { apiRequest, checkBackendHealth } from './httpClient';
import { tokenStorage } from '../storage/tokenStorage';
import { User } from '../../types';

/**
 * Production Phase 2 REST authentication & user management client
 * backed by Spring Boot + Spring Security + JWT endpoints.
 */
export const restAuthApiService: IAuthApiService = {
  async login(payload: LoginRequestDto): Promise<AuthResponseDto> {
    const response = await apiRequest<AuthResponseDto>('/auth/login', {
      method: 'POST',
      body: {
        email: payload.email.trim(),
        password: payload.password,
      },
    });
    if (response.accessToken) {
      await tokenStorage.saveTokens(
        response.accessToken,
        response.refreshToken ?? null,
        payload.rememberMe ?? true
      );
    }
    return response;
  },

  async demoLogin(rememberMe = true): Promise<AuthResponseDto> {
    const response = await apiRequest<AuthResponseDto>('/auth/demo-login', {
      method: 'POST',
    });
    if (response.accessToken) {
      await tokenStorage.saveTokens(
        response.accessToken,
        response.refreshToken ?? null,
        rememberMe
      );
    }
    return response;
  },

  async register(payload: RegisterRequestDto): Promise<AuthResponseDto> {
    const response = await apiRequest<AuthResponseDto>('/auth/register', {
      method: 'POST',
      body: {
        fullName: payload.fullName.trim(),
        username: payload.username.trim().toLowerCase(),
        email: payload.email.trim().toLowerCase(),
        password: payload.password,
        avatarColor: payload.avatarColor,
        profileImageUrl: payload.profileImageUrl ?? null,
        bio: payload.bio?.trim() ? payload.bio.trim() : undefined,
        termsAccepted: payload.termsAccepted,
      },
    });
    if (response.accessToken) {
      await tokenStorage.saveTokens(
        response.accessToken,
        response.refreshToken ?? null,
        true
      );
    }
    return response;
  },

  async requestPasswordReset(email: string): Promise<ForgotPasswordResponseDto> {
    return apiRequest<ForgotPasswordResponseDto>('/auth/forgot-password', {
      method: 'POST',
      body: { email: email.trim() },
      timeoutMs: 25000,
    });
  },

  async validateResetToken(token: string): Promise<{ message: string }> {
    return apiRequest<{ message: string }>(
      `/auth/reset-password/validate?token=${encodeURIComponent(token.trim())}`,
      {
        method: 'GET',
        timeoutMs: 15000,
      }
    );
  },

  async resetPassword(
    payload: ResetPasswordRequestDto
  ): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: payload,
      timeoutMs: 15000,
    });
  },

  async changePassword(
    payload: ChangePasswordRequestDto
  ): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/users/me/change-password', {
      method: 'POST',
      authenticated: true,
      body: payload,
      timeoutMs: 15000,
    });
  },

  async requestEmailChange(
    payload: RequestEmailChangeDto
  ): Promise<ForgotPasswordResponseDto> {
    return apiRequest<ForgotPasswordResponseDto>('/users/me/email-change/request', {
      method: 'POST',
      authenticated: true,
      body: {
        currentPassword: payload.currentPassword,
        newEmail: payload.newEmail.trim().toLowerCase(),
      },
      timeoutMs: 25000,
    });
  },

  async confirmEmailChange(
    payload: ConfirmEmailChangeDto
  ): Promise<AuthResponseDto> {
    const response = await apiRequest<AuthResponseDto>('/users/me/email-change/confirm', {
      method: 'POST',
      authenticated: true,
      body: { code: payload.code.trim() },
      timeoutMs: 15000,
    });
    if (response.accessToken) {
      const remember = await tokenStorage.getRememberSession();
      await tokenStorage.saveTokens(
        response.accessToken,
        response.refreshToken ?? null,
        remember
      );
    }
    return response;
  },

  async getCurrentUser(): Promise<User> {
    return apiRequest<User>('/users/me', {
      method: 'GET',
      authenticated: true,
    });
  },

  async updateProfile(payload: UpdateProfileRequestDto): Promise<User> {
    return apiRequest<User>('/users/me', {
      method: 'PUT',
      authenticated: true,
      body: payload,
    });
  },

  async refreshSession(refreshToken?: string | null): Promise<AuthResponseDto> {
    const tokenToUse = refreshToken ?? (await tokenStorage.getRefreshToken());
    if (!tokenToUse) {
      throw new Error('No refresh token available');
    }
    const response = await apiRequest<AuthResponseDto>('/auth/refresh', {
      method: 'POST',
      authenticated: false,
      body: { refreshToken: tokenToUse },
    });
    if (response.accessToken) {
      const remember = await tokenStorage.getRememberSession();
      await tokenStorage.saveTokens(
        response.accessToken,
        response.refreshToken ?? null,
        remember
      );
    }
    return response;
  },

  async logout(): Promise<void> {
    const refreshToken = await tokenStorage.getRefreshToken();
    try {
      await apiRequest('/auth/logout', {
        method: 'POST',
        authenticated: true,
        body: refreshToken ? { refreshToken } : {},
      });
    } catch {
      // Logout always purges local token even if server is offline
    } finally {
      await tokenStorage.clearToken();
    }
  },

  async checkHealth(): Promise<BackendHealthResult> {
    return checkBackendHealth();
  },
};
