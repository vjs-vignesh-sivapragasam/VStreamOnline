import '@/utils/crashLogger';
import { AppCrashErrorBoundary } from '@/utils/crashLogger';
import FontAwesome from '@expo/vector-icons/FontAwesome';

import { useFonts } from 'expo-font';
import { Stack, useRouter, usePathname, DarkTheme, Theme, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import React, { Component, ErrorInfo, ReactNode, useEffect, useState } from 'react';
import 'react-native-reanimated';
import { View, StyleSheet, Platform, AppState } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import { ActionSheetProvider } from '@expo/react-native-action-sheet';
import { PlayerSelectionModal } from '@/components/PlayerSelectionModal';
import { SubscriptionPaywallModal } from '@/components/SubscriptionPaywallModal';
import { RegistrationWizardModal } from '@/components/RegistrationWizardModal';
import { startEmbeddedNodeServer } from '@/utils/StremioServerManager';
import { YouTubePlayerProvider } from '@/contexts/YouTubePlayerContext';
import { YouTubeWatchOverlay } from '@/components/youtube/YouTubeWatchOverlay';
import { AppThemeProvider, useTheme } from '@/contexts/ThemeContext';
import { VplexCinematicSplash } from '@/components/splash/VplexCinematicSplash';
import { StremioKeepAliveKeeper } from '@/components/StremioKeepAliveKeeper';
import { tamilMVNotificationService } from '@/services/TamilMVNotificationService';
import { subscriptionService } from '@/services/SubscriptionService';

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  // Ensure that reloading on `/modal` keeps a back button present.
  anchor: '(tabs)',
  tabs: {
    anchor: 'index',
  },
  '(tabs)': {
    anchor: 'index',
  },
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync().catch((e) => {
  console.warn('[APP_BOOT] preventAutoHideAsync warning:', e);
});

class SplashErrorBoundary extends Component<{ children: ReactNode; onFallback: () => void }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.warn('[SplashErrorBoundary] Handled splash screen error safely:', error, errorInfo);
    this.props.onFallback();
  }

  render() {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
    ...FontAwesome.font,
  });
  const [splashFinished, setSplashFinished] = useState(false);
  const [fontTimeout, setFontTimeout] = useState(false);

  const handleSplashFinish = React.useCallback(() => {
    setSplashFinished(true);
  }, []);

  // Safety timer: font loading should never block startup indefinitely
  useEffect(() => {
    const timer = setTimeout(() => {
      setFontTimeout(true);
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  // Safety timer: splash animation must finish within 5.5s max
  useEffect(() => {
    const timer = setTimeout(() => {
      setSplashFinished(true);
    }, 5500);
    return () => clearTimeout(timer);
  }, []);

  const isReady = loaded || fontTimeout;

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  useEffect(() => {
    if (error) {
      console.warn('[APP_BOOT] Font load error caught, continuing with system font:', error);
    }
  }, [error]);

  // Android: register device on first launch and update last_opened_at on every reopen
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    subscriptionService.registerOrTouchDeviceLaunch().catch(() => {});

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        subscriptionService.registerOrTouchDeviceLaunch().catch(() => {});
      }
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (isReady) {
      SplashScreen.hideAsync().catch((e) => console.warn('[APP_BOOT] hideAsync warning:', e));
      try {
        startEmbeddedNodeServer();
      } catch (e) {
        console.warn('[APP_BOOT] startEmbeddedNodeServer error:', e);
      }
    }
  }, [isReady]);

  if (!isReady) {
    return (
      <View style={{ flex: 1, backgroundColor: '#08080a' }} />
    );
  }

  return (
    <AppCrashErrorBoundary>
      <AppThemeProvider>
        <View style={{ flex: 1, backgroundColor: '#08080a' }}>
          <RootLayoutNav />
          <RegistrationWizardModal ready={splashFinished} />
          <SubscriptionPaywallModal ready={splashFinished} />
          {!splashFinished && (
            <SplashErrorBoundary onFallback={handleSplashFinish}>
              <VplexCinematicSplash
                onAnimationComplete={handleSplashFinish}
              />
            </SplashErrorBoundary>
          )}
        </View>
      </AppThemeProvider>
    </AppCrashErrorBoundary>
  );
}

// Custom header background component
const HeaderBackground = () => (
  Platform.OS === 'ios' ? (
    <BlurView intensity={20} style={styles.headerBlur}>
      <View style={styles.headerGlass} />
    </BlurView>
  ) : (
    <View style={[styles.headerBlur, { backgroundColor: 'rgba(12, 12, 16, 0.95)' }]} />
  )
);

// Custom header background component for invisible header
const InvisibleHeaderBackground = () => (
  <View style={{ flex: 1, backgroundColor: 'transparent' }} />
);

