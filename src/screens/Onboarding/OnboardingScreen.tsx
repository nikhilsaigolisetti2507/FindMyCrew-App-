import React, { useRef, useState } from 'react';
import {
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  Avatar,
  PrimaryButton,
  ScreenContainer,
  StatusBadge,
} from '../../components';
import { ONBOARDING_SLIDES } from '../../constants';
import { colors, radius, shadows, spacing, typography } from '../../theme';
import { RootStackParamList } from '../../types';
import { useAuth } from '../../hooks';

type Props = NativeStackScreenProps<RootStackParamList, 'Onboarding'>;

const SlideArtwork: React.FC<{ index: number; accentColor: string }> = ({
  index,
  accentColor,
}) => {
  if (index === 0) {
    return (
      <View style={[styles.artworkBox, { borderColor: `${accentColor}44` }]}>
        <View style={[styles.radarRingOuter, { borderColor: `${accentColor}30` }]} />
        <View style={[styles.radarRingInner, { borderColor: `${accentColor}55` }]} />
        <View style={[styles.pinCluster, { top: 36, left: 46 }]}>
          <Avatar initials="ML" color={colors.crewPalette[1]} size={44} presenceStatus="ONLINE" />
        </View>
        <View style={[styles.pinCluster, { bottom: 44, right: 42 }]}>
          <Avatar initials="JV" color={colors.crewPalette[2]} size={44} presenceStatus="ONLINE" />
        </View>
        <LinearGradient
          colors={colors.gradients.brand}
          style={[styles.centerEmblem, shadows.card]}
        >
          <Ionicons name="map" size={32} color={colors.onPrimary} />
        </LinearGradient>
      </View>
    );
  }

  if (index === 1) {
    return (
      <View style={[styles.artworkBox, { borderColor: `${accentColor}44` }]}>
        <View style={styles.inviteCardMock}>
          <View style={styles.inviteRow}>
            <View style={[styles.miniRoomIcon, { backgroundColor: colors.secondarySoft }]}>
              <Ionicons name="car-sport" size={22} color={colors.onSecondarySoft} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.mockCardTitle}>Weekend Roadtrip</Text>
              <Text style={styles.mockCardSub}>Private Room • Invite Only</Text>
            </View>
            <StatusBadge label="CREW-7492" tone="accent" />
          </View>
          <View style={styles.avatarRow}>
            <Avatar initials="AM" color={colors.crewPalette[0]} size={34} />
            <Avatar initials="ML" color={colors.crewPalette[1]} size={34} />
            <Avatar initials="ER" color={colors.crewPalette[3]} size={34} />
            <View style={styles.plusChip}>
              <Text style={styles.plusChipText}>+Invite</Text>
            </View>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.artworkBox, { borderColor: `${accentColor}44` }]}>
      <View style={styles.privacyMockStack}>
        <View style={styles.statusPreviewPill}>
          <View style={[styles.dot, { backgroundColor: colors.success }]} />
          <Text style={styles.statusPreviewText}>Maya • Sharing Live</Text>
        </View>
        <View style={styles.statusPreviewPill}>
          <View style={[styles.dot, { backgroundColor: colors.warning }]} />
          <Text style={styles.statusPreviewText}>Alex • Sharing Paused (Default)</Text>
        </View>
        <View style={[styles.privacyShieldWrap, { backgroundColor: `${accentColor}24` }]}>
          <Ionicons name="shield-checkmark" size={34} color={accentColor} />
        </View>
      </View>
    </View>
  );
};

