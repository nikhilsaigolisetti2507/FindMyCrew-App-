import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { DEFAULT_MAP_CENTER } from '../../constants';
import { LatLngPoint, RoomMember } from '../../types';
import {
  PlaceSearchSuggestion,
  ResolvedDestinationPlace,
  resolvePlaceSelection,
  searchDestinationPlaces,
} from '../../services';
import { AppTextInput } from '../inputs/AppTextInput';
import { PrimaryButton } from '../buttons/PrimaryButton';
import { SecondaryButton } from '../buttons/SecondaryButton';
import { MemberRowsSkeleton } from '../common/Skeleton';
import { InteractiveMap, MapMarkerItem } from '../map';

interface DestinationPickerModalProps {
  visible: boolean;
  roomId: string;
  currentUserMember: RoomMember | null;
  currentCoordinates?: LatLngPoint | null;
  currentAccuracyMeters?: number | null;
  onClose: () => void;
  onConfirmDestination: (place: ResolvedDestinationPlace) => Promise<void>;
  onConfirmCurrentGpsPin: (label: string, note: string) => Promise<void> | void;
}

export const DestinationPickerModal: React.FC<DestinationPickerModalProps> = ({
  visible,
  roomId,
  currentUserMember,
  currentCoordinates,
  currentAccuracyMeters,
  onClose,
  onConfirmDestination,
  onConfirmCurrentGpsPin,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [mode, setMode] = useState<'destination' | 'gps_pin'>('destination');
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSearchSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isResolvingPlace, setIsResolvingPlace] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selectedPlace, setSelectedPlace] =
    useState<ResolvedDestinationPlace | null>(null);

  const [pinLabel, setPinLabel] = useState('');
  const [pinNote, setPinNote] = useState('');
  const [searchRetryNonce, setSearchRetryNonce] = useState(0);

  const searchRequestSeqRef = useRef(0);

  useEffect(() => {
    if (!visible) {
      setMode('destination');
      setSearchQuery('');
      setSuggestions([]);
      setSelectedPlace(null);
      setSearchError(null);
      setIsSearching(false);
      setIsResolvingPlace(false);
      setIsSending(false);
      setPinLabel('');
      setPinNote('');
    }
  }, [visible]);

  useEffect(() => {
    if (!visible || mode !== 'destination' || selectedPlace) {
      return;
    }
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setSearchError(null);
      setIsSearching(false);
      return;
    }

    const reqId = ++searchRequestSeqRef.current;
    setIsSearching(true);
    setSearchError(null);

    const abortController = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const results = await searchDestinationPlaces(
          trimmed,
          currentCoordinates,
          abortController.signal
        );
        if (searchRequestSeqRef.current !== reqId) return;
        setSuggestions(results);
        if (results.length === 0) {
          setSearchError(`No destinations found matching "${trimmed}".`);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (searchRequestSeqRef.current !== reqId) return;
        setSuggestions([]);
        setSearchError(
          err instanceof Error
            ? err.message
            : 'Unable to search places. Check internet connectivity.'
        );
      } finally {
        if (searchRequestSeqRef.current === reqId) {
          setIsSearching(false);
        }
      }
    }, 320);

    return () => {
      clearTimeout(timer);
      abortController.abort();
    };
  }, [currentCoordinates, mode, searchQuery, searchRetryNonce, selectedPlace, visible]);

  const handleSelectSuggestion = async (item: PlaceSearchSuggestion) => {
    setIsResolvingPlace(true);
    setSearchError(null);
    try {
      const resolved = await resolvePlaceSelection(item);
      setSelectedPlace(resolved);
    } catch (err) {
      setSearchError(
        err instanceof Error
          ? err.message
          : 'Unable to load destination coordinates.'
      );
    } finally {
      setIsResolvingPlace(false);
    }
  };

  const handleSendDestination = async () => {
    if (!selectedPlace || isSending) return;
    setIsSending(true);
    setSearchError(null);
    try {
      await onConfirmDestination(selectedPlace);
      onClose();
    } catch (err) {
      setSearchError(
        err instanceof Error ? err.message : 'Unable to send destination to room.'
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleSendGpsPin = async () => {
    if (isSending) return;
    setIsSending(true);
    try {
      await onConfirmCurrentGpsPin(pinLabel, pinNote);
      onClose();
    } finally {
      setIsSending(false);
    }
  };

  const previewMarkers: MapMarkerItem[] = useMemo(() => {
    if (!selectedPlace) return [];
    const fallbackUser = currentUserMember?.user ?? {
      id: 'dest-preview-user',
      fullName: selectedPlace.name,
      username: 'destination',
      email: '',
      avatarColor: theme.colors.accentOrange,
      avatarInitials: 'DT',
      createdAt: new Date().toISOString(),
    };
    return [
      {
        member: currentUserMember ?? {
          id: 'dest-preview',
          roomId,
          userId: 'dest-preview-user',
          user: fallbackUser,
          role: 'MEMBER',
          joinedAt: new Date().toISOString(),
          presenceStatus: 'ONLINE',
          isSharingLocation: true,
          markerColor: theme.colors.accentOrange,
          lastSeenAt: new Date().toISOString(),
        },
        location: {
          id: 'dest-preview-loc',
          userId: currentUserMember?.userId ?? 'dest-preview-user',
          latitude: selectedPlace.latitude,
          longitude: selectedPlace.longitude,
          accuracyMeters: null,
          speedMps: null,
          placeLabel: selectedPlace.name,
          isSample: false,
          updatedAt: new Date().toISOString(),
        },
        isCurrentUser: false,
      },
    ];
  }, [currentUserMember, roomId, selectedPlace, theme.colors.accentOrange]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!isSending) onClose();
      }}
    >
      <View style={styles.backdrop}>
        <View style={[styles.card, theme.shadows.floating]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>
                {mode === 'destination'
                  ? selectedPlace
                    ? 'Preview Destination'
                    : 'Share Destination'
                  : 'Share Current GPS Pin'}
              </Text>
              <Text style={styles.subtitle}>
                {mode === 'destination'
                  ? selectedPlace
                    ? 'Confirm destination marker before sharing routes with the crew.'
                    : 'Search landmarks, restaurants, parks, or street addresses.'
                  : `Drops your live GPS pin (${
                      currentAccuracyMeters != null
                        ? `±${Math.round(currentAccuracyMeters)} m`
                        : 'GPS'
                    }) in chat.`}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                if (!isSending) onClose();
              }}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close destination picker"
            >
              <Ionicons name="close" size={20} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={styles.tabRow}>
            <TouchableOpacity
              onPress={() => {
                setMode('destination');
                setSearchError(null);
              }}
              style={[styles.tabBtn, mode === 'destination' && styles.tabBtnActive]}
              testID="destination-tab-search"
            >
              <Ionicons
                name="search-outline"
                size={15}
                color={
                  mode === 'destination'
                    ? theme.colors.onPrimary
                    : theme.colors.textSecondary
                }
              />
              <Text
                style={[
                  styles.tabText,
                  mode === 'destination' && styles.tabTextActive,
                ]}
              >
                Search Destination
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setMode('gps_pin');
                setSearchError(null);
              }}
              style={[styles.tabBtn, mode === 'gps_pin' && styles.tabBtnActive]}
              testID="destination-tab-gps"
            >
              <Ionicons
                name="locate-outline"
                size={15}
                color={
                  mode === 'gps_pin'
                    ? theme.colors.onPrimary
                    : theme.colors.textSecondary
                }
              />
              <Text
                style={[
                  styles.tabText,
                  mode === 'gps_pin' && styles.tabTextActive,
                ]}
              >
                Current GPS Pin
              </Text>
            </TouchableOpacity>
          </View>

          {searchError ? (
            <View style={styles.errorBanner} testID="destination-error-banner">
              <Ionicons name="alert-circle" size={16} color={theme.colors.danger} />
              <Text style={styles.errorText}>{searchError}</Text>
              {mode === 'destination' && searchQuery.trim().length >= 2 && !isSearching ? (
                <TouchableOpacity
                  onPress={() => setSearchRetryNonce((n) => n + 1)}
                  style={styles.retryBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Retry location search"
                  testID="dest-search-retry-btn"
                >
                  <Text style={styles.retryBtnText}>Retry</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}

          {mode === 'gps_pin' ? (
            <View style={styles.formGap}>
              <AppTextInput
                label="Place label"
                placeholder="e.g., Emerald Bay Trailhead"
                value={pinLabel}
                onChangeText={setPinLabel}
              />
              <AppTextInput
                label="Note (optional)"
                placeholder="Plenty of parking on the north side."
                value={pinNote}
                onChangeText={setPinNote}
              />
              <View style={styles.footerBtns}>
                <SecondaryButton
                  title="Cancel"
                  variant="outline"
                  onPress={onClose}
                  style={{ flex: 1 }}
                />
                <PrimaryButton
                  title="Share Pin"
                  loading={isSending}
                  onPress={handleSendGpsPin}
                  style={{ flex: 1 }}
                  testID="chat-confirm-pin-btn"
                />
              </View>
            </View>
          ) : selectedPlace ? (
            <View style={styles.previewStage}>
              <View style={styles.mapPreviewBox} testID="destination-preview-map">
                <InteractiveMap
                  roomId={`${roomId}-dest-preview`}
                  markers={previewMarkers}
                  currentUserLocation={{
                    id: 'dest-center',
                    userId: 'dest',
                    latitude: selectedPlace.latitude,
                    longitude: selectedPlace.longitude,
                    accuracyMeters: null,
                    speedMps: null,
                    placeLabel: selectedPlace.name,
                    isSample: false,
                    updatedAt: new Date().toISOString(),
                  }}
                  mapType="standard"
                  bottomPadding={20}
                  onSelectMember={() => undefined}
                />
              </View>

              <View style={styles.placeSummaryCard}>
                <View style={styles.placeIconBadge}>
                  <Ionicons name="flag" size={18} color={theme.colors.onPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.placeTitle} numberOfLines={1}>
                    {selectedPlace.name}
                  </Text>
                  <Text style={styles.placeAddress} numberOfLines={2}>
                    {selectedPlace.address}
                  </Text>
                  <Text style={styles.placeCoords}>
                    {selectedPlace.latitude.toFixed(5)},{' '}
                    {selectedPlace.longitude.toFixed(5)}
                  </Text>
                </View>
              </View>

              <View style={styles.footerBtns}>
                <SecondaryButton
                  title="Change"
                  icon="arrow-back"
                  variant="outline"
                  disabled={isSending}
                  onPress={() => setSelectedPlace(null)}
                  style={{ flex: 0.85 }}
                  testID="destination-change-btn"
                />
                <PrimaryButton
                  title={isSending ? 'Sharing...' : 'Confirm & Send Destination'}
                  icon="send"
                  loading={isSending}
                  onPress={handleSendDestination}
                  style={{ flex: 1.35 }}
                  testID="destination-confirm-send-btn"
                />
              </View>
            </View>
          ) : (
            <View style={styles.searchStage}>
              <AppTextInput
                label="Search Place or Address"
                placeholder="Search e.g. Golden Gate Bridge, Airport, Cafe..."
                value={searchQuery}
                onChangeText={setSearchQuery}
                autoCapitalize="words"
                testID="destination-search-input"
              />

              {isResolvingPlace ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color={theme.colors.accentPrimary} />
                  <Text style={styles.loadingText}>
                    Loading destination coordinates...
                  </Text>
                </View>
              ) : null}

              {isSearching && suggestions.length === 0 ? (
                <MemberRowsSkeleton count={3} testID="destination-search-skeleton" />
              ) : null}

              <FlatList
                data={suggestions}
                keyExtractor={(item) => item.id}
                keyboardShouldPersistTaps="handled"
                style={styles.suggestionsList}
                ListEmptyComponent={
                  !isSearching && searchQuery.trim().length < 2 ? (
                    <View style={styles.hintBox}>
                      <Ionicons
                        name="map-outline"
                        size={28}
                        color={theme.colors.accentPrimary}
                      />
                      <Text style={styles.hintText}>
                        Type at least 2 characters to search destinations and preview the meetup spot on the map.
                      </Text>
                    </View>
                  ) : undefined
                }
                renderItem={({ item, index }) => (
                  <TouchableOpacity
                    activeOpacity={0.82}
                    onPress={() => handleSelectSuggestion(item)}
                    style={styles.suggestionRow}
                    testID={`destination-suggestion-${index}`}
                  >
                    <View style={styles.suggestionIcon}>
                      <Ionicons
                        name="location-outline"
                        size={18}
                        color={theme.colors.accentPrimary}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.suggestionName} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text style={styles.suggestionAddr} numberOfLines={2}>
                        {item.address}
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={16}
                      color={theme.colors.textMuted}
                    />
                  </TouchableOpacity>
                )}
              />
            </View>
          )}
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
      padding: spacing.md,
    },
    card: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.lg,
      maxHeight: '90%',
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
    tabRow: {
      flexDirection: 'row',
      gap: spacing.xs + 2,
      backgroundColor: theme.colors.backgroundElevated,
      borderRadius: radius.md,
      padding: 4,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    tabBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 8,
      borderRadius: radius.sm,
    },
    tabBtnActive: {
      backgroundColor: theme.colors.accentPrimary,
    },
    tabText: {
      ...theme.typography.caption,
      fontWeight: '700',
      color: theme.colors.textSecondary,
    },
    tabTextActive: {
      color: theme.colors.onPrimary,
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
      flex: 1,
      fontWeight: '600',
    },
    retryBtn: {
      paddingHorizontal: spacing.sm,
      paddingVertical: 5,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: theme.colors.danger,
      backgroundColor: theme.colors.backgroundPrimary,
    },
    retryBtnText: {
      ...theme.typography.caption,
      color: theme.colors.danger,
      fontWeight: '700',
    },
    searchStage: {
      gap: spacing.sm,
    },
    loadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
      paddingVertical: 4,
    },
    loadingText: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
    },
    suggestionsList: {
      maxHeight: 260,
    },
    suggestionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm + 2,
      borderBottomWidth: 1,
      borderBottomColor: theme.colors.divider,
    },
    suggestionIcon: {
      width: 34,
      height: 34,
      borderRadius: radius.full,
      backgroundColor: theme.colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    suggestionName: {
      ...theme.typography.labelMd,
    },
    suggestionAddr: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      marginTop: 1,
    },
    hintBox: {
      alignItems: 'center',
      paddingVertical: spacing.xl,
      paddingHorizontal: spacing.md,
      gap: spacing.sm,
    },
    hintText: {
      ...theme.typography.caption,
      textAlign: 'center',
      color: theme.colors.textSecondary,
    },
    previewStage: {
      gap: spacing.md,
    },
    mapPreviewBox: {
      height: 200,
      borderRadius: radius.lg,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    placeSummaryCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      padding: spacing.sm + 4,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundElevated,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    placeIconBadge: {
      width: 38,
      height: 38,
      borderRadius: radius.full,
      backgroundColor: theme.colors.accentOrange,
      alignItems: 'center',
      justifyContent: 'center',
    },
    placeTitle: {
      ...theme.typography.labelLg,
    },
    placeAddress: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      marginTop: 1,
    },
    placeCoords: {
      ...theme.typography.caption,
      fontSize: 11,
      color: theme.colors.accentPrimary,
      fontVariant: ['tabular-nums'],
      marginTop: 2,
    },
    formGap: {
      gap: spacing.md,
    },
    footerBtns: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
  });
