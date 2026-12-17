import React, { useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  DimensionValue,
  Platform,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';

interface SkeletonBoxProps {
  width?: DimensionValue;
  height: number;
  borderRadius?: number;
  style?: ViewStyle;
}

function useShimmerOpacity(): Animated.AnimatedInterpolation<number> {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 760,
          isInteraction: false,
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 760,
          isInteraction: false,
          useNativeDriver: Platform.OS !== 'web',
        }),
      ])
    );
    anim.start();
    return () => {
      anim.stop();
    };
  }, [pulse]);

  return useMemo(
    () =>
      pulse.interpolate({
        inputRange: [0, 1],
        outputRange: [0.42, 0.88],
      }),
    [pulse]
  );
}

export const SkeletonBox: React.FC<SkeletonBoxProps> = ({
  width = '100%',
  height,
  borderRadius = radius.sm,
  style,
}) => {
  const { theme } = useTheme();
  const opacity = useShimmerOpacity();
  const fill = theme.isDark
    ? 'rgba(255, 255, 255, 0.11)'
    : 'rgba(120, 149, 121, 0.18)';

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: fill,
          opacity,
        },
        style,
      ]}
    />
  );
};

export const MemberRowsSkeleton: React.FC<{
  count?: number;
  testID?: string;
}> = ({ count = 4, testID = 'skeleton-member-rows' }) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <View style={styles.card} testID={testID}>
      {Array.from({ length: count }).map((_, idx) => (
        <React.Fragment key={`skel-row-${idx}`}>
          {idx > 0 ? <View style={styles.divider} /> : null}
          <View style={styles.row}>
            <SkeletonBox width={46} height={46} borderRadius={23} />
            <View style={styles.rowBody}>
              <SkeletonBox width="58%" height={14} borderRadius={6} />
              <SkeletonBox width="38%" height={11} borderRadius={5} />
            </View>
            <SkeletonBox width={64} height={24} borderRadius={12} />
          </View>
        </React.Fragment>
      ))}
    </View>
  );
};

export const HomeScreenSkeleton: React.FC<{ testID?: string }> = ({
  testID = 'home-skeleton',
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <View style={styles.stack} testID={testID}>
      <MemberRowsSkeleton count={3} testID="home-rooms-skeleton" />
      <View style={styles.card}>
        <View style={styles.row}>
          <SkeletonBox width={36} height={36} borderRadius={18} />
          <View style={styles.rowBody}>
            <SkeletonBox width="72%" height={13} borderRadius={6} />
            <SkeletonBox width="45%" height={10} borderRadius={5} />
          </View>
        </View>
        <View style={styles.divider} />
        <View style={styles.row}>
          <SkeletonBox width={36} height={36} borderRadius={18} />
          <View style={styles.rowBody}>
            <SkeletonBox width="64%" height={13} borderRadius={6} />
            <SkeletonBox width="40%" height={10} borderRadius={5} />
          </View>
        </View>
      </View>
    </View>
  );
};

export const RoomsListSkeleton: React.FC<{ testID?: string }> = ({
  testID = 'rooms-list-skeleton',
}) => <MemberRowsSkeleton count={4} testID={testID} />;

export const ChatListSkeleton: React.FC<{ testID?: string }> = ({
  testID = 'chat-list-skeleton',
}) => <MemberRowsSkeleton count={5} testID={testID} />;

