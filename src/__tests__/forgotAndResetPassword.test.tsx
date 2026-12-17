import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, ThemeProvider, ToastProvider } from '../context';
import { ForgotPasswordScreen } from '../screens/Auth/ForgotPasswordScreen';
import { ResetPasswordScreen } from '../screens/Auth/ResetPasswordScreen';
import { ApiRequestError, restAuthApiService } from '../services';
import { getApiErrorBannerTitle } from '../services/api/httpClient';

const mockNavigate = jest.fn();
const mockReplace = jest.fn();
const mockGoBack = jest.fn();

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      replace: mockReplace,
      goBack: mockGoBack,
      canGoBack: () => true,
      addListener: jest.fn(() => jest.fn()),
    }),
  };
});

jest.mock('../services/storage/tokenStorage', () => ({
  tokenStorage: {
    getToken: jest.fn(async () => null),
    getRefreshToken: jest.fn(async () => null),
    saveTokens: jest.fn(async () => undefined),
    clearToken: jest.fn(async () => undefined),
    getRememberSession: jest.fn(async () => true),
  },
}));

jest.mock('../services/api/restAuthClient', () => ({
  restAuthApiService: {
    login: jest.fn(),
    demoLogin: jest.fn(),
    register: jest.fn(),
    requestPasswordReset: jest.fn(),
    validateResetToken: jest.fn(),
    resetPassword: jest.fn(),
    getCurrentUser: jest.fn(),
    updateProfile: jest.fn(),
    logout: jest.fn(),
    checkHealth: jest.fn(),
  },
}));

const SafeMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

const Providers: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <ThemeProvider>
    <SafeAreaProvider initialMetrics={SafeMetrics}>
      <ToastProvider>
        <AuthProvider>{children}</AuthProvider>
      </ToastProvider>
    </SafeAreaProvider>
  </ThemeProvider>
);

const mockNavProp = {
  navigate: mockNavigate,
  replace: mockReplace,
  goBack: mockGoBack,
  canGoBack: () => true,
} as any;

