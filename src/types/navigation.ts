import { NavigatorScreenParams } from '@react-navigation/native';

export type MainTabParamList = {
  HomeTab: undefined;
  RoomsTab: undefined;
  ChatTab: undefined;
  MapTab:
    | {
        roomId?: string;
        focusedMemberId?: string;
        targetLatitude?: number;
        targetLongitude?: number;
        targetLabel?: string;
      }
    | undefined;
  ProfileTab: undefined;
};

export type RootStackParamList = {
  Splash: undefined;
  Onboarding: undefined;
  Login: undefined;
  Register: undefined;
  ForgotPassword: { initialEmail?: string } | undefined;
  MainTabs: NavigatorScreenParams<MainTabParamList> | undefined;
  CreateRoom: undefined;
  JoinRoom: { prefilledCode?: string } | undefined;
  CreateJoinRoom: { initialTab?: 'create' | 'join'; prefilledCode?: string } | undefined;
  Notifications: undefined;
  RoomDetails: { roomId: string };
  RoomChat: { roomId: string };
  RoomMembers: { roomId: string };
  InviteFriends: { roomId: string };
  MemberDetails: { roomId: string; memberId: string };
  Settings: undefined;
};
