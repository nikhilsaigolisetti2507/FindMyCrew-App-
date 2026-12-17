import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import QRCode from 'qrcode';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { SecondaryButton } from '../buttons/SecondaryButton';

interface InviteQrCodeCardProps {
  roomName: string;
  inviteCode: string;
  qrPayload?: string;
  size?: number;
  subtitle?: string;
  onCopyCode?: () => void;
  onCopyQrLink?: () => void;
  onShare?: () => void;
  compact?: boolean;
  showHeaderMeta?: boolean;
}

export function buildInviteQrMatrix(payload: string): {
  size: number;
  modules: boolean[][];
} {
  const qr = QRCode.create(payload || 'findmycrew://join', {
    errorCorrectionLevel: 'M',
  });
  const count = qr.modules.size;
  const rows: boolean[][] = [];
  for (let r = 0; r < count; r += 1) {
    const row: boolean[] = [];
    for (let c = 0; c < count; c += 1) {
      row.push(Boolean(qr.modules.get(r, c)));
    }
    rows.push(row);
  }
  return { size: count, modules: rows };
}

export const InviteQrCodeCard: React.FC<InviteQrCodeCardProps> = ({
  roomName,
  inviteCode,
  qrPayload,
  size = 168,
  subtitle,
  onCopyCode,
  onCopyQrLink,
  onShare,
  compact = false,
  showHeaderMeta = true,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const resolvedPayload = useMemo(
    () => (qrPayload?.trim() ? qrPayload.trim() : `findmycrew://join/${inviteCode}`),
    [inviteCode, qrPayload]
  );

  const matrix = useMemo(
    () => buildInviteQrMatrix(resolvedPayload),
    [resolvedPayload]
  );

  const quietZone = 10;
  const innerSize = Math.max(96, size - quietZone * 2);
  const cellSize = innerSize / Math.max(1, matrix.size);
  const renderedSize = matrix.size * cellSize + quietZone * 2;

  return (
    <View
      style={[styles.card, compact && styles.cardCompact]}
      testID={`invite-qr-card-${inviteCode}`}
    >
      <View
        style={[
          styles.qrFrame,
          { width: renderedSize, height: renderedSize, padding: quietZone },
        ]}
        accessibilityLabel={`QR code for invitation ${inviteCode}`}
        testID={`invite-qr-matrix-${inviteCode}`}
      >
        <View style={{ width: matrix.size * cellSize, height: matrix.size * cellSize }}>
          {matrix.modules.map((row, rowIdx) => (
            <View key={`r-${rowIdx}`} style={styles.qrRow}>
              {row.map((dark, colIdx) => (
                <View
                  key={`c-${colIdx}`}
                  style={{
                    width: cellSize,
                    height: cellSize,
                    backgroundColor: dark ? '#18211B' : '#FFFFFF',
                  }}
                />
              ))}
            </View>
          ))}
        </View>
      </View>

      <View style={styles.metaCol}>
        <Text style={styles.overline}>SCAN QR TO JOIN</Text>
        {showHeaderMeta ? (
          <>
            <Text style={styles.roomName} numberOfLines={1}>
              {roomName}
            </Text>
            <View style={styles.codePill}>
              <Ionicons name="qr-code-outline" size={14} color={theme.colors.accentPrimary} />
              <Text style={styles.codeValue}>{inviteCode}</Text>
            </View>
            <Text style={styles.payloadText} numberOfLines={1}>
              {subtitle ?? resolvedPayload}
            </Text>
          </>
        ) : (
          <Text style={styles.payloadText} numberOfLines={1}>
            {subtitle ?? resolvedPayload}
          </Text>
        )}

        <View style={styles.actionRow}>
          {onCopyCode ? (
            <TouchableOpacity
              onPress={onCopyCode}
              style={styles.pillBtn}
              testID={`qr-copy-code-${inviteCode}`}
            >
              <Ionicons name="copy-outline" size={14} color={theme.colors.textPrimary} />
              <Text style={styles.pillBtnText}>Copy Code</Text>
            </TouchableOpacity>
          ) : null}
          {onCopyQrLink ? (
            <TouchableOpacity
              onPress={onCopyQrLink}
              style={styles.pillBtn}
              testID={`qr-copy-link-${inviteCode}`}
            >
              <Ionicons name="link-outline" size={14} color={theme.colors.textPrimary} />
              <Text style={styles.pillBtnText}>Copy QR Link</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {onShare ? (
          <SecondaryButton
            title="Share QR & Invite"
            icon="share-social-outline"
            variant="outline"
            onPress={onShare}
            style={styles.shareBtn}
          />
        ) : null}
      </View>
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    card: {
      backgroundColor: theme.colors.backgroundElevated,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.md,
      alignItems: 'center',
      gap: spacing.md,
    },
    cardCompact: {
      padding: spacing.sm + 4,
      gap: spacing.sm + 2,
    },
    qrFrame: {
      backgroundColor: '#FFFFFF',
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    qrRow: {
      flexDirection: 'row',
    },
    metaCol: {
      width: '100%',
      alignItems: 'center',
      gap: spacing.xs,
    },
    overline: {
      ...theme.typography.overline,
      color: theme.colors.accentPrimary,
    },
    roomName: {
      ...theme.typography.labelLg,
      textAlign: 'center',
    },
    codePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: theme.colors.accentSoft,
      paddingHorizontal: spacing.md,
      paddingVertical: 4,
      borderRadius: radius.full,
    },
    codeValue: {
      ...theme.typography.monoMd,
      color: theme.colors.accentPrimary,
      fontWeight: '700',
      letterSpacing: 1.2,
    },
    payloadText: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontSize: 11,
    },
    actionRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: spacing.xs + 2,
      marginTop: 4,
    },
    pillBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      borderRadius: radius.full,
      paddingHorizontal: spacing.sm + 4,
      paddingVertical: 6,
    },
    pillBtnText: {
      ...theme.typography.caption,
      fontWeight: '700',
      color: theme.colors.textPrimary,
    },
    shareBtn: {
      width: '100%',
      marginTop: 4,
    },
  });