jest.setTimeout(15000);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Forgot Password & Reset Password End-to-End Frontend Flows', () => {
  it('validates email, prevents duplicate requests while loading, and maps SMTP & network errors cleanly', async () => {
    const view = await render(
      <Providers>
        <ForgotPasswordScreen
          navigation={mockNavProp}
          route={{ key: 'Forgot-1', name: 'ForgotPassword' }}
        />
      </Providers>
    );

    // Invalid email -> "Email address is invalid."
    await fireEvent.changeText(view.getByTestId('forgot-email-input'), 'not-valid-email');
    await fireEvent.press(view.getByTestId('forgot-send-link-btn'));

    await waitFor(() => {
      expect(view.getByText('Email address is invalid.')).toBeTruthy();
      expect(restAuthApiService.requestPasswordReset).not.toHaveBeenCalled();
    });

    // SMTP delivery failure -> user-friendly error (NOT Database Unavailable)
    (restAuthApiService.requestPasswordReset as jest.Mock).mockRejectedValueOnce(
      new ApiRequestError(
        "We couldn't send the reset email. Please try again later.",
        503,
        false,
        undefined,
        'EMAIL_DELIVERY_FAILED',
        'EMAIL_DELIVERY_FAILED'
      )
    );
    expect(
      getApiErrorBannerTitle(
        new ApiRequestError('smtp failed', 503, false, undefined, 'EMAIL_DELIVERY_FAILED', 'EMAIL_DELIVERY_FAILED')
      )
    ).toBe('Email Delivery Failed');

    await fireEvent.changeText(view.getByTestId('forgot-email-input'), 'alex@findmycrew.app');
    await fireEvent.press(view.getByTestId('forgot-send-link-btn'));

    await waitFor(() => {
      expect(view.getByText('Email Delivery Failed')).toBeTruthy();
      expect(
        view.getByText("We couldn't send the reset email. Please try again later.")
      ).toBeTruthy();
    });

    // Slow pending request disables button to prevent duplicate submissions
    let resolvePending!: (v: { message: string }) => void;
    (restAuthApiService.requestPasswordReset as jest.Mock).mockImplementationOnce(
      () =>
        new Promise<{ message: string }>((resolve) => {
          resolvePending = resolve;
        })
    );

    await act(async () => {
      fireEvent.press(view.getByTestId('forgot-send-link-btn'));
      await Promise.resolve();
    });
    // Second rapid tap while in flight must NOT call API twice
    await act(async () => {
      fireEvent.press(view.getByTestId('forgot-send-link-btn'));
      await Promise.resolve();
    });

    expect(restAuthApiService.requestPasswordReset).toHaveBeenCalledTimes(2);

    await act(async () => {
      resolvePending({
        message: 'If an account exists for that email address, we have sent a password reset code.',
      });
    });

    await waitFor(() => {
      expect(view.getByText('Reset code sent')).toBeTruthy();
      expect(view.getByTestId('forgot-open-reset-screen-btn')).toBeTruthy();
      expect(view.getByText('Enter Reset Code')).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('forgot-open-reset-screen-btn'));
    expect(mockNavigate).toHaveBeenCalledWith('ResetPassword');

    // Unregistered email in a fresh screen still shows uniform non-enumerating 200 OK confirmation
    const view2 = await render(
      <Providers>
        <ForgotPasswordScreen
          navigation={mockNavProp}
          route={{ key: 'Forgot-2', name: 'ForgotPassword' }}
        />
      </Providers>
    );
    (restAuthApiService.requestPasswordReset as jest.Mock).mockResolvedValueOnce({
      message:
        'If an account exists for that email address, we have sent a password reset code.',
    });
    await fireEvent.changeText(view2.getByTestId('forgot-email-input'), '  unregistered@findmycrew.app  ');
    await fireEvent.press(view2.getByTestId('forgot-send-link-btn'));

    await waitFor(() => {
      expect(restAuthApiService.requestPasswordReset).toHaveBeenCalledWith('unregistered@findmycrew.app');
      expect(
        view2.getAllByText('If an account exists for that email address, we have sent a password reset code.').length
      ).toBeGreaterThanOrEqual(1);
    });
  });

  it('supports manual 8-character reset code entry, shows mismatch & reuse errors, and navigates to Login on success', async () => {
    const view = await render(
      <Providers>
        <ResetPasswordScreen
          navigation={mockNavProp}
          route={{
            key: 'Reset-manual',
            name: 'ResetPassword',
          }}
        />
      </Providers>
    );

    await waitFor(() => {
      expect(view.getByTestId('reset-token-input')).toBeTruthy();
      expect(view.getByTestId('reset-new-password-input')).toBeTruthy();
      expect(view.getByTestId('reset-confirm-password-input')).toBeTruthy();
      // Eye show/hide toggles are present on both password inputs
      expect(view.getAllByLabelText('Show password')).toHaveLength(2);
    });

    await fireEvent.changeText(view.getByTestId('reset-token-input'), 'zclhkds6');

    // Mismatched confirm password
    await fireEvent.changeText(view.getByTestId('reset-new-password-input'), 'NewCrewPass2026');
    await fireEvent.changeText(view.getByTestId('reset-confirm-password-input'), 'DifferentPass99');
    await fireEvent.press(view.getByTestId('reset-password-submit-btn'));

    await waitFor(() => {
      expect(view.getByText('Passwords do not match.')).toBeTruthy();
      expect(restAuthApiService.resetPassword).not.toHaveBeenCalled();
    });

    // Backend rejects reused password
    (restAuthApiService.resetPassword as jest.Mock).mockRejectedValueOnce(
      new ApiRequestError(
        'You have already used this password. Choose a different password.',
        400,
        false,
        undefined,
        'PASSWORD_REUSED',
        'PASSWORD_REUSED'
      )
    );

    await fireEvent.changeText(view.getByTestId('reset-confirm-password-input'), 'NewCrewPass2026');
    await fireEvent.press(view.getByTestId('reset-password-submit-btn'));

    await waitFor(() => {
      expect(
        view.getByText('You have already used this password. Choose a different password.')
      ).toBeTruthy();
      expect(mockReplace).not.toHaveBeenCalledWith('Login');
    });

    // Backend confirms reset -> navigates to Login with uppercased 8-char code
    (restAuthApiService.resetPassword as jest.Mock).mockResolvedValueOnce({
      message: 'Password reset successfully.',
    });

    await fireEvent.changeText(view.getByTestId('reset-new-password-input'), 'BrandNewCrew99!');
    await fireEvent.changeText(view.getByTestId('reset-confirm-password-input'), 'BrandNewCrew99!');
    await fireEvent.press(view.getByTestId('reset-password-submit-btn'));

    await waitFor(() => {
      expect(restAuthApiService.resetPassword).toHaveBeenCalledWith({
        token: 'ZCLHKDS6',
        newPassword: 'BrandNewCrew99!',
      });
      expect(mockReplace).toHaveBeenCalledWith('Login');
    });
  });

  it('rejects expired or used reset codes immediately and lets user request a new code', async () => {
    (restAuthApiService.validateResetToken as jest.Mock).mockRejectedValueOnce(
      new ApiRequestError(
        'This reset code has expired. Request a new code.',
        400,
        false,
        undefined,
        'RESET_TOKEN_EXPIRED',
        'RESET_TOKEN_EXPIRED'
      )
    );

    const view = await render(
      <Providers>
        <ResetPasswordScreen
          navigation={mockNavProp}
          route={{
            key: 'Reset-expired',
            name: 'ResetPassword',
            params: { token: 'ZCLHKDS6' },
          }}
        />
      </Providers>
    );

    await waitFor(() => {
      expect(
        view.getByText('This reset code has expired. Request a new code.')
      ).toBeTruthy();
      expect(view.getByTestId('reset-request-new-link-btn')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(view.getByTestId('reset-request-new-link-btn'));
    });
    expect(mockReplace).toHaveBeenCalledWith('ForgotPassword');
  });
});
