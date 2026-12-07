import React, { useEffect, useState } from 'react';
import { AppState, Modal, Platform, StyleSheet, TouchableOpacity, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/Themed';
import { useTheme } from '@/contexts/ThemeContext';
import { subscriptionService } from '@/services/SubscriptionService';

export function SubscriptionPaywallModal({ ready = true }: { ready?: boolean }) {
  const { theme } = useTheme();
  const pathname = usePathname();
  const [hasAccess, setHasAccess] = useState(() => subscriptionService.hasAccess());
  const [isBlocked, setIsBlocked] = useState(() => subscriptionService.isBlocked());
  const [monthlyPrice, setMonthlyPrice] = useState(
    () => subscriptionService.getRemoteConfig().monthlyPriceInr
  );

  useEffect(() => {
    const syncLocal = () => {
      setHasAccess(subscriptionService.hasAccess());
      setIsBlocked(subscriptionService.isBlocked());
      setMonthlyPrice(subscriptionService.getRemoteConfig().monthlyPriceInr);
    };

    const syncRemote = () => {
      Promise.all([
        subscriptionService.syncRemoteConfig(),
        subscriptionService.syncDeviceStatus(),
      ])
        .then(syncLocal)
        .catch(() => {});
    };

    syncLocal();
    subscriptionService.registerOrTouchDeviceLaunch().then(syncLocal).catch(() => {});
    syncRemote();

    const unsub = subscriptionService.subscribe(syncLocal);
    const localTimer = setInterval(syncLocal, 5000);
    const remoteTimer = setInterval(syncRemote, 30000);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        syncRemote();
      }
    });

    return () => {
      unsub();
      clearInterval(localTimer);
      clearInterval(remoteTimer);
      appStateSub.remove();
    };
  }, []);

  if (Platform.OS === 'ios' || !ready) return null;

  // Allow the user to interact with the subscription payment screen unless the device is blocked
  const isOnSubscriptionScreen = pathname === '/settings/subscription';
  const visible = isBlocked || (!hasAccess && !isOnSubscriptionScreen);

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent={false}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {}}
    >
      <View style={styles.backdrop}>
        {isBlocked ? (
          <View style={[styles.card, { borderColor: 'rgba(255, 69, 58, 0.45)' }]}>
            <View
              style={[
                styles.iconCircle,
                { backgroundColor: 'rgba(255, 69, 58, 0.16)', borderColor: '#FF453A' },
              ]}
            >
              <Ionicons name="ban" size={28} color="#FF453A" />
            </View>

            <Text style={styles.title}>Device Deactivated</Text>
            <Text style={styles.subtitle}>
              This device has been blocked by an administrator. You cannot access the app while
              your device is deactivated.
            </Text>
          </View>
        ) : (
          <View style={[styles.card, { borderColor: `${theme.primary}55` }]}>
            <View
              style={[
                styles.iconCircle,
                { backgroundColor: `${theme.primary}20`, borderColor: theme.primary },
              ]}
            >
              <Ionicons name="lock-closed" size={28} color={theme.primary} />
            </View>

            <Text style={styles.title}>Free Trial Ended</Text>
            <Text style={styles.subtitle}>
              Your free trial has expired. Subscribe to the Monthly Plan for just{' '}
              <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>?{monthlyPrice}/month</Text>{' '}
              to continue streaming & downloading offline.
            </Text>

            <TouchableOpacity
              style={[styles.subscribeBtn, { backgroundColor: theme.primary }]}
              onPress={() => router.push('/settings/subscription' as any)}
              activeOpacity={0.85}
            >
              <Ionicons name="diamond-outline" size={18} color="#000000" />
              <Text style={styles.subscribeBtnText}>Subscribe Now ? ?{monthlyPrice}/mo</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: '#0B0B10',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#13131A',
    borderRadius: 24,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 21,
    fontWeight: '800',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13.5,
    color: '#B8B8C2',
    textAlign: 'center',
    lineHeight: 20,
    marginTop: 8,
    marginBottom: 20,
  },
  subscribeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    height: 48,
    borderRadius: 14,
  },
  subscribeBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#000000',
  },
});
