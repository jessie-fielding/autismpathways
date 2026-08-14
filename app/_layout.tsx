import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { AuthProvider } from '../services/useAuth';
import { LanguageProvider } from '../lib/LanguageContext';
import { PmipProviderStoreProvider } from '../lib/pmip/pmipProviderStore';
import { ConsentProvider } from '../components/ConsentProvider';
import NotificationPermissionPrompt from '../components/NotificationPermissionPrompt';
import ViewAsUserBanner from '../components/ViewAsUserBanner';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { initAnalytics, trackAppOpened } from '../lib/analytics';
import { refreshDailyRemindersOnAppOpen } from '../hooks/useNotifications';
import { refreshServiceRemindersOnAppOpen } from '../lib/serviceNotifications';

// Initialize Mixpanel + session replay on cold start
initAnalytics();

// Ensure notifications display even when the app is in the foreground.
// Must be called at module level so it runs on every app launch.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export const unstable_settings = {
  anchor: '(tabs)',
};

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  useEffect(() => {
    // Track cold start + restore repeating reminders, then suppress today's obs nudge
    trackAppOpened('cold_start');
    refreshDailyRemindersOnAppOpen();
    refreshServiceRemindersOnAppOpen();
    // Track foreground resume
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (appStateRef.current !== 'active' && nextState === 'active') {
        trackAppOpened('foreground');
        refreshDailyRemindersOnAppOpen();
        refreshServiceRemindersOnAppOpen();
      }
      appStateRef.current = nextState;
    });
    // Tapping the weekly Safe Space prompt push opens the community landing,
    // where the current prompt card lives.
    const notifSub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data: any = response?.notification?.request?.content?.data;
      if (data?.type === 'weekly_prompt') router.push('/safe-space');
    });
    return () => { sub.remove(); notifSub.remove(); };
  }, []);

  return (
    <LanguageProvider>
    <AuthProvider>
      <PmipProviderStoreProvider>
        <ConsentProvider>
          <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
            </Stack>
            <StatusBar style="auto" />
            <NotificationPermissionPrompt />
            <ViewAsUserBanner />
          </ThemeProvider>
        </ConsentProvider>
      </PmipProviderStoreProvider>
    </AuthProvider>
    </LanguageProvider>
  );
}
