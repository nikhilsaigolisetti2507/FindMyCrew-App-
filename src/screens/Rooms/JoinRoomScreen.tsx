import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  AppHeader,
  AppTextInput,
  MockBanner,
  PrimaryButton,
  ScreenContainer,
} from '../../components';
import { colors, radius, spacing, typography } from '../../theme';
import { RootStackParamList } from '../../types';
import { useCrew, useToast } from '../../hooks';
import { getApiErrorBannerTitle } from '../../services';
import { normalizeInviteCode, validateInviteCode } from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'JoinRoom'>;

export const JoinRoomScreen: React.FC<Props> = ({ navigation, route }) => {
  const { joinRoomByCode, isBusy } = useCrew();
  const { showToast } = useToast();

  const [code, setCode] = useState(
    route.params?.prefilledCode
      ? normalizeInviteCode(route.params.prefilledCode)
      : ''
  );
  const [error, setError] = useState<string | undefined>();
  const [submitError, setSubmitError] = useState<string | undefined>();
  const [submitErrorTitle, setSubmitErrorTitle] = useState<string>('Unable to Join Room');

  const handleJoin = async () => {
    const res = validateInviteCode(code);
    if (!res.isValid) {
      setError(res.error);
      return;
    }

    setError(undefined);
    setSubmitError(undefined);
    try {
      const room = await joinRoomByCode(code);
      showToast('Joined Room', `Welcome to "${room.name}"!`, 'success');
      navigation.replace('RoomDetails', { roomId: room.id });
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Unable to Join Room');
      const message =
        err instanceof Error ? err.message : 'Unable to join room.';
      setSubmitErrorTitle(title);
      setSubmitError(message);
      setError(message);
      showToast(title, message, 'error');
    }
  };

  return (
    <ScreenContainer scrollable>
      <AppHeader
        title="Join a Room"
        subtitle="Enter an invitation code from a friend"
      />

      <MockBanner
        title={submitError ? submitErrorTitle : 'Verified Room Access'}
        tone={submitError ? 'warning' : 'info'}
        message={
          submitError ??
          'Enter the 8-character invitation code shared by your room administrator to join.'
        }
        style={styles.banner}
      />

      <View style={styles.formCard}>
        <AppTextInput
          label="Invitation Code"
          placeholder="ABCD-1234"
          leftIcon="key-outline"
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={9}
          value={code}
          onChangeText={(text) => {
            setCode(normalizeInviteCode(text));
            if (error) setError(undefined);
            if (submitError) setSubmitError(undefined);
          }}
          error={error}
          helperText="Codes contain 8 alphanumeric characters (automatically hyphenated)."
        />

        <PrimaryButton
          title="Join Room"
          icon="enter-outline"
          loading={isBusy}
          onPress={handleJoin}
          testID="join-room-submit-btn"
        />
      </View>

      {/* Instructions Card */}
      <View style={styles.guideCard}>
        <View style={styles.guideHeader}>
          <Ionicons
            name="information-circle-outline"
            size={20}
            color={colors.accentSecondary}
          />
          <Text style={styles.guideTitle}>How to get an invitation code</Text>
        </View>

        <View style={styles.stepRow}>
          <View style={styles.stepBadge}>
            <Text style={styles.stepNum}>1</Text>
          </View>
          <Text style={styles.stepText}>
            Ask your room creator to open Room Details and tap &ldquo;Invite
            Friends&rdquo;.
          </Text>
        </View>

        <View style={styles.stepRow}>
          <View style={styles.stepBadge}>
            <Text style={styles.stepNum}>2</Text>
          </View>
          <Text style={styles.stepText}>
            Copy the 8-character code (for example, CAFE-9025) or tap the shared
            invitation link.
          </Text>
        </View>

        <View style={styles.stepRow}>
          <View style={styles.stepBadge}>
            <Text style={styles.stepNum}>3</Text>
          </View>
          <Text style={styles.stepText}>
            Only verified room members can view shared crew markers, and your own
            sharing stays OFF until you enable it.
          </Text>
        </View>
      </View>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  banner: {
    marginBottom: spacing.md,
  },
  formCard: {
    backgroundColor: colors.backgroundSecondary,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  sampleLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: spacing.sm,
  },
  demoChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  demoChip: {
    backgroundColor: colors.backgroundPrimary,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  demoChipCode: {
    color: colors.accentSecondary,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  demoChipName: {
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 1,
  },
  guideCard: {
    backgroundColor: colors.backgroundSecondary,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.lg,
    gap: spacing.md,
  },
  guideHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  guideTitle: {
    ...typography.h3,
    fontSize: 15,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm + 4,
  },
  stepBadge: {
    width: 24,
    height: 24,
    borderRadius: radius.full,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepNum: {
    color: colors.accentSecondary,
    fontSize: 12,
    fontWeight: '800',
  },
  stepText: {
    ...typography.caption,
    flex: 1,
    lineHeight: 19,
  },
});
