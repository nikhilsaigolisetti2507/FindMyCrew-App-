import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  AuthProvider,
  CrewProvider,
  LiveSyncProvider,
  LocationProvider,
  ToastProvider,
} from './src/context';
import { RootNavigator } from './src/navigation';

export default function App() {
  return (
    <SafeAreaProvider>
      <ToastProvider>
        <AuthProvider>
          <CrewProvider>
            <LocationProvider>
              <LiveSyncProvider>
                <RootNavigator />
              </LiveSyncProvider>
            </LocationProvider>
          </CrewProvider>
        </AuthProvider>
      </ToastProvider>
    </SafeAreaProvider>
  );
}
