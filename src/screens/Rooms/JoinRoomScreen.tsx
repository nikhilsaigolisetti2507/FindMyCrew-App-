import React from 'react';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../types';
import { CreateJoinRoomScreen } from './CreateJoinRoomScreen';

type Props = NativeStackScreenProps<RootStackParamList, 'JoinRoom'>;

export const JoinRoomScreen: React.FC<Props> = ({ route }) => {
  return (
    <CreateJoinRoomScreen
      initialTabOverride="join"
      route={{
        params: {
          initialTab: 'join',
          prefilledCode: route.params?.prefilledCode,
        },
      }}
    />
  );
};
