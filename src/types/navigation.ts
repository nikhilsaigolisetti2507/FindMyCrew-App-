import { NavigatorScreenParams } from '@react-navigation/native';

export type MainTabParamList = {
  HomeTab: undefined;
  MapTab: { roomId?: string; focusedMemberId?: string } | undefined;
  RoomsTab: undefined;
  ProfileTab: undefined;
};

export type RootStackParamList = {
  Splash: undefined;
  Onboarding: undefined;
  Login: undefined;
  Register: undefined;
  MainTabs: NavigatorScreenParams<MainTabParamList> | undefined;
  CreateRoom: undefined;
  JoinRoom: { prefilledCode?: string } | undefined;
  RoomDetails: { roomId: string };
  InviteFriends: { roomId: string };
  MemberDetails: { roomId: string; memberId: string };
  Settings: undefined;
};
