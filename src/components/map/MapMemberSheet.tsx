import React from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Location, RoomMember } from '../../types';
import { colors, radius, shadows, spacing, typography } from '../../theme';
import { Avatar } from '../common/Avatar';
import { StatusBadge } from '../common/StatusBadge';
import {
  formatAccuracyMeters,
  formatLatitude,
  formatLongitude,
  formatRelativeTime,
  formatSpeed,
  formatTimestampTime,
  getPresenceLabel,
} from '../../utils';
import {
  classifyGpsAccuracy,
  getAccuracyDescription,
} from '../../services/location';

interface MapMemberSheetProps {
  roomName: string;
  members: RoomMember[];
  locationsByUserId: Record<string, Location>;
  currentUserDeviceLocation?: Location;
  isSelfSharing?: boolean;
  isLoadingLocation?: boolean;
  selectedUserId: string | null;
  currentUserId: string;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onSelectMember: (member: RoomMember) => void;
  onInspectMember: (member: RoomMember) => void;
}

function getLiveChipStatusLabel(
  member: RoomMember,
  loc: Location | undefined,
  isSelf: boolean,
  isSelfSharing: boolean
): string {
  if (isSelf) {
    if (isSelfSharing) {
      return loc ? 'Sharing Live' : 'Waiting GPS';
    }
    return loc ? 'GPS Ready' : 'GPS Needed';
  }
  switch (member.locationStatus) {
    case 'LIVE':
      return 'Live';
    case 'STALE':
      return 'Stale GPS';
    case 'OFFLINE':
      return 'Offline';
    case 'LOCATION_UNAVAILABLE':
      return 'Searching GPS';
    case 'SHARING_DISABLED':
    default:
      return member.isSharingLocation && loc ? 'Live' : 'Sharing Off';
  }
}

