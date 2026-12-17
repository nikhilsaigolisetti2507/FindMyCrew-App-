import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Linking,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  BarcodeScanningResult,
  CameraView,
  useCameraPermissions,
} from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { extractInviteCodeFromQrPayload } from '../../utils';
import { AppTextInput } from '../inputs/AppTextInput';
import { PrimaryButton } from '../buttons/PrimaryButton';
import { SecondaryButton } from '../buttons/SecondaryButton';

interface QrScannerModalProps {
  visible: boolean;
  isBusy?: boolean;
  onClose: () => void;
  onScannedCode: (rawPayload: string, extractedCode: string) => Promise<void> | void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  visible,
  isBusy = false,
  onClose,
  onScannedCode,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [permission, requestPermission] = useCameraPermissions();
  const [torchOn, setTorchOn] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [scanError, setScanError] = useState<string | null>(null);
  const scanLockRef = useRef(false);

  useEffect(() => {
    if (!visible) {
      scanLockRef.current = false;
      setTorchOn(false);
      setManualInput('');
      setScanError(null);
      return;
    }
    if (permission && !permission.granted && permission.canAskAgain) {
      requestPermission().catch(() => undefined);
    }
  }, [permission, requestPermission, visible]);

  const handleBarcodeScanned = async (result: BarcodeScanningResult) => {
    if (scanLockRef.current || isBusy) return;
    const rawData = typeof result?.data === 'string' ? result.data.trim() : '';
    if (!rawData) return;

    const extracted = extractInviteCodeFromQrPayload(rawData);
    if (!extracted || extracted.replace(/[^A-Z0-9]/g, '').length < 6) {
      setScanError('Unrecognized QR code. Scan a FindMyCrew room invitation QR.');
      return;
    }

    scanLockRef.current = true;
    setScanError(null);
    try {
      await onScannedCode(rawData, extracted);
    } catch (err) {
      scanLockRef.current = false;
      setScanError(
        err instanceof Error
          ? err.message
          : 'Unable to process scanned room QR code.'
      );
    }
  };

  const handleManualSubmit = async () => {
    const trimmed = manualInput.trim();
    if (!trimmed) {
      setScanError('Paste a QR invite link like findmycrew://join/ABCD-1234.');
      return;
    }
    const extracted = extractInviteCodeFromQrPayload(trimmed);
    if (!extracted || extracted.replace(/[^A-Z0-9]/g, '').length < 6) {
      setScanError('Could not find a valid FindMyCrew invitation code in that QR payload.');
      return;
    }
    scanLockRef.current = true;
    setScanError(null);
    try {
      await onScannedCode(trimmed, extracted);
    } catch (err) {
      scanLockRef.current = false;
      setScanError(
        err instanceof Error ? err.message : 'Unable to join room from QR link.'
      );
    }
  };

