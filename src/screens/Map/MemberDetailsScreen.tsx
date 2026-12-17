import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  AppHeader,
  Avatar,
  EmptyState,
  LocationAccuracyIndicator,
  MemberDetailsSkeleton,
  MockBanner,
  PrimaryButton,
  ScreenContainer,
  SecondaryButton,
  StatusBadge,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { EMPTY_USER_PROFILE, RootStackParamList } from '../../types';
import {
  useAuth,
  useCrew,
  useCurrentLocation,
  useLiveSync,
  useToast,
} from '../../hooks';
import {
  classifyGpsAccuracy,
  getAccuracyDescription,
} from '../../services/location';
import {
  formatAccuracyMeters,
  formatAltitude,
  formatLatitude,
  formatLongitude,
  formatRelativeTime,
  formatSpeed,
  formatTimestampTime,
  getPresenceLabel,
} from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'MemberDetails'>;

export const MemberDetailsScreen: React.FC<Props> = ({ navigation, route }) => {
  const { roomId, memberId } = route.params;
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { user } = useAuth();
  const { getRoomById, getRoomMembers, fetchRoomDetails } = useCrew();
  const {
    isSharingEnabled,
    getRoomMemberLocations,
    getRoomMapLocations,
    getRoomMemberPresence,
    refreshRoomLocations,
  } = useLiveSync();
  const { showToast } = useToast();
  const {
    permissionDetails,
    currentLocation,
    isLoadingLocation,
    locationError,
    isPreciseLocationEnabled,
    openConsentPrompt,
    refreshLocation,
  } = useCurrentLocation();

  const [isLoadingMember, setIsLoadingMember] = useState(false);

  const activeUser = user ?? EMPTY_USER_PROFILE;
  const room = getRoomById(roomId);
  const members = getRoomMembers(roomId);
  const rawMember = members.find((m) => m.id === memberId);

  useEffect(() => {
    refreshRoomLocations(roomId).catch(() => undefined);
    if (room && rawMember) return;
    let active = true;
    setIsLoadingMember(true);
    fetchRoomDetails(roomId)
      .catch(() => undefined)
      .finally(() => {
        if (active) setIsLoadingMember(false);
      });
    return () => {
      active = false;
    };
  }, [fetchRoomDetails, rawMember, refreshRoomLocations, room, roomId]);

  if (isLoadingMember && (!room || !rawMember)) {
    return (
      <ScreenContainer>
        <AppHeader title="Member Details" />
        <MemberDetailsSkeleton />
      </ScreenContainer>
    );
  }

  if (!room || !rawMember) {
    return (
      <ScreenContainer>
        <AppHeader title="Member Details" />
        <EmptyState
          icon="person-outline"
          title="Member Not Found"
          description="This member record is unavailable."
        />
      </ScreenContainer>
    );
  }

  const isSelf = rawMember.userId === activeUser.id;
  const roomDtos = getRoomMemberLocations(roomId);
  const roomMapLocs = getRoomMapLocations(roomId);
  const roomPresence = getRoomMemberPresence(roomId);
  const syncedPresence = roomPresence[rawMember.userId];
  const remoteDto = roomDtos[rawMember.userId];
  const remoteMapLoc = roomMapLocs[rawMember.userId];

  const member = {
    ...rawMember,
    online: isSelf
      ? true
      : syncedPresence
      ? syncedPresence.isOnline
      : Boolean(rawMember.online),
    presenceStatus: isSelf
      ? isSharingEnabled
        ? ('ONLINE' as const)
        : ('SHARING_DISABLED' as const)
      : syncedPresence?.presenceStatus ?? rawMember.presenceStatus,
    locationStatus: isSelf
      ? isSharingEnabled
        ? currentLocation
          ? ('LIVE' as const)
          : ('LOCATION_UNAVAILABLE' as const)
        : ('SHARING_DISABLED' as const)
      : syncedPresence?.locationStatus ?? rawMember.locationStatus,
    isSharingLocation: isSelf
      ? isSharingEnabled
      : syncedPresence?.isSharingLocation ?? rawMember.isSharingLocation,
    lastSeenAt: isSelf
      ? currentLocation
        ? new Date(currentLocation.timestamp).toISOString()
        : rawMember.lastSeenAt
      : syncedPresence?.lastSeenAt ?? rawMember.lastSeenAt,
  };

  const displayedLat = isSelf
    ? currentLocation?.latitude ?? null
    : remoteMapLoc?.latitude ?? null;
  const displayedLng = isSelf
    ? currentLocation?.longitude ?? null
    : remoteMapLoc?.longitude ?? null;
  const displayedAccuracy = isSelf
    ? currentLocation?.accuracy ?? null
    : remoteMapLoc?.accuracyMeters ?? null;
  const displayedSpeed = isSelf
    ? currentLocation?.speed ?? null
    : remoteMapLoc?.speedMps ?? null;
  const displayedAltitude = isSelf
    ? currentLocation?.altitude ?? null
    : remoteMapLoc?.altitudeMeters ?? null;
  const displayedUpdatedAt = isSelf
    ? currentLocation
      ? new Date(currentLocation.timestamp).toISOString()
      : null
    : remoteMapLoc?.updatedAt ?? null;
  const hasCoordinates = displayedLat !== null && displayedLng !== null;

  const tone =
    member.presenceStatus === 'ONLINE'
      ? 'success'
      : member.presenceStatus === 'SHARING_DISABLED'
      ? 'warning'
      : 'neutral';

  const handleRefreshSelfGps = async () => {
    if (permissionDetails.state === 'UNDETERMINED') {
      openConsentPrompt();
      return;
    }
    const fresh = await refreshLocation({
      highAccuracy: true,
      refinePoorAccuracy: true,
      mayPromptAndroidAccuracyDialog: true,
    });
    if (fresh) {
      showToast(
        'Device GPS Updated',
        `${formatLatitude(fresh.latitude)}, ${formatLongitude(fresh.longitude)}`,
        'success'
      );
    }
  };

  const bannerConfig = isSelf
    ? {
        tone: 'info' as const,
        title: isSharingEnabled
          ? 'Sharing Live GPS'
          : 'Device GPS Private to You',
        message: isSharingEnabled
          ? 'Your consented GPS coordinates are shared with active room members in foreground & supported background modes.'
          : 'Your GPS position stays private on this device until you explicitly enable sharing.',
      }
    : member.locationStatus === 'LIVE' && hasCoordinates
    ? {
        tone: 'info' as const,
        title: 'Live Crew Location Active',
        message: 'Real-time GPS telemetry is synchronized securely for this room member.',
      }
    : member.locationStatus === 'BUFFERED' && hasCoordinates
    ? {
        tone: 'info' as const,
        title: 'Buffered Offline GPS Synced',
        message: 'This location was collected offline and synchronized chronologically after internet returned.',
      }
    : member.locationStatus === 'STALE' && hasCoordinates
    ? {
        tone: 'warning' as const,
        title: 'Last Known Position (Stale GPS)',
        message: 'This member has not sent a fresh GPS update recently.',
      }
    : member.locationStatus === 'OFFLINE'
    ? {
        tone: 'warning' as const,
        title: 'Member Offline',
        message: 'Live connection was lost or updates timed out.',
      }
    : member.locationStatus === 'LOCATION_UNAVAILABLE'
    ? {
        tone: 'info' as const,
        title: 'Sharing Active • Waiting for GPS',
        message: 'This member turned on sharing and their device is acquiring a GPS fix.',
      }
    : {
        tone: 'warning' as const,
        title: 'Location Sharing Off',
        message: 'This member has disabled location sharing. Their coordinates are hidden.',
      };

  return (
    <ScreenContainer scrollable>
      <AppHeader title="Member Details" subtitle={room.name} />

      <MockBanner
        tone={bannerConfig.tone}
        title={bannerConfig.title}
        message={bannerConfig.message}
        style={styles.banner}
      />

      <View style={[styles.profileCard, theme.shadows.card]}>
        <Avatar
          initials={member.user.avatarInitials}
          color={member.user.avatarColor}
          imageUrl={member.user.profileImageUrl}
          size={78}
          presenceStatus={member.presenceStatus}
          ringColor={member.markerColor}
        />

        <Text style={styles.name}>
          {`${member.user.fullName}${isSelf ? ' (You)' : ''}`}
        </Text>
        <Text style={styles.username}>{`@${member.user.username}`}</Text>
        {member.user.bio ? (
          <Text style={styles.bioText}>{member.user.bio}</Text>
        ) : null}

        <View style={styles.badgeRow}>
          <StatusBadge
            label={getPresenceLabel(member.presenceStatus)}
            tone={tone}
          />
          <StatusBadge
            label={member.role === 'ADMIN' ? 'Room Admin' : 'Crew Member'}
            tone={member.role === 'ADMIN' ? 'accent' : 'neutral'}
          />
        </View>
      </View>

      {hasCoordinates ? (
        <LocationAccuracyIndicator
          accuracyMeters={displayedAccuracy}
          isLoading={isSelf && isLoadingLocation}
          isStale={
            isSelf
              ? Boolean(currentLocation?.isStale)
              : member.locationStatus === 'STALE' || member.locationStatus === 'OFFLINE'
          }
          isPrecisePermission={isSelf ? isPreciseLocationEnabled : true}
          style={styles.accuracyBanner}
        />
      ) : null}

      {/* Location Details Card */}
      <View style={styles.infoCard}>
        <Text style={styles.cardHeading}>
          {isSelf ? 'Current Device GPS Telemetry' : 'Shared GPS Telemetry'}
        </Text>

        <View style={styles.detailRow}>
          <Ionicons name="location-outline" size={18} color={theme.colors.accentSecondary} />
          <View style={styles.detailText}>
            <Text style={styles.detailLabel}>Location Status</Text>
            <Text style={styles.detailValue}>
              {hasCoordinates
                ? member.locationStatus === 'STALE'
                  ? 'Stale GPS Fix'
                  : member.locationStatus === 'OFFLINE'
                  ? 'Offline (Last Known)'
                  : 'Live GPS Detected'
                : isSelf
                ? locationError
                  ? locationError.message
                  : 'Not yet detected'
                : remoteDto?.sharingEnabled
                ? 'Sharing active — waiting for GPS'
                : 'Hidden — Location sharing is off'}
            </Text>
          </View>
        </View>

        <View style={styles.detailRow}>
          <Ionicons name="compass-outline" size={18} color={theme.colors.accentSecondary} />
          <View style={styles.detailText}>
            <Text style={styles.detailLabel}>Latitude</Text>
            <Text style={styles.detailValue}>
              {displayedLat !== null
                ? `${formatLatitude(displayedLat, 6)} (${displayedLat.toFixed(6)})`
                : 'Unavailable'}
            </Text>
          </View>
        </View>

        <View style={styles.detailRow}>
          <Ionicons name="globe-outline" size={18} color={theme.colors.accentSecondary} />
          <View style={styles.detailText}>
            <Text style={styles.detailLabel}>Longitude</Text>
            <Text style={styles.detailValue}>
              {displayedLng !== null
                ? `${formatLongitude(displayedLng, 6)} (${displayedLng.toFixed(6)})`
                : 'Unavailable'}
            </Text>
          </View>
        </View>

        <View style={styles.detailRow}>
          <Ionicons name="locate-outline" size={18} color={theme.colors.accentSecondary} />
          <View style={styles.detailText}>
            <Text style={styles.detailLabel}>GPS Accuracy</Text>
            <Text style={styles.detailValue}>
              {hasCoordinates
                ? `${formatAccuracyMeters(displayedAccuracy)} (${getAccuracyDescription(
                    classifyGpsAccuracy(displayedAccuracy)
                  )})`
                : 'Accuracy unavailable'}
            </Text>
          </View>
        </View>

        <View style={styles.detailRow}>
          <Ionicons name="speedometer-outline" size={18} color={theme.colors.accentSecondary} />
          <View style={styles.detailText}>
            <Text style={styles.detailLabel}>Current Speed</Text>
            <Text style={styles.detailValue}>
              {hasCoordinates ? formatSpeed(displayedSpeed) : 'Unavailable'}
            </Text>
          </View>
        </View>

        <View style={styles.detailRow}>
          <Ionicons name="analytics-outline" size={18} color={theme.colors.accentSecondary} />
          <View style={styles.detailText}>
            <Text style={styles.detailLabel}>Altitude</Text>
            <Text style={styles.detailValue}>
              {hasCoordinates ? formatAltitude(displayedAltitude) : 'Unavailable'}
            </Text>
          </View>
        </View>

        <View style={styles.detailRow}>
          <Ionicons name="battery-half-outline" size={18} color={theme.colors.accentSecondary} />
          <View style={styles.detailText}>
            <Text style={styles.detailLabel}>Device Battery & Area</Text>
            <Text style={styles.detailValue}>
              {typeof remoteDto?.batteryLevel === 'number'
                ? `${Math.round(remoteDto.batteryLevel)}%`
                : 'Battery unknown'}
              {remoteDto?.placeLabel ? ` • ${remoteDto.placeLabel}` : ''}
            </Text>
          </View>
        </View>

        <View style={[styles.detailRow, { borderBottomWidth: 0, paddingBottom: 0 }]}>
          <Ionicons name="time-outline" size={18} color={theme.colors.accentSecondary} />
          <View style={styles.detailText}>
            <Text style={styles.detailLabel}>Last Updated</Text>
            <Text style={styles.detailValue}>
              {displayedUpdatedAt
                ? `${formatRelativeTime(displayedUpdatedAt)} • ${formatTimestampTime(
                    displayedUpdatedAt
                  )}`
                : formatRelativeTime(member.lastSeenAt)}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.actionsWrap}>
        {isSelf ? (
          <SecondaryButton
            title={isLoadingLocation ? 'Refreshing GPS...' : 'Refresh Current GPS'}
            icon="refresh-outline"
            variant="outline"
            loading={isLoadingLocation}
            onPress={handleRefreshSelfGps}
          />
        ) : null}

        <PrimaryButton
          title="Focus on Google Map"
          icon="map-outline"
          onPress={() =>
            navigation.navigate('MainTabs', {
              screen: 'MapTab',
              params: { roomId: room.id, focusedMemberId: member.userId },
            })
          }
        />
      </View>
    </ScreenContainer>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    banner: {
      marginBottom: spacing.md,
    },
    accuracyBanner: {
      marginBottom: spacing.md,
    },
    profileCard: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.lg,
      alignItems: 'center',
      marginBottom: spacing.md,
    },
    name: {
      ...theme.typography.h1,
      marginTop: spacing.md,
    },
    username: {
      ...theme.typography.caption,
      marginTop: 2,
    },
    bioText: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
      textAlign: 'center',
      marginTop: spacing.xs + 2,
      maxWidth: 280,
    },
    badgeRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    infoCard: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.lg,
      marginBottom: spacing.lg,
    },
    cardHeading: {
      ...theme.typography.h3,
      marginBottom: spacing.md,
    },
    detailRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
      paddingVertical: spacing.sm + 4,
      borderBottomWidth: 1,
      borderBottomColor: theme.colors.divider,
    },
    detailText: {
      flex: 1,
    },
    detailLabel: {
      color: theme.colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    detailValue: {
      color: theme.colors.textPrimary,
      fontSize: 14,
      fontWeight: '600',
      marginTop: 2,
    },
    actionsWrap: {
      gap: spacing.sm + 2,
    },
  });
