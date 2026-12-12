import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  AppHeader,
  AppTextInput,
  MockBanner,
  PrimaryButton,
  ScreenContainer,
  SecondaryButton,
  StatusBadge,
} from '../../components';
import { ROOM_ICON_OPTIONS } from '../../constants';
import { colors, radius, shadows, spacing, typography } from '../../theme';
import { Room, RoomIconName, RootStackParamList } from '../../types';
import { useCrew, useInviteActions, useToast } from '../../hooks';
import { getApiErrorBannerTitle } from '../../services';
import { validateRoomName } from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'CreateRoom'>;

export const CreateRoomScreen: React.FC<Props> = ({ navigation }) => {
  const { createRoom, isBusy } = useCrew();
  const { copyInviteCode, shareRoomInvite } = useInviteActions();
  const { showToast } = useToast();

  const [roomName, setRoomName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedIcon, setSelectedIcon] = useState<RoomIconName>('compass');
  const [selectedColor, setSelectedColor] = useState<string>(
    ROOM_ICON_OPTIONS[0].defaultColor
  );
  const [nameError, setNameError] = useState<string | undefined>();
  const [submitError, setSubmitError] = useState<string | undefined>();
  const [submitErrorTitle, setSubmitErrorTitle] = useState<string>('Unable to Create Room');
  const [createdRoom, setCreatedRoom] = useState<Room | null>(null);

  const handleCreate = async () => {
    const res = validateRoomName(roomName);
    if (!res.isValid) {
      setNameError(res.error);
      return;
    }

    setNameError(undefined);
    setSubmitError(undefined);
    try {
      const room = await createRoom({
        name: roomName,
        description,
        iconName: selectedIcon,
        accentColor: selectedColor,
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
      setSubmitErrorTitle(title);
      setSubmitError(message);
      showToast(title, message, 'error');
    }
  };

  if (createdRoom) {
    return (
      <ScreenContainer scrollable>
        <AppHeader
          title="Room Ready"
          subtitle="Private crew room created"
        />

        <MockBanner
          title="Private Room Active"
          message="Your room is saved and you are assigned as Room Admin. Share the invitation code with friends to join."
          style={styles.banner}
        />

        <View style={[styles.successCard, shadows.floating]}>
          <View
            style={[
              styles.successIconWrap,
              {
                backgroundColor: `${createdRoom.accentColor}24`,
                borderColor: `${createdRoom.accentColor}55`,
              },
            ]}
          >
            <Ionicons
              name={createdRoom.iconName}
              size={36}
              color={createdRoom.accentColor}
            />
          </View>

          <StatusBadge label="Invitation Code Generated" tone="success" />
          <Text style={styles.createdName}>{createdRoom.name}</Text>
          <Text style={styles.createdDesc}>{createdRoom.description}</Text>

          <View style={styles.codeBox}>
            <Text style={styles.codeLabel}>INVITATION CODE</Text>
            <Text style={styles.codeValue}>{createdRoom.inviteCode}</Text>
            <Text style={[styles.iconOptionLabel, { marginTop: 8 }]}>
              Room ID: {createdRoom.id}
            </Text>
          </View>

          <View style={styles.successBtnsRow}>
            <SecondaryButton
              title="Copy Code"
              icon="copy-outline"
              onPress={() =>
                copyInviteCode(createdRoom.inviteCode, 'Invitation code')
              }
              style={{ flex: 1 }}
            />
            <SecondaryButton
              title="Share Invite"
              icon="share-social-outline"
              variant="outline"
              onPress={() =>
                shareRoomInvite(createdRoom.name, createdRoom.inviteCode)
              }
              style={{ flex: 1 }}
            />
          </View>

          <PrimaryButton
            title="Go to Room"
            icon="arrow-forward"
            onPress={() =>
              navigation.replace('RoomDetails', { roomId: createdRoom.id })
            }
            style={styles.goRoomBtn}
          />
        </View>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer scrollable>
      <AppHeader
        title="Create a Room"
        subtitle="Set up a private space for your crew"
      />

      <MockBanner
        title={submitError ? submitErrorTitle : 'Private Crew Room'}
        tone={submitError ? 'warning' : 'info'}
        message={
          submitError ??
          'Creating a room generates a secure invitation code and assigns you as Room Admin.'
        }
        style={styles.banner}
      />

      <View style={styles.formCard}>
        <AppTextInput
          label="Room Name"
          placeholder="e.g., Yosemite Weekend Squad"
          leftIcon="people-outline"
          value={roomName}
          onChangeText={(t) => {
            setRoomName(t);
            if (nameError) setNameError(undefined);
          }}
          error={nameError}
          maxLength={40}
        />

        <AppTextInput
          label="Room Description"
          placeholder="Add meetup details, destination, or notes for friends..."
          leftIcon="document-text-outline"
          multiline
          value={description}
          onChangeText={setDescription}
          maxLength={140}
        />

        <Text style={styles.iconLabel}>Select Room Icon</Text>
        <View style={styles.iconGrid}>
          {ROOM_ICON_OPTIONS.map((opt) => {
            const active = selectedIcon === opt.id;
            return (
              <TouchableOpacity
                key={opt.id}
                onPress={() => {
                  setSelectedIcon(opt.id);
                  setSelectedColor(opt.defaultColor);
                }}
                style={[
                  styles.iconOption,
                  active && {
                    borderColor: opt.defaultColor,
                    backgroundColor: `${opt.defaultColor}22`,
                  },
                ]}
              >
                <Ionicons
                  name={opt.id}
                  size={22}
                  color={active ? opt.defaultColor : colors.textSecondary}
                />
                <Text
                  style={[
                    styles.iconOptionLabel,
                    active && { color: colors.textPrimary },
                  ]}
                  numberOfLines={1}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <PrimaryButton
          title="Create Room"
          icon="add-circle-outline"
          loading={isBusy}
          onPress={handleCreate}
          testID="create-room-submit-btn"
        />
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
  },
  iconLabel: {
    ...typography.caption,
    fontWeight: '600',
    marginBottom: spacing.sm + 2,
  },
  iconGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  iconOption: {
    width: '23%',
    minWidth: 70,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: radius.md,
    backgroundColor: colors.backgroundPrimary,
    borderWidth: 1.5,
    borderColor: colors.borderSubtle,
    gap: 5,
  },
  iconOptionLabel: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  successCard: {
    backgroundColor: colors.backgroundSecondary,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.lg,
    alignItems: 'center',
  },
  successIconWrap: {
    width: 76,
    height: 76,
    borderRadius: radius.xl,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  createdName: {
    ...typography.h1,
    textAlign: 'center',
    marginTop: spacing.md,
  },
  createdDesc: {
    ...typography.body,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 6,
  },
  codeBox: {
    width: '100%',
    backgroundColor: colors.backgroundPrimary,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingVertical: spacing.md,
    alignItems: 'center',
    marginVertical: spacing.lg,
  },
  codeLabel: {
    ...typography.overline,
    marginBottom: 4,
  },
  codeValue: {
    color: colors.textPrimary,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 2.5,
  },
  successBtnsRow: {
    flexDirection: 'row',
    gap: spacing.sm + 2,
    width: '100%',
    marginBottom: spacing.md,
  },
  goRoomBtn: {
    width: '100%',
  },
});
