import { NavigatorScreenParams } from '@react-navigation/native';

export type MainTabParamList = {
  HomeTab: undefined;
  RoomsTab: undefined;
  ChatTab: undefined;
  MapTab:
    | {
        roomId?: string;
        focusedMemberId?: string;
        targetMessageId?: string;
        targetMessageType?: 'LOCATION_PIN' | 'DESTINATION';
        targetLatitude?: number;
        targetLongitude?: number;
        targetLabel?: string;
        targetAddress?: string | null;
        targetSharedByName?: string | null;
        targetCreatedAt?: string;
        targetSelectionNonce?: number;
        targetAction?: 'view' | 'directions';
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
  ResetPassword: { token?: string } | undefined;
  ChangePassword: undefined;
  MainTabs: NavigatorScreenParams<MainTabParamList> | undefined;
  CreateRoom: undefined;
  JoinRoom: { prefilledCode?: string } | undefined;
  CreateJoinRoom: { initialTab?: 'create' | 'join'; prefilledCode?: string } | undefined;
  Notifications: undefined;
  RoomDetails: { roomId: string };
  RoomChat: { roomId: string };
  MessageInfo: { roomId: string; messageId: string };
  RoomMembers: { roomId: string };
  InviteFriends: { roomId: string };
  MemberDetails: { roomId: string; memberId: string };
  Settings: undefined;
  About: undefined;
};
