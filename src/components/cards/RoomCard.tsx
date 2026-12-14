import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Room } from '../../types';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { formatRelativeTime } from '../../utils';
import { StatusBadge } from '../common/StatusBadge';

interface RoomCardProps {
  room: Room;
  isAdmin: boolean;
  onViewRoom: () => void;
  onOpenMap?: () => void;
}

export const RoomCard: React.FC<RoomCardProps> = React.memo(({
  room,
  isAdmin,
  onViewRoom,
  onOpenMap,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  return (
    <TouchableOpacity
      activeOpacity={0.88}
      onPress={onViewRoom}
      style={[styles.card, theme.shadows.card]}
    >
      <View style={styles.topRow}>
        <View
          style={[
            styles.iconBox,
            { backgroundColor: `${room.accentColor}22`, borderColor: `${room.accentColor}44` },
          ]}
        >
          <Ionicons name={room.iconName} size={24} color={room.accentColor} />
        </View>
        <View style={styles.info}>
          <View style={styles.titleRow}>
            <Text style={styles.name} numberOfLines={1}>
              {room.name}
            </Text>
            {isAdmin ? (
              <StatusBadge label="Admin" tone="accent" icon="shield-checkmark" />
            ) : (
              <StatusBadge label="Member" tone="neutral" />
            )}
          </View>
          <Text style={styles.description} numberOfLines={2}>
            {room.description}
          </Text>
        </View>
      </View>

      <View style={styles.divider} />

      <View style={styles.bottomRow}>
        <View style={styles.metricsRow}>
          <View style={styles.metricPill}>
            <Ionicons name="people-outline" size={14} color={theme.colors.textSecondary} />
            <Text style={styles.metricText}>
              {room.memberCount} {room.memberCount === 1 ? 'member' : 'members'}
            </Text>
          </View>
          <View style={styles.metricPill}>
            <Ionicons name="time-outline" size={14} color={theme.colors.textMuted} />
            <Text style={styles.metricText}>
              {formatRelativeTime(room.createdAt)}
            </Text>
          </View>
          {room.activeMemberCount > 0 ? (
            <View style={styles.metricPill}>
              <View style={[styles.liveDot, { backgroundColor: theme.colors.success }]} />
              <Text style={[styles.metricText, { color: theme.colors.success }]}>
                {room.activeMemberCount} sharing
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.actionsRow}>
          {onOpenMap ? (
            <TouchableOpacity
              onPress={onOpenMap}
              style={styles.mapQuickBtn}
              accessibilityLabel={`Open map for ${room.name}`}
            >
              <Ionicons name="map-outline" size={16} color={theme.colors.accentSecondary} />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            onPress={onViewRoom}
            style={styles.viewBtn}
            accessibilityLabel={`View ${room.name}`}
          >
            <Text style={styles.viewBtnText}>View Room</Text>
            <Ionicons name="chevron-forward" size={15} color={theme.colors.onPrimary} />
          </TouchableOpacity>
        </View>
      </View>
    </TouchableOpacity>
  );
});

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    card: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.md,
      marginBottom: spacing.sm + 4,
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md - 2,
    },
    iconBox: {
      width: 50,
      height: 50,
      borderRadius: radius.md,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    info: {
      flex: 1,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    name: {
      ...theme.typography.h3,
      flex: 1,
    },
    description: {
      ...theme.typography.caption,
      marginTop: 4,
      lineHeight: 18,
    },
    divider: {
      height: 1,
      backgroundColor: theme.colors.divider,
      marginVertical: spacing.sm + 4,
    },
    bottomRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    metricsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 4,
      flexWrap: 'wrap',
      flex: 1,
    },
    metricPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    liveDot: {
      width: 8,
      height: 8,
      borderRadius: radius.full,
    },
    metricText: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      fontWeight: '600',
    },
    actionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    mapQuickBtn: {
      width: 34,
      height: 34,
      borderRadius: radius.sm,
      backgroundColor: theme.colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    viewBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.colors.accentPrimary,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: radius.sm,
    },
    viewBtnText: {
      color: theme.colors.onPrimary,
      fontSize: 12,
      fontWeight: '700',
    },
  });
