import React, { useMemo, useRef } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius } from '../../theme';
import { useTheme } from '../../context/ThemeContext';

interface SwipeToReplyWrapperProps {
  enabled: boolean;
  onSwipeReply: () => void;
  testID?: string;
  children: React.ReactNode;
}

const REPLY_TRIGGER_PX = 42;
const MAX_DRAG_PX = 60;

export const SwipeToReplyWrapper: React.FC<SwipeToReplyWrapperProps> = ({
  enabled,
  onSwipeReply,
  testID,
  children,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const translateX = useRef(new Animated.Value(0)).current;
  const triggeredRef = useRef(false);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const onReplyRef = useRef(onSwipeReply);
  onReplyRef.current = onSwipeReply;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, gs) =>
        enabledRef.current &&
        gs.dx > 10 &&
        Math.abs(gs.dx) > Math.abs(gs.dy) * 1.5,
      onPanResponderGrant: () => {
        triggeredRef.current = false;
      },
      onPanResponderMove: (_evt, gs) => {
        if (!enabledRef.current) return;
        const clamped = Math.max(0, Math.min(MAX_DRAG_PX, gs.dx));
        translateX.setValue(clamped);
        if (clamped >= REPLY_TRIGGER_PX) {
          triggeredRef.current = true;
        }
      },
      onPanResponderRelease: (_evt, gs) => {
        const shouldReply = triggeredRef.current || gs.dx >= REPLY_TRIGGER_PX;
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
          tension: 180,
          friction: 22,
        }).start();
        if (enabledRef.current && shouldReply) {
          onReplyRef.current();
        }
        triggeredRef.current = false;
      },
      onPanResponderTerminate: () => {
        triggeredRef.current = false;
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
        }).start();
      },
    })
  ).current;

  const iconOpacity = translateX.interpolate({
    inputRange: [0, 16, REPLY_TRIGGER_PX],
    outputRange: [0, 0.45, 1],
    extrapolate: 'clamp',
  });

  const iconScale = translateX.interpolate({
    inputRange: [0, REPLY_TRIGGER_PX],
    outputRange: [0.75, 1],
    extrapolate: 'clamp',
  });

  if (!enabled) {
    return <>{children}</>;
  }

  return (
    <View style={styles.container} testID={testID}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.replyBadge,
          {
            opacity: iconOpacity,
            transform: [{ scale: iconScale }],
          },
        ]}
      >
        <Ionicons
          name="arrow-undo"
          size={16}
          color={theme.colors.accentPrimary}
        />
      </Animated.View>
      <Animated.View
        style={{ transform: [{ translateX }] }}
        {...panResponder.panHandlers}
      >
        {children}
      </Animated.View>
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    container: {
      position: 'relative',
      justifyContent: 'center',
    },
    replyBadge: {
      position: 'absolute',
      left: 6,
      width: 30,
      height: 30,
      borderRadius: radius.full,
      backgroundColor: theme.colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
