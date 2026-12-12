import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  LayoutAnimation,
  LayoutChangeEvent,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  UIManager,
  useWindowDimensions,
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

if (
  Platform.OS === 'android' &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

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
  onSetExpanded?: (expanded: boolean) => void;
  onSelectMember: (member: RoomMember) => void;
  onClearSelection?: () => void;
  onInspectMember: (member: RoomMember) => void;
  onHeightChange?: (height: number) => void;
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
    case 'BUFFERED':
      return 'Buffered GPS';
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

function getMemberBadgeTone(
  member: RoomMember,
  loc: Location | undefined,
  isSelf: boolean,
  isSelfSharing: boolean
): 'success' | 'warning' | 'neutral' {
  if (isSelf) {
    if (!isSelfSharing) return 'neutral';
    return loc ? 'success' : 'warning';
  }
  if (member.locationStatus === 'LIVE') return 'success';
  if (
    member.locationStatus === 'BUFFERED' ||
    member.locationStatus === 'STALE' ||
    member.locationStatus === 'LOCATION_UNAVAILABLE'
  ) {
    return 'warning';
  }
  return member.isSharingLocation && loc ? 'success' : 'neutral';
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
  onSetExpanded,
  onSelectMember,
  onClearSelection,
  onInspectMember,
  onHeightChange,
}) => {
  const { height: windowHeight } = useWindowDimensions();
  const dragOffsetY = useRef(new Animated.Value(0)).current;

  const isExpandedRef = useRef(isExpanded);
  isExpandedRef.current = isExpanded;
  const selectedUserIdRef = useRef(selectedUserId);
  selectedUserIdRef.current = selectedUserId;

  const setExpandedSmooth = useCallback(
    (next: boolean) => {
      if (Platform.OS !== 'web') {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      }
      if (onSetExpanded) {
        onSetExpanded(next);
      } else if (next !== isExpandedRef.current) {
        onToggleExpand();
      }
    },
    [onSetExpanded, onToggleExpand]
  );

  const setExpandedRef = useRef(setExpandedSmooth);
  setExpandedRef.current = setExpandedSmooth;
  const onClearSelectionRef = useRef(onClearSelection);
  onClearSelectionRef.current = onClearSelection;

  // Support both swipe-up to expand and swipe-down to collapse cleanly
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          Math.abs(gesture.dy) > 8 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderMove: (_evt, gesture) => {
          const clamped = Math.max(-44, Math.min(44, gesture.dy * 0.45));
          dragOffsetY.setValue(clamped);
        },
        onPanResponderRelease: (_evt, gesture) => {
          Animated.spring(dragOffsetY, {
            toValue: 0,
            useNativeDriver: true,
            bounciness: 4,
          }).start();

          const swipedUp = gesture.dy <= -24 || gesture.vy <= -0.35;
          const swipedDown = gesture.dy >= 24 || gesture.vy >= 0.35;

          if (swipedUp && !isExpandedRef.current) {
            setExpandedRef.current(true);
            return;
          }
          if (swipedDown) {
            if (isExpandedRef.current) {
              setExpandedRef.current(false);
            } else if (selectedUserIdRef.current && onClearSelectionRef.current) {
              onClearSelectionRef.current();
            }
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(dragOffsetY, {
            toValue: 0,
            useNativeDriver: true,
          }).start();
        },
      }),
    [dragOffsetY]
  );

  useEffect(() => {
    dragOffsetY.setValue(0);
  }, [dragOffsetY, isExpanded]);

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

  const listMaxHeight = Math.max(150, Math.min(Math.round(windowHeight * 0.28), 240));
  const sheetMaxHeight = Math.max(240, Math.round(windowHeight * 0.46));

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = Math.round(e.nativeEvent.layout.height);
      if (h > 0) {
        onHeightChange?.(h);
      }
    },
    [onHeightChange]
  );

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

  const compactSummary =
    members.length > 0
      ? `${activeCount} of ${members.length} sharing live • ${
          isExpanded
            ? 'Swipe down to collapse'
            : isSelfSharing
            ? 'Your location is LIVE'
            : 'Tap or swipe up for crew'
        }`
      : 'Your device GPS position (Create or join a room to share)';

  return (
    <Animated.View
      onLayout={handleLayout}
      accessibilityState={{ expanded: isExpanded }}
      style={[
        styles.sheet,
        shadows.floating,
        {
          maxHeight: isExpanded || selectedMember ? sheetMaxHeight : undefined,
          transform: [{ translateY: dragOffsetY }],
        },
      ]}
    >
      {/* Draggable / Tappable Sheet Handle & Collapsed Summary Header (State A Default) */}
      <View {...panResponder.panHandlers}>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => setExpandedSmooth(!isExpanded)}
          style={styles.handleArea}
          accessibilityRole="button"
          accessibilityLabel={
            isExpanded ? 'Collapse crew member panel' : 'Expand crew member panel'
          }
          accessibilityHint="Tap or swipe vertically to expand or collapse the room member list"
        >
          <View style={styles.handleBar} />
          <View style={styles.headerRow}>
            <View style={styles.headerLeft}>
              <Text style={styles.roomName} numberOfLines={1}>
                {roomName}
              </Text>
              <Text style={styles.summary} numberOfLines={1}>
                {compactSummary}
              </Text>
            </View>
            <View style={styles.expandChip}>
              <Text style={styles.expandText}>
                {isExpanded
                  ? 'Collapse'
                  : members.length > 0
                  ? `Crew (${members.length})`
                  : 'GPS Info'}
              </Text>
              <Ionicons
                name={isExpanded ? 'chevron-down' : 'chevron-up'}
                size={15}
                color={colors.accentSecondary}
              />
            </View>
          </View>
        </TouchableOpacity>
      </View>

      {/* Focused Member Info Panel (Opens only when a marker or member is tapped) */}
      {selectedMember ? (
        <View style={styles.selectedCard}>
          <View style={styles.selectedTop}>
            <Avatar
              initials={selectedMember.user.avatarInitials}
              color={selectedMember.user.avatarColor}
              imageUrl={selectedMember.user.profileImageUrl}
              size={40}
              presenceStatus={selectedMember.presenceStatus}
              ringColor={selectedMember.markerColor}
            />
            <View style={styles.selectedInfo}>
              <View style={styles.selectedHeaderRow}>
                <Text style={styles.selectedName} numberOfLines={1}>
                  {selectedMember.user.fullName}
                  {isSelectedSelf ? ' (You)' : ''}
                </Text>
                <StatusBadge
                  label={getLiveChipStatusLabel(
                    selectedMember,
                    selectedLocation,
                    isSelectedSelf,
                    isSelfSharing
                  )}
                  tone={getMemberBadgeTone(
                    selectedMember,
                    selectedLocation,
                    isSelectedSelf,
                    isSelfSharing
                  )}
                />
              </View>
              <Text style={styles.selectedPlace} numberOfLines={1}>
                {selectedLocation
                  ? isSelectedSelf && !selectedLocation.isSample
                    ? `${isSelfSharing ? 'Sharing Live' : 'Private GPS'} • ${formatTimestampTime(
                        selectedLocation.updatedAt
                      )}`
                    : `${
                        selectedMember.locationStatus === 'STALE'
                          ? 'Last known location'
                          : selectedMember.locationStatus === 'BUFFERED'
                          ? 'Buffered offline fix'
                          : selectedLocation.placeLabel
                      } • ${formatRelativeTime(selectedLocation.updatedAt)}`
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
            <View style={styles.selectedActions}>
              {onClearSelection ? (
                <TouchableOpacity
                  onPress={onClearSelection}
                  accessibilityRole="button"
                  accessibilityLabel="Show all crew members on map"
                  style={styles.clearSelectionBtn}
                >
                  <Text style={styles.clearSelectionText}>All Crew</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                onPress={() => onInspectMember(selectedMember)}
                style={styles.detailsBtn}
              >
                <Text style={styles.detailsBtnText}>Details</Text>
              </TouchableOpacity>
            </View>
          </View>

          {selectedLocation ? renderGpsTelemetryPills(selectedLocation) : null}
        </View>
      ) : null}

      {/* State B (Expanded): Compact Device GPS status (when needed) + Full Scrollable Member List */}
      {isExpanded ? (
        <View style={styles.expandedContent}>
          {!selectedMember && currentUserDeviceLocation ? (
            <View style={styles.compactSelfBar}>
              <View style={styles.compactSelfLeft}>
                {isLoadingLocation ? (
                  <ActivityIndicator size="small" color={colors.accentSecondary} />
                ) : (
                  <Ionicons name="navigate" size={16} color={colors.accentSecondary} />
                )}
                <View style={styles.compactSelfText}>
                  <Text style={styles.compactSelfTitle} numberOfLines={1}>
                    {isSelfSharing ? 'Your Location: Sharing Live' : 'Your Device GPS Detected'}
                  </Text>
                  <Text style={styles.compactSelfSub} numberOfLines={1}>
                    {formatAccuracyMeters(currentUserDeviceLocation.accuracyMeters)} •{' '}
                    {formatRelativeTime(currentUserDeviceLocation.updatedAt)}
                  </Text>
                </View>
              </View>
              <StatusBadge
                label={isSelfSharing ? 'Live to Crew' : 'Private'}
                tone={isSelfSharing ? 'success' : 'accent'}
              />
            </View>
          ) : null}

          {members.length > 0 ? (
            <ScrollView
              nestedScrollEnabled
              showsVerticalScrollIndicator={false}
              style={[styles.verticalList, { maxHeight: listMaxHeight }]}
              contentContainerStyle={styles.verticalContent}
            >
              {members.map((member) => {
                const isSelf = member.userId === currentUserId;
                const loc = getMemberLocation(member);
                const isSelected = member.userId === selectedUserId;
                const statusText = getLiveChipStatusLabel(
                  member,
                  loc,
                  isSelf,
                  isSelfSharing
                );
                const statusTone = getMemberBadgeTone(
                  member,
                  loc,
                  isSelf,
                  isSelfSharing
                );

                return (
                  <TouchableOpacity
                    key={member.id}
                    onPress={() => onSelectMember(member)}
                    style={[styles.rowItem, isSelected && styles.rowItemSelected]}
                  >
                    <Avatar
                      initials={member.user.avatarInitials}
                      color={member.user.avatarColor}
                      imageUrl={member.user.profileImageUrl}
                      size={40}
                      presenceStatus={member.presenceStatus}
                      ringColor={member.markerColor}
                    />
                    <View style={styles.rowText}>
                      <View style={styles.rowTopLine}>
                        <Text style={styles.rowName} numberOfLines={1}>
                          {member.user.fullName}
                          {isSelf ? ' (You)' : ''}
                        </Text>
                        <StatusBadge label={statusText} tone={statusTone} />
                      </View>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {isSelf && loc
                          ? `${formatAccuracyMeters(loc.accuracyMeters)} • Updated ${formatRelativeTime(
                              loc.updatedAt
                            )}`
                          : member.isSharingLocation && loc
                          ? `${loc.placeLabel} (${formatAccuracyMeters(
                              loc.accuracyMeters
                            )}) • ${formatRelativeTime(loc.updatedAt)}`
                          : `${getPresenceLabel(member.presenceStatus)} • Last seen ${formatRelativeTime(
                              member.lastSeenAt
                            )}`}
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
              })}
            </ScrollView>
          ) : (
            <Text style={styles.emptyExpandedHint}>
              Create or join a private room to see crew members here.
            </Text>
          )}
        </View>
      ) : null}
    </Animated.View>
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
    paddingBottom: spacing.sm + 4,
    paddingTop: spacing.xs + 4,
  },
  handleArea: {
    paddingBottom: spacing.xs + 2,
  },
  handleBar: {
    width: 42,
    height: 4,
    borderRadius: radius.full,
    backgroundColor: colors.borderStrong,
    alignSelf: 'center',
    marginBottom: spacing.xs + 2,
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
    flexShrink: 0,
  },
  expandText: {
    color: colors.accentSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  selectedCard: {
    backgroundColor: colors.backgroundPrimary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.sm + 2,
    marginTop: spacing.xs + 2,
    marginBottom: spacing.xs + 2,
  },
  selectedTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  selectedInfo: {
    flex: 1,
  },
  selectedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  selectedActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  clearSelectionBtn: {
    backgroundColor: colors.backgroundSecondary,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.sm,
  },
  clearSelectionText: {
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: '700',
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
  expandedContent: {
    marginTop: spacing.xs + 2,
    gap: spacing.xs + 2,
  },
  compactSelfBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    backgroundColor: colors.backgroundPrimary,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 3,
  },
  compactSelfLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  compactSelfText: {
    flex: 1,
  },
  compactSelfTitle: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  compactSelfSub: {
    color: colors.textSecondary,
    fontSize: 11,
  },
  verticalList: {
    maxHeight: 220,
  },
  verticalContent: {
    gap: spacing.sm,
    paddingVertical: 2,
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
  rowTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  rowName: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    flexShrink: 1,
  },
  rowSub: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  inspectIconBtn: {
    padding: 4,
  },
  emptyExpandedHint: {
    ...typography.caption,
    textAlign: 'center',
    paddingVertical: spacing.sm,
  },
});