  const cameraGranted = Boolean(permission?.granted);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!isBusy) onClose();
      }}
    >
      <View style={styles.backdrop}>
        <View style={[styles.card, theme.shadows.floating]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Scan Room QR Code</Text>
              <Text style={styles.subtitle}>
                Point your camera at a FindMyCrew invitation QR code to join directly.
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                if (!isBusy) onClose();
              }}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close QR scanner"
            >
              <Ionicons name="close" size={20} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {scanError ? (
            <View style={styles.errorBanner} testID="qr-scanner-error">
              <Ionicons name="alert-circle" size={16} color={theme.colors.danger} />
              <Text style={styles.errorText}>{scanError}</Text>
            </View>
          ) : null}

          {cameraGranted ? (
            <View style={styles.cameraContainer} testID="qr-camera-view">
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                enableTorch={torchOn}
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={handleBarcodeScanned}
              />
              <View pointerEvents="none" style={styles.reticleOverlay}>
                <View style={styles.reticleBox} />
                <Text style={styles.reticleText}>
                  Align QR code inside frame
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setTorchOn((v) => !v)}
                style={styles.torchBtn}
                accessibilityRole="button"
                accessibilityLabel={torchOn ? 'Turn flash off' : 'Turn flash on'}
              >
                <Ionicons
                  name={torchOn ? 'flash' : 'flash-outline'}
                  size={18}
                  color="#FFFFFF"
                />
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.permissionCard}>
              <Ionicons
                name="camera-outline"
                size={36}
                color={theme.colors.accentPrimary}
              />
              <Text style={styles.permTitle}>Camera Permission Required</Text>
              <Text style={styles.permDesc}>
                Allow camera access to scan a room invitation QR code, or paste the QR invite link below.
              </Text>
              <View style={styles.permActions}>
                <PrimaryButton
                  title="Allow Camera"
                  icon="camera-outline"
                  onPress={() => requestPermission()}
                  style={{ flex: 1 }}
                  testID="qr-allow-camera-btn"
                />
                {permission && !permission.canAskAgain ? (
                  <SecondaryButton
                    title="Settings"
                    icon="settings-outline"
                    variant="outline"
                    onPress={() => Linking.openSettings().catch(() => undefined)}
                    style={{ flex: 0.8 }}
                  />
                ) : null}
              </View>
            </View>
          )}

          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerLabel}>OR PASTE QR LINK</Text>
            <View style={styles.dividerLine} />
          </View>

          <AppTextInput
            label="QR Link or Payload"
            placeholder="findmycrew://join/ABCD-1234"
            autoCapitalize="none"
            autoCorrect={false}
            value={manualInput}
            onChangeText={(txt) => {
              setManualInput(txt);
              if (scanError) setScanError(null);
            }}
            testID="qr-manual-payload-input"
          />

          <View style={styles.footerBtns}>
            <SecondaryButton
              title="Cancel"
              variant="outline"
              disabled={isBusy}
              onPress={onClose}
              style={{ flex: 0.8 }}
            />
            <PrimaryButton
              title={isBusy ? 'Joining...' : 'Join from QR'}
              icon="qr-code-outline"
              loading={isBusy}
              onPress={handleManualSubmit}
              style={{ flex: 1.2 }}
              testID="qr-manual-submit-btn"
            />
          </View>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: theme.colors.backgroundOverlay,
      justifyContent: 'center',
      padding: spacing.lg,
    },
    card: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.lg,
      gap: spacing.md,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    title: {
      ...theme.typography.h3,
    },
    subtitle: {
      ...theme.typography.caption,
      marginTop: 2,
    },
    closeBtn: {
      width: 32,
      height: 32,
      borderRadius: radius.full,
      backgroundColor: theme.colors.backgroundElevated,
      alignItems: 'center',
      justifyContent: 'center',
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
      padding: spacing.sm + 2,
      borderRadius: radius.md,
      backgroundColor: theme.colors.dangerSoft,
      borderWidth: 1,
      borderColor: theme.colors.danger,
    },
    errorText: {
      ...theme.typography.caption,
      color: theme.colors.danger,
      fontWeight: '600',
      flex: 1,
    },
    cameraContainer: {
      height: 240,
      borderRadius: radius.lg,
      overflow: 'hidden',
      backgroundColor: '#101512',
      position: 'relative',
      justifyContent: 'center',
      alignItems: 'center',
    },
    reticleOverlay: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    reticleBox: {
      width: 164,
      height: 164,
      borderRadius: radius.lg,
      borderWidth: 2.5,
      borderColor: theme.colors.accentSecondary,
      backgroundColor: 'rgba(255,255,255,0.06)',
    },
    reticleText: {
      ...theme.typography.caption,
      color: '#FFFFFF',
      fontWeight: '700',
      backgroundColor: 'rgba(0,0,0,0.48)',
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
      borderRadius: radius.full,
    },
    torchBtn: {
      position: 'absolute',
      top: spacing.sm,
      right: spacing.sm,
      width: 36,
      height: 36,
      borderRadius: radius.full,
      backgroundColor: 'rgba(0,0,0,0.52)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    permissionCard: {
      alignItems: 'center',
      padding: spacing.lg,
      borderRadius: radius.lg,
      backgroundColor: theme.colors.backgroundElevated,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      gap: spacing.sm,
    },
    permTitle: {
      ...theme.typography.labelLg,
    },
    permDesc: {
      ...theme.typography.caption,
      textAlign: 'center',
    },
    permActions: {
      flexDirection: 'row',
      gap: spacing.sm,
      width: '100%',
      marginTop: spacing.xs,
    },
    dividerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    dividerLine: {
      flex: 1,
      height: 1,
      backgroundColor: theme.colors.borderSubtle,
    },
    dividerLabel: {
      ...theme.typography.overline,
      color: theme.colors.textMuted,
    },
    footerBtns: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
  });