function RootLayoutNav() {
  const { theme: appTheme } = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const isPlayerScreen = pathname?.includes('stream/player');

  useEffect(() => {
    tamilMVNotificationService.initialize().catch((err: any) => {
      console.log('[TamilMVNotificationService] Init error:', err?.message || err);
    });
    const cleanupResponse = tamilMVNotificationService.setupResponseListener(router);
    return () => {
      cleanupResponse();
    };
  }, [router]);

  const GlassDarkTheme: Theme = {
    ...DarkTheme,
    colors: {
      ...DarkTheme.colors,
      primary: appTheme.primary,
      background: '#0a0a0a',
      card: 'rgba(18, 18, 18, 0.9)',
      border: 'rgba(255, 255, 255, 0.1)',
    }
  };

  const navTheme = GlassDarkTheme;

  return (
    <View style={styles.container}>
      {/* Global Background Gradient - hidden on video player screen so native SurfaceView is not occluded */}
      {!isPlayerScreen && (
        <LinearGradient
          colors={appTheme.gradientColors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.backgroundGradient}
        />
      )}

      <ActionSheetProvider>
        <ThemeProvider value={navTheme}>
          <YouTubePlayerProvider>
            <Stack
              screenOptions={{
                headerStyle: styles.glassHeader,
                headerBackground: HeaderBackground,
                contentStyle: styles.screenContent,
              }}
            >
              <Stack.Screen
                name="(tabs)"
                options={{
                  headerShown: false,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                  headerShadowVisible: false,
                  headerTitle: '',
                  headerTintColor: '#ffffff',
                  headerBackTitle: '',
                  title: 'Home',
                  contentStyle: { backgroundColor: 'transparent' }
                }}
              />
              <Stack.Screen
                name="browser"
                options={{
                  headerShown: false,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                }}
              />
              <Stack.Screen
                name="torrent/details"
                options={{
                  headerShown: false,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                }}
              />
              <Stack.Screen
                name="torrent/list"
                options={{
                  headerShown: true,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                  headerTitle: '',
                  headerTintColor: '#ffffff',
                  headerBackTitle: '',
                  headerShadowVisible: false,
                  headerStyle: {
                    backgroundColor: 'transparent',
                  }
                }}
              />
              <Stack.Screen
                name="torrent/series"
                options={{
                  headerShown: true,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                  headerTitle: '',
                  headerTintColor: '#ffffff',
                  headerBackTitle: '',
                  headerShadowVisible: false,
                  headerStyle: {
                    backgroundColor: 'transparent',
                  }
                }}
              />
              <Stack.Screen
                name="stream/player"
                options={{
                  headerShown: false,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                  contentStyle: { backgroundColor: '#000000' },
                }}
              />
              <Stack.Screen
                name="music/player"
                options={{
                  headerShown: false,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                  contentStyle: { backgroundColor: '#0a0a0c' },
                }}
              />
              <Stack.Screen
                name="youtube/watch"
                options={{
                  headerShown: false,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                }}
              />
              <Stack.Screen
                name="youtube/downloads"
                options={{
                  headerShown: false,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                }}
              />
              <Stack.Screen
                name="settings/tamilmv"
                options={{
                  headerShown: false,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                  headerTitle: '',
                  headerTintColor: '#ffffff',
                  headerBackTitle: '',
                  headerShadowVisible: false,
                  headerStyle: {
                    backgroundColor: 'transparent',
                  }
                }}
              />
              <Stack.Screen
                name="settings/stremioserver"
                options={{
                  headerShown: true,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                  headerTitle: '',
                  headerTintColor: '#ffffff',
                  headerBackTitle: '',
                  headerShadowVisible: false,
                  headerStyle: {
                    backgroundColor: 'transparent',
                  }
                }}
              />
              <Stack.Screen
                name="settings/opensubtitles"
                options={{
                  headerShown: true,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                  headerTitle: '',
                  headerTintColor: '#ffffff',
                  headerBackTitle: '',
                  headerShadowVisible: false,
                  headerStyle: {
                    backgroundColor: 'transparent',
                  }
                }}
              />
              <Stack.Screen
                name="settings/theme"
                options={{
                  headerShown: false,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                }}
              />
              <Stack.Screen
                name="settings/about"
                options={{
                  headerShown: false,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                }}
              />
              <Stack.Screen
                name="settings/subscription"
                options={{
                  headerShown: false,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                }}
              />
              <Stack.Screen
                name="settings/coffee"
                options={{
                  headerShown: false,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                }}
              />
              <Stack.Screen
                name="settings/tmdb"
                options={{
                  headerShown: false,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                }}
              />
              <Stack.Screen
                name="settings/addons"
                options={{
                  headerShown: false,
                  headerTransparent: true,
                  headerBackground: InvisibleHeaderBackground,
                }}
              />
            </Stack>
            <PlayerSelectionModal />
            <YouTubeWatchOverlay />
            <StremioKeepAliveKeeper />
          </YouTubePlayerProvider>
        </ThemeProvider>
      </ActionSheetProvider>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  backgroundGradient: {
    ...StyleSheet.absoluteFill,
  },
  screenContent: {
  },
  modalContent: {
    backgroundColor: 'rgba(0, 0, 0, 0.95)',
  },
  glassHeader: {
    backgroundColor: 'transparent',
    elevation: 0,
    shadowOpacity: 0,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.1)',
  },
  headerBlur: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  headerGlass: {
    flex: 1,
    backgroundColor: 'rgba(18, 18, 18, 0.8)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.1)',
  },
});

// Enhanced global glass styles for use in other components
export const globalGlassStyles = StyleSheet.create({
  glassContainer: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    borderRadius: 15,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 8,
  },
  glassCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 12,
    padding: 16,
    margin: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 4,
  },
  glassButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    borderRadius: 25,
    paddingVertical: 12,
    paddingHorizontal: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 5,
  },
  glassOverlay: {
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    borderRadius: 10,
    padding: 12,
  },
  glassText: {
    color: '#ffffff',
    textShadowColor: 'rgba(0, 0, 0, 0.5)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 3,
  },
});
