import { useCallback } from 'react';
import { Platform, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useToast } from '../context';
import { APP_INFO } from '../constants';

export function useInviteActions() {
  const { showToast } = useToast();

  const copyInviteCode = useCallback(
    async (code: string, label = 'Invitation code') => {
      try {
        await Clipboard.setStringAsync(code);
        showToast(`${label} copied`, code, 'success');
      } catch {
        showToast('Copy unavailable', code, 'info');
      }
    },
    [showToast]
  );

  const shareRoomInvite = useCallback(
    async (roomName: string, inviteCode: string) => {
      const inviteLink = `${APP_INFO.inviteBaseUrl}/${inviteCode}`;
      const message = `Join my "${roomName}" room on FindMyCrew!\nInvitation Code: ${inviteCode}\nLink: ${inviteLink}`;

      try {
        if (Platform.OS === 'web') {
          await Clipboard.setStringAsync(message);
          showToast(
            'Invite link copied to clipboard',
            `Share "${inviteCode}" with your crew`,
            'success'
          );
          return;
        }
        await Share.share({
          title: `Join ${roomName} on FindMyCrew`,
          message,
        });
      } catch {
        await Clipboard.setStringAsync(inviteLink);
        showToast('Invite link copied', inviteLink, 'info');
      }
    },
    [showToast]
  );

  return { copyInviteCode, shareRoomInvite };
}