export const MapMemberSheet: React.FC<MapMemberSheetProps> = ({
  roomName,
  members,
  locationsByUserId,
  currentUserDeviceLocation,
  isSelfSharing = false,
  isLoadingLocation = false,
  selectedUserId,
  currentUserId,
  isExpanded,
  onToggleExpand,
  onSelectMember,
  onInspectMember,
}) => {
  const getMemberLocation = (member: RoomMember): Location | undefined => {
    if (member.userId === currentUserId) {
      return currentUserDeviceLocation;
    }
    return locationsByUserId[member.userId];
  };

  const activeCount = members.filter((m) => {
    if (m.userId === currentUserId) {
      return isSelfSharing;
    }
    return m.isSharingLocation && m.presenceStatus !== 'OFFLINE';
  }).length;

  const selectedMember =
    members.find((m) => m.userId === selectedUserId) ?? null;
  const selectedLocation = selectedMember
    ? getMemberLocation(selectedMember)
    : undefined;
  const isSelectedSelf = selectedMember?.userId === currentUserId;

  const renderGpsTelemetryPills = (loc: Location) => {
    const accuracyClass = classifyGpsAccuracy(loc.accuracyMeters);
    const accuracyLabel = getAccuracyDescription(accuracyClass);
    return (
      <View style={styles.telemetryRow}>
        <View style={styles.telemetryPill}>
          <Ionicons name="compass-outline" size={12} color={colors.textSecondary} />
          <Text style={styles.telemetryText}>
            Lat {formatLatitude(loc.latitude, 5)} • Lng {formatLongitude(loc.longitude, 5)}
          </Text>
        </View>
        <View style={styles.telemetryPill}>
          <Ionicons name="locate-outline" size={12} color={colors.textSecondary} />
          <Text style={styles.telemetryText}>
            {formatAccuracyMeters(loc.accuracyMeters)} ({accuracyLabel})
          </Text>
        </View>
        <View style={styles.telemetryPill}>
          <Ionicons name="speedometer-outline" size={12} color={colors.textSecondary} />
          <Text style={styles.telemetryText}>
            Speed: {formatSpeed(loc.speedMps)}
          </Text>
        </View>
        <View style={styles.telemetryPill}>
          <Ionicons name="time-outline" size={12} color={colors.textSecondary} />
          <Text style={styles.telemetryText}>
            {formatRelativeTime(loc.updatedAt)} ({formatTimestampTime(loc.updatedAt)})
          </Text>
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.sheet, shadows.floating]}>
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={onToggleExpand}
        style={styles.handleArea}
        accessibilityLabel="Toggle crew member sheet"
      >
        <View style={styles.handleBar} />
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <Text style={styles.roomName} numberOfLines={1}>
              {roomName}
            </Text>
            <Text style={styles.summary}>
              {members.length > 0
                ? `${activeCount} of ${members.length} sharing live • ${
                    isSelfSharing ? 'Your location is LIVE' : 'Your sharing is OFF'
                  }`
                : 'Your device GPS position (Create or join a room to share)'}
            </Text>
          </View>
          <View style={styles.expandChip}>
            <Text style={styles.expandText}>
              {isExpanded ? 'Compact' : 'Crew List'}
            </Text>
            <Ionicons
              name={isExpanded ? 'chevron-down' : 'chevron-up'}
              size={15}
              color={colors.accentSecondary}
            />
          </View>
        </View>
      </TouchableOpacity>

      {selectedMember ? (
        <View style={styles.selectedCard}>
          <View style={styles.selectedTop}>
            <Avatar
              initials={selectedMember.user.avatarInitials}
              color={selectedMember.user.avatarColor}
              size={42}
              presenceStatus={selectedMember.presenceStatus}
              ringColor={selectedMember.markerColor}
            />
            <View style={styles.selectedInfo}>
              <Text style={styles.selectedName} numberOfLines={1}>
                {selectedMember.user.fullName}
                {isSelectedSelf ? ' (You)' : ''}
              </Text>
              <Text style={styles.selectedPlace} numberOfLines={1}>
                {selectedLocation
                  ? isSelectedSelf && !selectedLocation.isSample
                    ? `${isSelfSharing ? 'Sharing Live' : 'Private GPS'} • ${formatTimestampTime(
                        selectedLocation.updatedAt
                      )}`
                    : `${selectedLocation.placeLabel} • ${formatRelativeTime(
                        selectedLocation.updatedAt
                      )}`
                  : isSelectedSelf
                  ? isLoadingLocation
                    ? 'Acquiring high-accuracy GPS fix...'
                    : 'Current GPS fix unavailable'
                  : selectedMember.locationStatus === 'LOCATION_UNAVAILABLE'
                  ? 'Sharing active — waiting for device GPS fix'
                  : selectedMember.presenceStatus === 'OFFLINE'
                  ? `Offline • Last seen ${formatRelativeTime(selectedMember.lastSeenAt)}`
                  : 'Sharing off — location stays private'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => onInspectMember(selectedMember)}
              style={styles.detailsBtn}
            >
              <Text style={styles.detailsBtnText}>Details</Text>
            </TouchableOpacity>
          </View>

          {selectedLocation ? renderGpsTelemetryPills(selectedLocation) : null}
        </View>
      ) : currentUserDeviceLocation ? (
        <View style={styles.selectedCard}>
          <View style={styles.selectedTop}>
            <View style={styles.gpsBadgeIcon}>
              {isLoadingLocation ? (
                <ActivityIndicator size="small" color={colors.accentSecondary} />
              ) : (
                <Ionicons name="navigate" size={18} color={colors.accentSecondary} />
              )}
            </View>
            <View style={styles.selectedInfo}>
              <Text style={styles.selectedName}>
                {isSelfSharing ? 'Your Location: Sharing Live' : 'Current Location: Detected'}
              </Text>
              <Text style={styles.selectedPlace} numberOfLines={1}>
                GPS Status: {isLoadingLocation ? 'Refreshing high accuracy...' : 'Active Foreground Fix'}
              </Text>
            </View>
            <StatusBadge
              label={isSelfSharing ? 'Live to Crew' : 'Private to You'}
              tone={isSelfSharing ? 'success' : 'accent'}
            />
          </View>

          {renderGpsTelemetryPills(currentUserDeviceLocation)}
        </View>
      ) : null}

      {members.length > 0 ? (
        <ScrollView
          horizontal={!isExpanded}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          style={isExpanded ? styles.verticalList : styles.horizontalList}
          contentContainerStyle={
            isExpanded ? styles.verticalContent : styles.horizontalContent
          }
        >
          {members.map((member) => {
            const isSelf = member.userId === currentUserId;
            const loc = getMemberLocation(member);
            const isSelected = member.userId === selectedUserId;

            if (isExpanded) {
              return (
                <TouchableOpacity
                  key={member.id}
                  onPress={() => onSelectMember(member)}
                  style={[styles.rowItem, isSelected && styles.rowItemSelected]}
                >
                  <Avatar
                    initials={member.user.avatarInitials}
                    color={member.user.avatarColor}
                    size={40}
                    presenceStatus={member.presenceStatus}
                    ringColor={member.markerColor}
                  />
                  <View style={styles.rowText}>
                    <Text style={styles.rowName}>
                      {member.user.fullName}
                      {isSelf ? ' (You)' : ''}
                    </Text>
                    <Text style={styles.rowSub} numberOfLines={1}>
                      {isSelf && loc
                        ? `${formatAccuracyMeters(loc.accuracyMeters)} • ${formatRelativeTime(
                            loc.updatedAt
                          )}`
                        : member.isSharingLocation && loc
                        ? `${loc.placeLabel} (${formatAccuracyMeters(
                            loc.accuracyMeters
                          )}) • ${formatRelativeTime(loc.updatedAt)}`
                        : getPresenceLabel(member.presenceStatus)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => onInspectMember(member)}
                    style={styles.inspectIconBtn}
                    accessibilityLabel={`Inspect ${member.user.fullName}`}
                  >
                    <Ionicons
                      name="information-circle-outline"
                      size={20}
                      color={colors.accentSecondary}
                    />
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            }

            return (
              <TouchableOpacity
                key={member.id}
                onPress={() => onSelectMember(member)}
                style={[styles.chipItem, isSelected && styles.chipItemSelected]}
              >
                <Avatar
                  initials={member.user.avatarInitials}
                  color={member.user.avatarColor}
                  size={34}
                  presenceStatus={member.presenceStatus}
                  ringColor={member.markerColor}
                />
                <View style={styles.chipText}>
                  <Text style={styles.chipName} numberOfLines={1}>
                    {isSelf ? 'You' : member.user.fullName.split(' ')[0]}
                  </Text>
                  <Text style={styles.chipStatus} numberOfLines={1}>
                    {getLiveChipStatusLabel(member, loc, isSelf, isSelfSharing)}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: colors.backgroundSecondary,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.borderSubtle,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    paddingTop: spacing.sm,
  },
  handleArea: {
    paddingBottom: spacing.sm,
  },
  handleBar: {
    width: 42,
    height: 4,
    borderRadius: radius.full,
    backgroundColor: colors.borderStrong,
    alignSelf: 'center',
    marginBottom: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerLeft: {
    flex: 1,
  },
  roomName: {
    ...typography.h3,
    fontSize: 16,
  },
  summary: {
    ...typography.caption,
    fontSize: 12,
    marginTop: 1,
  },
  expandChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  expandText: {
    color: colors.accentSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  selectedCard: {
    backgroundColor: colors.accentSoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.accentPrimary,
    padding: spacing.sm + 4,
    marginBottom: spacing.sm + 2,
  },
  selectedTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
  },
  gpsBadgeIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.full,
    backgroundColor: colors.backgroundSecondary,
    borderWidth: 1,
    borderColor: colors.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedInfo: {
    flex: 1,
  },
  selectedName: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  selectedPlace: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  detailsBtn: {
    backgroundColor: colors.accentPrimary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.sm,
  },
  detailsBtnText: {
    color: colors.onPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  telemetryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
    flexWrap: 'wrap',
  },
  telemetryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.backgroundSecondary,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  telemetryText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  horizontalList: {
    maxHeight: 62,
  },
  horizontalContent: {
    gap: spacing.sm,
    paddingVertical: 2,
  },
  chipItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.backgroundPrimary,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minWidth: 126,
  },
  chipItemSelected: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentSoft,
  },
  chipText: {
    flex: 1,
  },
  chipName: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  chipStatus: {
    color: colors.textSecondary,
    fontSize: 11,
  },
  verticalList: {
    maxHeight: 195,
  },
  verticalContent: {
    gap: spacing.sm,
    paddingVertical: 4,
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    backgroundColor: colors.backgroundPrimary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.sm + 2,
  },
  rowItemSelected: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentSoft,
  },
  rowText: {
    flex: 1,
  },
  rowName: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  rowSub: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  inspectIconBtn: {
    padding: 4,
  },
});
