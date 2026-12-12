import {
  AuthResponseDto,
  BackendHealthResult,
  ForgotPasswordResponseDto,
  IAuthApiService,
  LoginRequestDto,
  RegisterRequestDto,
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
      await tokenStorage.saveToken(
        response.accessToken,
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
      await tokenStorage.saveToken(response.accessToken, rememberMe);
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
      },
    });
    if (response.accessToken) {
      await tokenStorage.saveToken(response.accessToken, true);
    }
    return response;
  },

  async requestPasswordReset(email: string): Promise<ForgotPasswordResponseDto> {
    return apiRequest<ForgotPasswordResponseDto>('/auth/forgot-password', {
      method: 'POST',
      body: { email: email.trim() },
    });
  },

  async resetPassword(
    payload: ResetPasswordRequestDto
  ): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: payload,
    });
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

  async logout(): Promise<void> {
    try {
      await apiRequest('/auth/logout', {
        method: 'POST',
        authenticated: true,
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
