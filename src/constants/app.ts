import { OnboardingSlide, RoomIconName } from '../types';
import { colors } from '../theme';

export const APP_INFO = {
  name: 'FindMyCrew',
  tagline: 'Stay Connected. Know Where Your Crew Is.',
  version: '1.0.0',
  phaseLabel: 'Phase 5 • Real-Time Live Location Sharing',
  inviteBaseUrl: 'https://findmycrew.app/join',
} as const;

export const ROOM_ICON_OPTIONS: {
  id: RoomIconName;
  label: string;
  defaultColor: string;
}[] = [
  { id: 'compass', label: 'Explore', defaultColor: '#789579' },
  { id: 'car-sport', label: 'Roadtrip', defaultColor: '#58828B' },
  { id: 'walk', label: 'Run Club', defaultColor: '#4F8460' },
  { id: 'cafe', label: 'Hangout', defaultColor: '#C78A3B' },
  { id: 'musical-notes', label: 'Events', defaultColor: '#7A6F9B' },
  { id: 'airplane', label: 'Travel', defaultColor: '#B87356' },
  { id: 'bicycle', label: 'Cycling', defaultColor: '#8E7C5D' },
  { id: 'bonfire', label: 'Camping', defaultColor: '#C95D5D' },
];

export const ONBOARDING_SLIDES: OnboardingSlide[] = [
  {
    id: 'slide-1',
    title: 'Your Friends, One Map',
    subtitle: 'Understand where your friends are in real time.',
    description:
      'See active crew members on a clean dark-mode interactive map with clear online, sharing-off, and offline indicators.',
    accentColor: colors.accentPrimary,
    badgeText: 'Live Crew Visibility',
  },
  {
    id: 'slide-2',
    title: 'Create Your Own Crew',
    subtitle: 'Create private rooms and invite your friends.',
    description:
      'Spin up invite-only rooms for road trips, concerts, or study runs. Share unique codes with people you trust.',
    accentColor: colors.terracotta,
    badgeText: 'Private Rooms Only',
  },
  {
    id: 'slide-3',
    title: 'Stay Connected',
    subtitle: 'Know when your crew members are available and sharing their locations.',
    description:
      'Privacy comes first: location sharing stays OFF by default until you explicitly consent and turn it on.',
    accentColor: colors.success,
    badgeText: 'Consent-First Privacy',
  },
];

export const DEFAULT_MAP_CENTER = {
  latitude: 37.7858,
  longitude: -122.4064,
  latitudeDelta: 0.045,
  longitudeDelta: 0.045,
};