export const ChatMessagesSkeleton: React.FC<{ testID?: string }> = ({
  testID = 'chat-messages-skeleton',
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const rows: Array<{ incoming: boolean; width: DimensionValue; height: number }> = [
    { incoming: true, width: '68%', height: 52 },
    { incoming: false, width: '54%', height: 42 },
    { incoming: true, width: '74%', height: 64 },
    { incoming: false, width: '62%', height: 48 },
    { incoming: true, width: '48%', height: 42 },
  ];

  return (
    <View style={styles.chatStack} testID={testID}>
      {rows.map((item, idx) => (
        <View
          key={`chat-skel-${idx}`}
          style={[
            styles.chatBubbleRow,
            item.incoming ? styles.chatBubbleIncoming : styles.chatBubbleOutgoing,
          ]}
        >
          {item.incoming ? (
            <SkeletonBox width={28} height={28} borderRadius={14} />
          ) : null}
          <SkeletonBox
            width={item.width}
            height={item.height}
            borderRadius={16}
          />
        </View>
      ))}
    </View>
  );
};

export const RoomDetailsSkeleton: React.FC<{ testID?: string }> = ({
  testID = 'room-details-skeleton',
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <View style={styles.stack} testID={testID}>
      <View style={[styles.card, styles.heroBlock]}>
        <SkeletonBox width={54} height={54} borderRadius={27} />
        <SkeletonBox width="56%" height={18} borderRadius={8} />
        <SkeletonBox width="78%" height={12} borderRadius={6} />
      </View>
      <View style={styles.statsRow}>
        <SkeletonBox width="48%" height={78} borderRadius={radius.md} />
        <SkeletonBox width="48%" height={78} borderRadius={radius.md} />
      </View>
      <MemberRowsSkeleton count={4} testID="room-details-members-skeleton" />
    </View>
  );
};

export const MemberDetailsSkeleton: React.FC<{ testID?: string }> = ({
  testID = 'member-details-skeleton',
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <View style={styles.stack} testID={testID}>
      <View style={[styles.card, styles.row]}>
        <SkeletonBox width={64} height={64} borderRadius={32} />
        <View style={styles.rowBody}>
          <SkeletonBox width="60%" height={18} borderRadius={7} />
          <SkeletonBox width="42%" height={13} borderRadius={6} />
        </View>
      </View>
      <View style={[styles.card, styles.telemetryBlock]}>
        <SkeletonBox width="90%" height={14} borderRadius={6} />
        <SkeletonBox width="72%" height={14} borderRadius={6} />
        <SkeletonBox width="84%" height={14} borderRadius={6} />
        <SkeletonBox width="66%" height={14} borderRadius={6} />
      </View>
    </View>
  );
};

export const ProfileSkeleton: React.FC<{ testID?: string }> = ({
  testID = 'profile-skeleton',
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <View style={styles.stack} testID={testID}>
      <View style={[styles.row, { paddingHorizontal: 0 }]}>
        <SkeletonBox width={64} height={64} borderRadius={32} />
        <View style={styles.rowBody}>
          <SkeletonBox width="55%" height={18} borderRadius={7} />
          <SkeletonBox width="70%" height={12} borderRadius={6} />
          <SkeletonBox width="48%" height={11} borderRadius={5} />
        </View>
      </View>
      <MemberRowsSkeleton count={3} testID="profile-settings-skeleton-1" />
      <MemberRowsSkeleton count={3} testID="profile-settings-skeleton-2" />
    </View>
  );
};

export const NotificationsSkeleton: React.FC<{ testID?: string }> = ({
  testID = 'notifications-skeleton',
}) => <MemberRowsSkeleton count={4} testID={testID} />;

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    stack: {
      gap: spacing.md,
    },
    card: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      paddingHorizontal: spacing.md,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.md,
    },
    rowBody: {
      flex: 1,
      gap: 8,
    },
    divider: {
      height: 1,
      backgroundColor: theme.colors.divider,
    },
    chatStack: {
      padding: spacing.md,
      gap: spacing.md,
    },
    chatBubbleRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: spacing.xs + 2,
    },
    chatBubbleIncoming: {
      justifyContent: 'flex-start',
    },
    chatBubbleOutgoing: {
      justifyContent: 'flex-end',
    },
    heroBlock: {
      paddingVertical: spacing.lg,
      alignItems: 'center',
      gap: spacing.sm + 2,
    },
    statsRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    telemetryBlock: {
      paddingVertical: spacing.md,
      gap: spacing.sm + 4,
    },
  });
