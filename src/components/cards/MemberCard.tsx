import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Location, RoomMember } from '../../types';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { Avatar } from '../common/Avatar';
import { StatusBadge } from '../common/StatusBadge';
import { formatRelativeTime, getPresenceLabel } from '../../utils';

interface MemberCardProps {
  member: RoomMember;
  location?: Location;
  isCurrentUser?: boolean;
  onPress?: () => void;
}

export const MemberCard: React.FC<MemberCardProps> = React.memo(({
  member,
  location,
  isCurrentUser = false,
  onPress,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const tone =
    member.presenceStatus === 'ONLINE'
      ? 'success'
      : member.presenceStatus === 'SHARING_DISABLED'
      ? 'warning'
      : 'neutral';

  const statusIcon =
    member.presenceStatus === 'ONLINE'
      ? 'radio'
      : member.presenceStatus === 'SHARING_DISABLED'
      ? 'eye-off-outline'
      : 'moon-outline';

  return (
    <TouchableOpacity
      activeOpacity={onPress ? 0.85 : 1}
      disabled={!onPress}
      onPress={onPress}
      style={styles.card}
    >
      <Avatar
        initials={member.user.avatarInitials}
        color={member.user.avatarColor}
        imageUrl={member.user.profileImageUrl}
        size={48}
        presenceStatus={member.presenceStatus}
        isOnline={
          typeof member.online === 'boolean'
            ? member.online
            : member.presenceStatus === 'ONLINE'
        }
        ringColor={member.markerColor}
      />

      <View style={styles.content}>
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {member.user.fullName}
            {isCurrentUser ? ' (You)' : ''}
          </Text>
          {member.role === 'ADMIN' ? (
            <StatusBadge label="Admin" tone="accent" />
          ) : null}
        </View>

        <Text style={styles.subline} numberOfLines={1}>
          @{member.user.username}
          {member.isSharingLocation && location
            ? ` • ${location.placeLabel}`
            : ` • Joined ${formatRelativeTime(member.joinedAt)}`}
        </Text>
      </View>

      <View style={styles.rightCol}>
        <StatusBadge
          label={getPresenceLabel(member.presenceStatus)}
          tone={tone}
          icon={statusIcon}
        />
        {onPress ? (
          <Ionicons
            name="chevron-forward"
            size={16}
            color={theme.colors.textMuted}
            style={styles.chevron}
          />
        ) : null}
      </View>
    </TouchableOpacity>
  );
});

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.md - 2,
      marginBottom: spacing.sm + 2,
      gap: spacing.sm + 4,
    },
    content: {
      flex: 1,
    },
    nameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      flexWrap: 'wrap',
    },
    name: {
      ...theme.typography.bodyMedium,
      fontWeight: '700',
    },
    subline: {
      ...theme.typography.caption,
      fontSize: 12,
      marginTop: 3,
    },
    rightCol: {
      alignItems: 'flex-end',
      gap: 6,
    },
    chevron: {
      marginRight: 2,
    },
  });