export const OnboardingScreen: React.FC<Props> = ({ navigation }) => {
  const { completeOnboarding } = useAuth();
  const { width: windowWidth } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState<number>(
    Math.floor(Math.min(windowWidth - 40, 600))
  );
  const slideWidth = measuredWidth;
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const finishOnboarding = () => {
    completeOnboarding();
    navigation.replace('Login');
  };

  const handleNext = () => {
    if (activeIndex < ONBOARDING_SLIDES.length - 1) {
      const next = activeIndex + 1;
      setActiveIndex(next);
      scrollRef.current?.scrollTo({ x: next * slideWidth, animated: true });
    } else {
      finishOnboarding();
    }
  };

  const handleMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const idx = Math.round(e.nativeEvent.contentOffset.x / Math.max(slideWidth, 1));
    if (idx >= 0 && idx < ONBOARDING_SLIDES.length) {
      setActiveIndex(idx);
    }
  };

  const isLastSlide = activeIndex === ONBOARDING_SLIDES.length - 1;

  return (
    <ScreenContainer>
      <View style={styles.topBar}>
        <Text style={styles.brandStep}>
          {activeIndex + 1} / {ONBOARDING_SLIDES.length}
        </Text>
        <TouchableOpacity
          onPress={finishOnboarding}
          accessibilityRole="button"
          accessibilityLabel="Skip onboarding"
          style={styles.skipBtn}
        >
          <Text style={styles.skipText}>Skip</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onLayout={(e) => {
          const w = Math.floor(e.nativeEvent.layout.width);
          if (w > 0 && w !== measuredWidth) {
            setMeasuredWidth(w);
          }
        }}
        onMomentumScrollEnd={handleMomentumEnd}
        scrollEventThrottle={16}
        style={styles.pager}
      >
        {ONBOARDING_SLIDES.map((slide, index) => (
          <View key={slide.id} style={[styles.slide, { width: slideWidth }]}>
            <SlideArtwork index={index} accentColor={slide.accentColor} />

            <View style={styles.copyBlock}>
              <StatusBadge label={slide.badgeText} tone="accent" />
              <Text style={styles.title}>{slide.title}</Text>
              <Text style={styles.subtitle}>{slide.subtitle}</Text>
              <Text style={styles.description}>{slide.description}</Text>
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.dotsRow}>
          {ONBOARDING_SLIDES.map((slide, idx) => {
            const active = idx === activeIndex;
            return (
              <TouchableOpacity
                key={slide.id}
                onPress={() => {
                  setActiveIndex(idx);
                  scrollRef.current?.scrollTo({
                    x: idx * slideWidth,
                    animated: true,
                  });
                }}
                style={[
                  styles.dotIndicator,
                  active && styles.dotIndicatorActive,
                ]}
              />
            );
          })}
        </View>

        <PrimaryButton
          title={isLastSlide ? 'Get Started' : 'Next'}
          icon={isLastSlide ? 'arrow-forward-circle' : 'arrow-forward'}
          onPress={handleNext}
          testID="onboarding-next-btn"
        />
      </View>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
  },
  brandStep: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700',
  },
  skipBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: colors.backgroundSecondary,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  skipText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  pager: {
    flex: 1,
  },
  slide: {
    justifyContent: 'center',
    paddingVertical: spacing.md,
    overflow: 'hidden',
  },
  artworkBox: {
    height: 250,
    backgroundColor: colors.backgroundSecondary,
    borderRadius: radius.xl,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    marginBottom: spacing.xl,
  },
  radarRingOuter: {
    position: 'absolute',
    width: 210,
    height: 210,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  radarRingInner: {
    position: 'absolute',
    width: 135,
    height: 135,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  centerEmblem: {
    width: 72,
    height: 72,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinCluster: {
    position: 'absolute',
  },
  inviteCardMock: {
    width: '86%',
    backgroundColor: colors.backgroundPrimary,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.md,
    gap: spacing.md,
  },
  inviteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
  },
  miniRoomIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mockCardTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  mockCardSub: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  plusChip: {
    backgroundColor: colors.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  plusChipText: {
    color: colors.accentSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  privacyMockStack: {
    width: '86%',
    alignItems: 'center',
    gap: spacing.sm + 2,
  },
  statusPreviewPill: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.backgroundPrimary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 99,
  },
  statusPreviewText: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  privacyShieldWrap: {
    marginTop: 4,
    width: 64,
    height: 64,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyBlock: {
    gap: spacing.sm,
  },
  title: {
    ...typography.heroTitle,
    marginTop: spacing.xs,
  },
  subtitle: {
    ...typography.h3,
    color: colors.accentSecondary,
    fontSize: 16,
  },
  description: {
    ...typography.body,
    marginTop: 2,
  },
  footer: {
    paddingBottom: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.md,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  dotIndicator: {
    width: 8,
    height: 8,
    borderRadius: radius.full,
    backgroundColor: colors.borderStrong,
  },
  dotIndicatorActive: {
    width: 26,
    backgroundColor: colors.accentPrimary,
  },
});
