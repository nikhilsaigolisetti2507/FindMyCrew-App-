import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  AppTextInput,
  IconButton,
  InviteQrCodeCard,
  MockBanner,
  PrimaryButton,
  QrScannerModal,
  ScreenContainer,
  SecondaryButton,
} from '../../components';
import { ROOM_ICON_OPTIONS } from '../../constants';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { Room, RoomIconName, RootStackParamList } from '../../types';
import { useAuth, useCrew, useInviteActions, useToast } from '../../hooks';
import {
  getApiErrorBannerTitle,
  InvitationPreview,
  roomApiService,
  setPendingInviteCode,
  triggerAndroidApkDownload,
} from '../../services';
import {
  extractInviteCodeFromQrPayload,
  normalizeInviteCode,
  validateInviteCode,
  validateRoomName,
} from '../../utils';

function extractInviteCodeFromBrowserLocation(): string {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return '';
  }
  try {
    const pathname = window.location?.pathname || '';
    const match = pathname.match(/\/join\/([^/?#]+)/i);
    if (match?.[1]) {
      return extractInviteCodeFromQrPayload(decodeURIComponent(match[1]));
    }
    const params = new URLSearchParams(window.location?.search || '');
    const q = params.get('code');
    if (q) {
      return extractInviteCodeFromQrPayload(q);
    }
  } catch {
    // Ignore malformed browser URL
  }
  return '';
}

export interface CreateJoinRoomScreenProps {
  route?: {
    params?: {
      initialTab?: 'create' | 'join';
      prefilledCode?: string;
    };
  };
  initialTabOverride?: 'create' | 'join';
}

export const CreateJoinRoomScreen: React.FC<CreateJoinRoomScreenProps> = ({
  route,
  initialTabOverride,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { user, isAuthenticated, isRestoringSession } = useAuth();
  const isSignedIn = Boolean(isAuthenticated || user);
  const { createRoom, joinRoomWithOutcome, isBusy } = useCrew();
  const { copyInviteCode, shareRoomInvite } = useInviteActions();
  const { showToast } = useToast();

  const resolvedDeepLinkCode = useMemo(() => {
    const paramCode = route?.params?.prefilledCode
      ? extractInviteCodeFromQrPayload(route.params.prefilledCode)
      : '';
    return paramCode || extractInviteCodeFromBrowserLocation();
  }, [route?.params?.prefilledCode]);

  const startTab: 'create' | 'join' =
    initialTabOverride ??
    route?.params?.initialTab ??
    (resolvedDeepLinkCode ? 'join' : 'create');
  const [activeTab, setActiveTab] = useState<'create' | 'join'>(startTab);

  // Create state
  const [roomName, setRoomName] = useState('');
  const [description, setDescription] = useState('');
  const [requireApproval, setRequireApproval] = useState(false);
  const [selectedIcon, setSelectedIcon] = useState<RoomIconName>('compass');
  const [nameError, setNameError] = useState<string | undefined>();
  const [createError, setCreateError] = useState<string | undefined>();
  const [createdRoom, setCreatedRoom] = useState<Room | null>(null);

  // Join state
  const [code, setCode] = useState(resolvedDeepLinkCode);
  const [joinError, setJoinError] = useState<string | undefined>();
  const [qrScannerVisible, setQrScannerVisible] = useState(false);
  const [pendingApprovalRoom, setPendingApprovalRoom] = useState<Room | null>(
    null
  );
  const [invitePreview, setInvitePreview] = useState<InvitationPreview | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isOpeningFallbackDownload, setIsOpeningFallbackDownload] = useState(false);

  useEffect(() => {
    if (resolvedDeepLinkCode) {
      setCode(resolvedDeepLinkCode);
      setActiveTab('join');
    }
  }, [resolvedDeepLinkCode]);

  useEffect(() => {
    const targetCode = normalizeInviteCode(code);
    const check = validateInviteCode(targetCode);
    const shouldFetchPreview =
      Boolean(resolvedDeepLinkCode) || (!isRestoringSession && !isSignedIn);
    if (
      !shouldFetchPreview ||
      !check.isValid ||
      typeof roomApiService?.getInvitationPreview !== 'function'
    ) {
      setInvitePreview(null);
      return;
    }

    let active = true;
    setIsLoadingPreview(true);
    roomApiService
      .getInvitationPreview(targetCode)
      .then((preview) => {
        if (active) {
          setInvitePreview(preview);
        }
      })
      .catch(() => {
        if (active) {
          setInvitePreview(null);
        }
      })
      .finally(() => {
        if (active) {
          setIsLoadingPreview(false);
        }
      });

    return () => {
      active = false;
    };
  }, [code, isRestoringSession, isSignedIn, resolvedDeepLinkCode]);

  const handleOpenSignInFromInvite = async (targetScreen: 'Login' | 'Register') => {
    const normalized = normalizeInviteCode(code);
    if (normalized) {
      await setPendingInviteCode(normalized);
    }
    navigation.navigate(targetScreen);
  };

  const handleOpenNativeAppFromWeb = async () => {
    const normalized = normalizeInviteCode(code);
    const appUrl = normalized
      ? `findmycrew://join/${normalized}`
      : 'findmycrew://join';
    try {
      await Linking.openURL(appUrl);
    } catch {
      showToast(
        'Open FindMyCrew App',
        'If FindMyCrew is not installed yet, download the Android APK below.',
        'info'
      );
    }
  };

  const handleDownloadAndroidFromInvite = async () => {
    if (isOpeningFallbackDownload) return;
    setIsOpeningFallbackDownload(true);
    try {
      const result = await triggerAndroidApkDownload();
      if (!result.started) {
        showToast(
          'Android Download Unavailable',
          result.reason || 'Verified Android APK is not hosted yet.',
          'info'
        );
      }
    } finally {
      setIsOpeningFallbackDownload(false);
    }
  };

  const handleCreate = async () => {
    const res = validateRoomName(roomName);
    if (!res.isValid) {
      setNameError(res.error);
      return;
    }
    setNameError(undefined);
    setCreateError(undefined);
    try {
      const iconOpt = ROOM_ICON_OPTIONS.find((o) => o.id === selectedIcon);
      const room = await createRoom({
        name: roomName,
        description,
        iconName: selectedIcon,
        accentColor: iconOpt?.defaultColor ?? theme.colors.crewPalette[0],
        requireApproval,
      });
      setCreatedRoom(room);
      showToast(
        'Room Created',
        `Invite code ${room.inviteCode} is ready to share.`,
        'success'
      );
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Unable to Create Room');
      const message =
        err instanceof Error ? err.message : 'Unable to create room.';
      setCreateError(message);
      showToast(title, message, 'error');
    }
  };

  const handleJoin = async () => {
    const res = validateInviteCode(code);
    if (!res.isValid) {
      setJoinError(res.error);
      return;
    }
    setJoinError(undefined);
    setPendingApprovalRoom(null);
    try {
      const details = await joinRoomWithOutcome(code);
      if (details.membershipOutcome === 'PENDING_APPROVAL') {
        setPendingApprovalRoom(details.room);
        showToast(
          'Request Sent',
          `Waiting for host approval to join "${details.room.name}".`,
          'info'
        );
        return;
      }
      showToast('Joined Room', `Welcome to "${details.room.name}"!`, 'success');
      navigation.replace('RoomDetails', { roomId: details.room.id });
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Unable to Join Room');
      const message =
        err instanceof Error ? err.message : 'Unable to join room.';
      setJoinError(message);
      showToast(title, message, 'error');
    }
  };

  const handleJoinFromQr = async (rawPayload: string, extractedCode: string) => {
    const cleanCode = normalizeInviteCode(
      extractedCode || extractInviteCodeFromQrPayload(rawPayload)
    );
    setCode(cleanCode);
    setJoinError(undefined);
    setPendingApprovalRoom(null);

    try {
      const details = await joinRoomWithOutcome(cleanCode);
      setQrScannerVisible(false);
      if (details.membershipOutcome === 'PENDING_APPROVAL') {
        setPendingApprovalRoom(details.room);
        showToast(
          'Request Sent',
          `Waiting for host approval to join "${details.room.name}".`,
          'info'
        );
        return;
      }
      showToast('Joined Room via QR', `Welcome to "${details.room.name}"!`, 'success');
      navigation.replace('MainTabs', {
        screen: 'MapTab',
        params: { roomId: details.room.id },
      });
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Unable to Join Room');
      const message =
        err instanceof Error ? err.message : 'Unable to join room from QR code.';
      setJoinError(message);
      showToast(title, message, 'error');
      throw err;
    }
  };

  return (
    <ScreenContainer scrollable contentContainerStyle={styles.scrollContent}>
      <View>
        {/* Contextual Header */}
        <View style={styles.topBar}>
          <IconButton
            icon="arrow-back"
            onPress={() => navigation.goBack()}
            accessibilityLabel="Back to rooms"
            size={40}
          />
          <Text style={styles.headerTitle}>Create or join room</Text>
        </View>

        {/* Segmented Control Switch */}
        <View style={styles.segmentedTrack} accessibilityRole="tablist">
          <TouchableOpacity
            onPress={() => setActiveTab('create')}
            style={[
              styles.segmentedBtn,
              activeTab === 'create' && styles.segmentedBtnActive,
            ]}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'create' }}
            testID="tab-create-room"
          >
            <Text
              style={[
                styles.segmentedLabel,
                activeTab === 'create' && styles.segmentedLabelActive,
              ]}
            >
              Create room
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setActiveTab('join')}
            style={[
              styles.segmentedBtn,
              activeTab === 'join' && styles.segmentedBtnActive,
            ]}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'join' }}
            testID="tab-join-room"
          >
            <Text
              style={[
                styles.segmentedLabel,
                activeTab === 'join' && styles.segmentedLabelActive,
              ]}
            >
              Join with code
            </Text>
          </TouchableOpacity>
        </View>

        {activeTab === 'create' ? (
          createdRoom ? (
            <View style={styles.createdWrap}>
              <View style={styles.createdBanner}>
                <Ionicons
                  name="checkmark-circle"
                  size={22}
                  color={theme.colors.accentPrimary}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.createdTitle}>{createdRoom.name}</Text>
                  <Text style={styles.createdSub}>
                    {createdRoom.requireApproval
                      ? 'Host approval required for new members'
                      : 'Private room active · Invite code ready'}
                  </Text>
                </View>
              </View>

              <View style={styles.inviteSection}>
                <Text style={styles.sectionLabel}>Invitation code</Text>
                <View style={styles.inviteBox}>
                  <Text style={styles.inviteCodeText}>
                    {createdRoom.inviteCode}
                  </Text>
                  <View style={styles.inviteActions}>
                    <TouchableOpacity
                      onPress={() => copyInviteCode(createdRoom.inviteCode)}
                      style={styles.copyChip}
                    >
                      <Ionicons
                        name="copy-outline"
                        size={14}
                        color={theme.colors.textPrimary}
                      />
                      <Text style={styles.copyChipText}>Copy</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() =>
                        shareRoomInvite(createdRoom.name, createdRoom.inviteCode)
                      }
                      style={styles.shareChip}
                    >
                      <Ionicons
                        name="share-outline"
                        size={14}
                        color={theme.colors.onPrimary}
                      />
                      <Text style={styles.shareChipText}>Share</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>

              <PrimaryButton
                title="Open room"
                onPress={() =>
                  navigation.replace('RoomDetails', { roomId: createdRoom.id })
                }
                testID="open-created-room-btn"
              />

              <InviteQrCodeCard
                roomName={createdRoom.name}
                inviteCode={createdRoom.inviteCode}
                qrPayload={`findmycrew://join/${createdRoom.inviteCode}`}
                size={156}
                compact
                showHeaderMeta={false}
                onCopyQrLink={() =>
                  copyInviteCode(
                    `findmycrew://join/${createdRoom.inviteCode}`,
                    'QR invite link'
                  )
                }
              />
            </View>
          ) : (
            <View style={styles.panelBody}>
              {createError ? (
                <MockBanner
                  title="Unable to Create Room"
                  tone="warning"
                  message={createError}
                  style={styles.banner}
                />
              ) : null}

              <AppTextInput
                label="Room name"
                placeholder="e.g., Tahoe Weekend Crew"
                value={roomName}
                onChangeText={(t) => {
                  setRoomName(t);
                  if (nameError) setNameError(undefined);
                }}
                error={nameError}
              />

              <AppTextInput
                label="Description (optional)"
                placeholder="Weekend trip, run club, or commute crew"
                value={description}
                onChangeText={setDescription}
              />

              <View style={styles.privacySection}>
                <Text style={styles.sectionLabel}>Room privacy</Text>
                <View style={styles.radioCard}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setRequireApproval(false)}
                    style={styles.radioRow}
                    testID="privacy-invite-only"
                  >
                    <View style={styles.radioCircle}>
                      {!requireApproval ? (
                        <View style={styles.radioInnerDot} />
                      ) : null}
                    </View>
                    <View style={styles.radioTextCol}>
                      <Text style={styles.radioTitle}>
                        Private (Invite code only)
                      </Text>
                      <Text style={styles.radioDesc}>
                        Anyone with the code can join immediately.
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <View style={styles.divider} />

                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setRequireApproval(true)}
                    style={styles.radioRow}
                    testID="privacy-host-approval"
                  >
                    <View style={styles.radioCircle}>
                      {requireApproval ? (
                        <View style={styles.radioInnerDot} />
                      ) : null}
                    </View>
                    <View style={styles.radioTextCol}>
                      <Text style={styles.radioTitle}>
                        Host approval required
                      </Text>
                      <Text style={styles.radioDesc}>
                        You approve each friend before they see locations.
                      </Text>
                    </View>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.iconStripSection}>
                <Text style={styles.sectionLabel}>Room icon</Text>
                <View style={styles.iconChipsRow}>
                  {ROOM_ICON_OPTIONS.slice(0, 6).map((opt) => {
                    const selected = selectedIcon === opt.id;
                    const handleJoinFromQr = async (rawPayload: string, extractedCode: string) => {
    const cleanCode = normalizeInviteCode(
      extractedCode || extractInviteCodeFromQrPayload(rawPayload)
    );
    setCode(cleanCode);
    setJoinError(undefined);
    setPendingApprovalRoom(null);

    try {
      const details = await joinRoomWithOutcome(cleanCode);
      setQrScannerVisible(false);
      if (details.membershipOutcome === 'PENDING_APPROVAL') {
        setPendingApprovalRoom(details.room);
        showToast(
          'Request Sent',
          `Waiting for host approval to join "${details.room.name}".`,
          'info'
        );
        return;
      }
      showToast('Joined Room via QR', `Welcome to "${details.room.name}"!`, 'success');
      navigation.replace('MainTabs', {
        screen: 'MapTab',
        params: { roomId: details.room.id },
      });
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Unable to Join Room');
      const message =
        err instanceof Error ? err.message : 'Unable to join room from QR code.';
      setJoinError(message);
      showToast(title, message, 'error');
      throw err;
    }
  };

  return (
                      <TouchableOpacity
                        key={opt.id}
                        onPress={() => setSelectedIcon(opt.id)}
                        style={[
                          styles.iconChip,
                          selected && styles.iconChipSelected,
                        ]}
                        accessibilityLabel={opt.label}
                      >
                        <Ionicons
                          name={opt.id}
                          size={18}
                          color={
                            selected
                              ? theme.colors.onPrimary
                              : theme.colors.textPrimary
                          }
                        />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <PrimaryButton
                title="Create room & share invite"
                loading={isBusy}
                onPress={handleCreate}
                testID="create-room-submit-btn"
              />
            </View>
          )
        ) : (
          <View style={styles.panelBody}>
            {isLoadingPreview ? (
              <View style={styles.pendingCard} testID="invite-preview-loading">
                <ActivityIndicator size="small" color={theme.colors.accentPrimary} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.pendingTitle}>Checking invitation...</Text>
                  <Text style={styles.pendingBody}>
                    Verifying invitation code details with FindMyCrew.
                  </Text>
                </View>
              </View>
            ) : invitePreview ? (
              invitePreview.valid ? (
                <View style={styles.createdBanner} testID="invite-preview-card">
                  <Ionicons
                    name={invitePreview.roomIconName || 'compass'}
                    size={22}
                    color={theme.colors.accentPrimary}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.createdTitle}>
                      {invitePreview.roomName || 'Private Crew Room'}
                    </Text>
                    <Text style={styles.createdSub}>
                      {`${invitePreview.memberCount} member${invitePreview.memberCount === 1 ? '' : 's'} · ${
                        invitePreview.requireApproval
                          ? 'Host approval required'
                          : 'Instant join'
                      }`}
                    </Text>
                  </View>
                </View>
              ) : (
                <MockBanner
                  title={`Invitation ${invitePreview.status}`}
                  tone="warning"
                  message={invitePreview.message}
                  style={styles.banner}
                />
              )
            ) : null}

            {pendingApprovalRoom ? (
              <View style={styles.pendingCard} testID="join-pending-banner">
                <Ionicons
                  name="time-outline"
                  size={22}
                  color={theme.colors.accentOrange}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.pendingTitle}>
                    Waiting for host approval
                  </Text>
                  <Text style={styles.pendingBody}>
                    Your request to join "{pendingApprovalRoom.name}" was sent to
                    the room host. You'll be notified once approved.
                  </Text>
                </View>
              </View>
            ) : null}

            <AppTextInput
              label="Enter invitation code"
              placeholder="ABCD-1234"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={9}
              value={code}
              onChangeText={(text) => {
                setCode(normalizeInviteCode(text));
                if (joinError) setJoinError(undefined);
              }}
              error={joinError}
              helperText="Ask your room host for their 6-to-8 character crew code."
              style={styles.codeInputText}
            />

            {!isRestoringSession && !isSignedIn && Boolean(resolvedDeepLinkCode) ? (
              <>
                <PrimaryButton
                  title="Sign in to join room"
                  loading={isBusy}
                  onPress={() => {
                    void handleOpenSignInFromInvite('Login');
                  }}
                  testID="invite-signin-to-join-btn"
                />
                <SecondaryButton
                  title="Create account & join"
                  variant="outline"
                  onPress={() => {
                    void handleOpenSignInFromInvite('Register');
                  }}
                  testID="invite-register-to-join-btn"
                />
                {Platform.OS === 'web' ? (
                  <>
                    <SecondaryButton
                      title="Open in FindMyCrew App"
                      icon="open-outline"
                      variant="outline"
                      onPress={() => {
                        void handleOpenNativeAppFromWeb();
                      }}
                      testID="invite-open-app-btn"
                    />
                    <SecondaryButton
                      title="Download Android App"
                      icon="logo-android"
                      variant="outline"
                      loading={isOpeningFallbackDownload}
                      onPress={() => {
                        void handleDownloadAndroidFromInvite();
                      }}
                      testID="invite-download-apk-btn"
                    />
                  </>
                ) : null}
              </>
            ) : (
              <>
                <PrimaryButton
                  title="Join crew room"
                  loading={isBusy}
                  onPress={handleJoin}
                  testID="join-room-submit-btn"
                />

                <SecondaryButton
                  title="Join Using QR Code"
                  icon="qr-code-outline"
                  variant="outline"
                  disabled={isBusy}
                  onPress={() => {
                    setJoinError(undefined);
                    setQrScannerVisible(true);
                  }}
                  testID="join-room-scan-qr-btn"
                />
              </>
            )}
          </View>
        )}
      </View>

      <QrScannerModal
        visible={qrScannerVisible}
        isBusy={isBusy}
        onClose={() => setQrScannerVisible(false)}
        onScannedCode={handleJoinFromQr}
      />
    </ScreenContainer>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    scrollContent: {
      flexGrow: 1,
      paddingTop: spacing.xs,
      paddingBottom: spacing.xl,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
      paddingBottom: spacing.lg,
    },
    headerTitle: {
      ...theme.typography.h2,
    },
    segmentedTrack: {
      flexDirection: 'row',
      padding: 4,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundElevated,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      marginBottom: spacing.lg,
    },
    segmentedBtn: {
      flex: 1,
      paddingVertical: spacing.sm + 2,
      borderRadius: radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    segmentedBtnActive: {
      backgroundColor: theme.colors.backgroundCard,
    },
    segmentedLabel: {
      ...theme.typography.labelLg,
      color: theme.colors.textSecondary,
    },
    segmentedLabelActive: {
      color: theme.colors.accentPrimary,
    },
    panelBody: {
      gap: spacing.gutterMd,
    },
    banner: {
      marginBottom: spacing.xs,
    },
    sectionLabel: {
      ...theme.typography.labelMd,
      color: theme.colors.textSecondary,
      marginBottom: spacing.xs + 2,
    },
    privacySection: {
      marginBottom: spacing.xs,
    },
    radioCard: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    radioRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.gutterMd + 2,
    },
    radioCircle: {
      width: 20,
      height: 20,
      borderRadius: radius.full,
      borderWidth: 2,
      borderColor: theme.colors.accentPrimary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioInnerDot: {
      width: 10,
      height: 10,
      borderRadius: radius.full,
      backgroundColor: theme.colors.accentPrimary,
    },
    radioTextCol: {
      flex: 1,
      gap: 2,
    },
    radioTitle: {
      ...theme.typography.h3,
    },
    radioDesc: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
    },
    divider: {
      height: 1,
      backgroundColor: theme.colors.divider,
    },
    iconStripSection: {
      marginBottom: spacing.sm,
    },
    iconChipsRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      flexWrap: 'wrap',
    },
    iconChip: {
      width: 42,
      height: 42,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconChipSelected: {
      backgroundColor: theme.colors.accentPrimary,
      borderColor: theme.colors.accentPrimary,
    },
    createdWrap: {
      gap: spacing.lg,
    },
    createdBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
      padding: spacing.md,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundElevated,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    createdTitle: {
      ...theme.typography.h3,
    },
    createdSub: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
    },
    inviteSection: {
      paddingTop: spacing.sm,
      borderTopWidth: 1,
      borderColor: theme.colors.divider,
    },
    inviteBox: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.gutterMd,
      borderRadius: radius.md,
      backgroundColor: theme.colors.secondarySurface,
    },
    inviteCodeText: {
      ...theme.typography.mono,
      color: theme.colors.onSecondary,
      fontSize: 16,
    },
    inviteActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    copyChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.xs + 2,
      borderRadius: radius.xs,
      backgroundColor: theme.colors.backgroundCard,
    },
    copyChipText: {
      ...theme.typography.overline,
      color: theme.colors.textPrimary,
    },
    shareChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.xs + 2,
      borderRadius: radius.xs,
      backgroundColor: theme.colors.accentPrimary,
    },
    shareChipText: {
      ...theme.typography.overline,
      color: theme.colors.onPrimary,
    },
    codeInputText: {
      fontVariant: ['tabular-nums'],
      letterSpacing: 1,
    },
    pendingCard: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.gutterMd,
      padding: spacing.md,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundElevated,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    pendingTitle: {
      ...theme.typography.h3,
    },
    pendingBody: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
      marginTop: 2,
    },
  });
