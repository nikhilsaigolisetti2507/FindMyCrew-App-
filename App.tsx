import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  AuthProvider,
  ChatProvider,
  CrewProvider,
  LiveSyncProvider,
  LocationProvider,
  ThemeProvider,
  ToastProvider,
} from './src/context';
import { RootNavigator } from './src/navigation';

export default function App() {
  return (
    <ThemeProvider>
      <SafeAreaProvider>
        <ToastProvider>
          <AuthProvider>
            <CrewProvider>
              <LocationProvider>
                <LiveSyncProvider>
                  <ChatProvider>
                    <RootNavigator />
                  </ChatProvider>
                </LiveSyncProvider>
              </LocationProvider>
            </CrewProvider>
          </AuthProvider>
        </ToastProvider>
      </SafeAreaProvider>
    </ThemeProvider>
  );
}
