import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { CompositeNavigationProp, useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import {
  ActionCard,
  Avatar,
  BrandLogo,
  EmptyState,
  MockBanner,
  RoomCard,
  ScreenContainer,
  SecondaryButton,
  StatCard,
  StatusBadge,
} from '../../components';
import { colors, radius, shadows, spacing, typography } from '../../theme';
import { MainTabParamList, RootStackParamList } from '../../types';
import { useAuth, useCrew } from '../../hooks';
import { getApiErrorBannerTitle } from '../../services';
import { MOCK_CURRENT_USER } from '../../mock';
import { formatRelativeTime } from '../../utils';

type HomeNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'HomeTab'>,
  NativeStackNavigationProp<RootStackParamList>
>;

export const HomeScreen: React.FC = () => {
  const navigation = useNavigation<HomeNavProp>();
  const { user } = useAuth();
  const {
    rooms,
    totalFriendsCount,
    currentlySharingCount,
    notifications,
    unreadNotificationCount,
    settings,
    isLoadingRooms,
    roomsError,
    refreshRooms,
    markAllNotificationsRead,
  } = useCrew();

  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const activeUser = user ?? MOCK_CURRENT_USER;

  return (
    <ScreenContainer
      scrollable
      refreshControl={
        <RefreshControl
          refreshing={isLoadingRooms && rooms.length > 0}
          onRefresh={() => {
            refreshRooms();
          }}
          tintColor={colors.accentSecondary}
        />
      }
    >
      {/* Top Header */}
      <View style={styles.header}>
        <View style={styles.headerBrand}>
          <BrandLogo size="sm" showText={false} />
          <View>
            <Text style={styles.headerAppTitle}>
              FindMy<Text style={{ color: colors.accentSecondary }}>Crew</Text>
            </Text>
            <Text style={styles.headerSub}>Private Crew Spaces</Text>
          </View>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={() => setNotificationsOpen(true)}
            style={styles.bellBtn}
            accessibilityRole="button"
            accessibilityLabel="Open notifications"
          >
            <Ionicons
              name="notifications-outline"
              size={21}
              color={colors.textPrimary}
            />
            {unreadNotificationCount > 0 ? (
              <View style={styles.unreadBadge}>
                <Text style={styles.unreadText}>{unreadNotificationCount}</Text>
              </View>
            ) : null}
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => navigation.navigate('ProfileTab')}
            accessibilityRole="button"
            accessibilityLabel="Open profile"
          >
            <Avatar
              initials={activeUser.avatarInitials}
              color={activeUser.avatarColor}
              imageUrl={activeUser.profileImageUrl}
              size={40}
              presenceStatus={
                settings.isLocationSharingEnabled ? 'ONLINE' : 'SHARING_DISABLED'
              }
            />
          </TouchableOpacity>
        </View>
      </View>

      {/* Welcome Hero */}
      <LinearGradient
        colors={colors.gradients.hero}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.heroCard, shadows.card]}
      >
        <View style={styles.heroTopRow}>
          <StatusBadge
            label={
              settings.isLocationSharingEnabled
                ? 'Sharing Preview Active'
                : 'Location Sharing Off (Default)'
            }
            tone={settings.isLocationSharingEnabled ? 'success' : 'warning'}
            icon={
              settings.isLocationSharingEnabled ? 'radio' : 'shield-checkmark-outline'
            }
          />
          <TouchableOpacity
            onPress={() => navigation.navigate('Settings')}
            style={styles.privacyShortcut}
          >
            <Ionicons name="options-outline" size={16} color={colors.accentSecondary} />
          </TouchableOpacity>
        </View>

        <Text style={styles.welcomeTitle}>Hey, Welcome Back!</Text>
        <Text style={styles.welcomeSubtitle}>Where is your crew today?</Text>
        <Text style={styles.welcomeMeta}>
          Signed in as {activeUser.fullName}
        </Text>
      </LinearGradient>

      {/* Quick Statistics */}
      <View style={styles.statsRow}>
        <StatCard
          label="Total Rooms"
          value={rooms.length}
          icon="albums-outline"
          accentColor={colors.accentPrimary}
        />
        <StatCard
          label="Total Friends"
          value={totalFriendsCount}
          icon="people-outline"
          accentColor={colors.accentSecondary}
        />
        <StatCard
          label="Sharing"
          value={currentlySharingCount}
          icon="radio-outline"
          accentColor={colors.success}
        />
      </View>

      {/* Main Action Cards */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Quick Actions</Text>
      </View>
      <View style={styles.actionsGrid}>
        <ActionCard
          title="Create a Room"
          subtitle="Start a private crew and generate an invite code."
          icon="add-circle-outline"
          accentColor={colors.accentSecondary}
          featured
          onPress={() => navigation.navigate('CreateRoom')}
          testID="home-create-room-btn"
        />
        <ActionCard
          title="Join a Room"
          subtitle="Enter a friend's invite code to connect."
          icon="enter-outline"
          accentColor={colors.success}
          onPress={() => navigation.navigate('JoinRoom')}
          testID="home-join-room-btn"
        />
      </View>

      {/* My Rooms Section */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>My Rooms</Text>
        <TouchableOpacity onPress={() => navigation.navigate('RoomsTab')}>
          <Text style={styles.sectionLink}>See all ({rooms.length})</Text>
        </TouchableOpacity>
      </View>

      {roomsError ? (
        <View style={{ marginBottom: spacing.md, gap: spacing.sm }}>
          <MockBanner
            tone="warning"
            title={getApiErrorBannerTitle(roomsError, 'Unable to Load Rooms')}
            message={roomsError.message}
          />
          <SecondaryButton
            title="Retry Loading Rooms"
            icon="refresh-outline"
            variant="outline"
            onPress={() => {
              refreshRooms();
            }}
          />
        </View>
      ) : null}

      {isLoadingRooms && rooms.length === 0 ? (
        <View style={{ paddingVertical: spacing.xl, alignItems: 'center', gap: spacing.sm }}>
          <ActivityIndicator size="small" color={colors.accentSecondary} />
          <Text style={styles.headerSub}>Loading your crew rooms...</Text>
        </View>
      ) : rooms.length === 0 ? (
        <EmptyState
          icon="compass-outline"
          title="No Rooms Yet"
          description="Create your own private room or join a friend's crew with an invitation code."
          actionLabel="Create a Room"
          onAction={() => navigation.navigate('CreateRoom')}
          secondaryActionLabel="Join a Room"
          onSecondaryAction={() => navigation.navigate('JoinRoom')}
        />
      ) : (
        rooms.map((room) => (
          <RoomCard
            key={room.id}
            room={room}
            isAdmin={
              room.currentUserRole === 'ADMIN' ||
              room.createdByUserId === activeUser.id
            }
            onViewRoom={() =>
              navigation.navigate('RoomDetails', { roomId: room.id })
            }
            onOpenMap={() =>
              navigation.navigate('MapTab', { roomId: room.id })
            }
          />
        ))
      )}

      {/* Notifications Drawer/Modal */}
      <Modal
        transparent
        visible={notificationsOpen}
        animationType="fade"
        onRequestClose={() => setNotificationsOpen(false)}
      >
        <TouchableWithoutFeedback onPress={() => setNotificationsOpen(false)}>
          <View style={styles.modalBackdrop}>
            <TouchableWithoutFeedback>
              <View style={[styles.notifCard, shadows.floating]}>
                <View style={styles.notifHeader}>
                  <Text style={styles.notifTitle}>Activity & Invites</Text>
                  <TouchableOpacity
                    onPress={markAllNotificationsRead}
                    style={styles.markReadBtn}
                  >
                    <Text style={styles.markReadText}>Mark all read</Text>
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.notifList}>
                  {notifications.length === 0 ? (
                    <Text style={styles.notifItemMsg}>
                      No pending room invitations right now.
                    </Text>
                  ) : (
                    notifications.map((item) => (
                      <TouchableOpacity
                        key={item.id}
                        onPress={() => {
                          setNotificationsOpen(false);
                          if (item.type === 'INVITE') {
                            navigation.navigate('RoomsTab');
                          } else if (item.relatedRoomId) {
                            navigation.navigate('RoomDetails', {
                              roomId: item.relatedRoomId,
                            });
                          }
                        }}
                        style={[
                          styles.notifItem,
                          !item.isRead && styles.notifItemUnread,
                        ]}
                      >
                        <View style={styles.notifDotWrap}>
                          <View
                            style={[
                              styles.notifDot,
                              {
                                backgroundColor: item.isRead
                                  ? colors.textMuted
                                  : colors.accentSecondary,
                              },
                            ]}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.notifItemTitle}>{item.title}</Text>
                          <Text style={styles.notifItemMsg}>{item.message}</Text>
                          <Text style={styles.notifItemTime}>
                            {formatRelativeTime(item.timestamp)}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    ))
                  )}
                </ScrollView>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
  },
  headerBrand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
  },
  headerAppTitle: {
    color: colors.textPrimary,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  headerSub: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 4,
  },
  bellBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: colors.backgroundSecondary,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  unreadBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: colors.backgroundPrimary,
  },
  unreadText: {
    color: colors.onPrimary,
    fontSize: 10,
    fontWeight: '800',
  },
  heroCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  privacyShortcut: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.backgroundElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  welcomeTitle: {
    ...typography.h1,
  },
  welcomeSubtitle: {
    color: colors.accentSecondary,
    fontSize: 16,
    fontWeight: '600',
    marginTop: 4,
  },
  welcomeMeta: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: spacing.sm,
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.sm + 2,
    marginBottom: spacing.lg,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm + 4,
  },
  sectionTitle: {
    ...typography.h3,
  },
  sectionLink: {
    color: colors.accentSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  actionsGrid: {
    flexDirection: 'row',
    gap: spacing.sm + 4,
    marginBottom: spacing.lg,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.backgroundOverlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  notifCard: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '72%',
    backgroundColor: colors.backgroundSecondary,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.lg,
  },
  notifHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  notifTitle: {
    ...typography.h2,
  },
  markReadBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  markReadText: {
    color: colors.accentSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  notifList: {
    maxHeight: 320,
  },
  notifItem: {
    flexDirection: 'row',
    gap: spacing.sm + 2,
    padding: spacing.sm + 4,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.sm,
    backgroundColor: colors.backgroundPrimary,
  },
  notifItemUnread: {
    borderColor: colors.borderStrong,
    backgroundColor: colors.backgroundElevated,
  },
  notifDotWrap: {
    paddingTop: 5,
  },
  notifDot: {
    width: 8,
    height: 8,
    borderRadius: radius.full,
  },
  notifItemTitle: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  notifItemMsg: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  notifItemTime: {
    color: colors.textMuted,
    fontSize: 11,
    marginTop: 4,
  },
});
