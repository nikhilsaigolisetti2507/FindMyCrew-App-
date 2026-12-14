import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppTheme, radius, spacing } from '../theme';
import { useTheme } from './ThemeContext';

export type ToastVariant = 'success' | 'info' | 'warning' | 'error';

interface ToastState {
  visible: boolean;
  title: string;
  message?: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  showToast: (title: string, message?: string, variant?: ToastVariant) => void;
  hideToast: () => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

function getVariantConfig(
  colors: AppTheme['colors']
): Record<ToastVariant, { icon: keyof typeof Ionicons.glyphMap; color: string; bg: string }> {
  return {
    success: {
      icon: 'checkmark-circle',
      color: colors.success,
      bg: colors.successSoft,
    },
    info: {
      icon: 'information-circle',
      color: colors.accentSecondary,
      bg: colors.accentSoft,
    },
    warning: {
      icon: 'alert-circle',
      color: colors.warning,
      bg: colors.warningSoft,
    },
    error: {
      icon: 'close-circle',
      color: colors.danger,
      bg: colors.dangerSoft,
    },
  };
}

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const insets = useSafeAreaInsets();
  const { theme, colors, shadows } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const variantConfig = useMemo(() => getVariantConfig(colors), [colors]);

  const [toast, setToast] = useState<ToastState>({
    visible: false,
    title: '',
    variant: 'info',
  });
  const translateY = useRef(new Animated.Value(-90)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const hideToast = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: -90,
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setToast((prev) => ({ ...prev, visible: false }));
    });
  }, [opacity, translateY]);

  const showToast = useCallback(
    (title: string, message?: string, variant: ToastVariant = 'info') => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      setToast({ visible: true, title, message, variant });
      translateY.setValue(-90);
      opacity.setValue(0);

      Animated.parallel([
        Animated.spring(translateY, {
          toValue: 0,
          friction: 8,
          tension: 70,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();

      timerRef.current = setTimeout(hideToast, 3400);
    },
    [hideToast, opacity, translateY]
  );

  const config = variantConfig[toast.variant];

  return (
    <ToastContext.Provider value={{ showToast, hideToast }}>
      {children}
      {toast.visible && (
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.wrapper,
            {
              top: Math.max(insets.top + 8, 16),
              transform: [{ translateY }],
              opacity,
            },
          ]}
        >
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={hideToast}
            style={[
              styles.toastCard,
              { borderColor: `${config.color}55` },
              shadows.floating,
            ]}
          >
            <View style={[styles.iconWrap, { backgroundColor: config.bg }]}>
              <Ionicons name={config.icon} size={20} color={config.color} />
            </View>
            <View style={styles.textWrap}>
              <Text style={styles.title} numberOfLines={1}>
                {toast.title}
              </Text>
              {toast.message ? (
                <Text style={styles.message} numberOfLines={2}>
                  {toast.message}
                </Text>
              ) : null}
            </View>
            <Ionicons name="close" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        </Animated.View>
      )}
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    wrapper: {
      position: 'absolute',
      left: spacing.md,
      right: spacing.md,
      zIndex: 9999,
      alignItems: 'center',
    },
    toastCard: {
      width: '100%',
      maxWidth: 366,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 4,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
    },
    iconWrap: {
      width: 34,
      height: 34,
      borderRadius: radius.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    textWrap: {
      flex: 1,
    },
    title: {
      color: theme.colors.textPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    message: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      marginTop: 2,
      lineHeight: 16,
    },
  });
