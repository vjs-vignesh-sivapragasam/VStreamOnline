import React, { useCallback, useEffect, useState } from 'react';
import {
  AppState,
  Dimensions,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  FadeInUp,
  ZoomIn,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { router, usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components/Themed';
import { useTheme } from '@/contexts/ThemeContext';
import { subscriptionService } from '@/services/SubscriptionService';
import { isHapticsSupported } from '@/utils/platform';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const UNLOCK_FEATURES: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  desc: string;
  color: string;
}[] = [
  {
    icon: 'flash',
    title: 'Unlimited HD & 4K Streaming',
    desc: 'Stream movies, series & Stremio addons with zero limits',
    color: '#FFB800',
  },
  {
    icon: 'cloud-download-outline',
    title: 'Offline Downloads & YouTube',
    desc: 'Save movies for offline viewing and watch YouTube ad-free',
    color: '#38BDF8',
  },
  {
    icon: 'shield-checkmark-outline',
    title: 'Instant UPI Activation',
    desc: 'Quick 30-day access with instant unlock & promo support',
    color: '#34D399',
  },
];

export function SubscriptionPaywallModal({ ready = true }: { ready?: boolean }) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const [initialized, setInitialized] = useState(false);
  const [isRegistered, setIsRegistered] = useState(() => subscriptionService.isDeviceRegistered());
  const [hasAccess, setHasAccess] = useState(() => subscriptionService.hasAccess());
  const [isBlocked, setIsBlocked] = useState(() => subscriptionService.isBlocked());
  const [monthlyPrice, setMonthlyPrice] = useState(
    () => subscriptionService.getRemoteConfig().monthlyPriceInr
  );

  // Wizard-style ambient & hero animations
  const floatY = useSharedValue(0);
  const pulseScale = useSharedValue(1);
  const orbOneY = useSharedValue(0);
  const orbTwoY = useSharedValue(0);

  useEffect(() => {
    floatY.value = withRepeat(
      withSequence(
        withTiming(-8, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 2200, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      true
    );

    pulseScale.value = withRepeat(
      withSequence(
        withTiming(1.09, { duration: 1800, easing: Easing.inOut(Easing.ease) }),
        withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      true
    );

    orbOneY.value = withRepeat(
      withSequence(
        withTiming(18, { duration: 4200, easing: Easing.inOut(Easing.sin) }),
        withTiming(-12, { duration: 4200, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      true
    );

    orbTwoY.value = withRepeat(
      withSequence(
        withTiming(-16, { duration: 3600, easing: Easing.inOut(Easing.sin) }),
        withTiming(14, { duration: 3600, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      true
    );
  }, []);

  useEffect(() => {
    let mounted = true;
    const syncLocal = () => {
      if (!mounted) return;
      setIsRegistered(subscriptionService.isDeviceRegistered());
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

    subscriptionService.ensureInitialized().then(() => {
      if (!mounted) return;
      syncLocal();
      setInitialized(true);
      subscriptionService.registerOrTouchDeviceLaunch().then(syncLocal).catch(() => {});
      syncRemote();
    });

    const unsub = subscriptionService.subscribe(syncLocal);
    const localTimer = setInterval(syncLocal, 5000);
    const remoteTimer = setInterval(syncRemote, 30000);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        syncRemote();
      }
    });

    return () => {
      mounted = false;
      unsub();
      clearInterval(localTimer);
      clearInterval(remoteTimer);
      appStateSub.remove();
    };
  }, []);

  const heroFloatStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: floatY.value }],
  }));

  const pulseRingStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
  }));

  const orbOneStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: orbOneY.value }],
  }));

  const orbTwoStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: orbTwoY.value }],
  }));

  const handleSubscribePress = useCallback(async () => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
    router.push('/settings/subscription' as any);
  }, []);

  if (Platform.OS === 'ios' || !ready || !initialized) return null;

  // Do not show "Free Trial Ended" before the user completes the initial registration wizard
  const isOnSubscriptionScreen = pathname === '/settings/subscription';
  const visible = isBlocked || (isRegistered && !hasAccess && !isOnSubscriptionScreen);

  if (!visible) return null;

  const activeAccent = isBlocked ? '#FF453A' : theme.primary || '#FFB800';
  const orbitIcons: {
    name: keyof typeof Ionicons.glyphMap;
    color: string;
    top?: number;
    bottom?: number;
    left?: number;
    right?: number;
  }[] = isBlocked
    ? [
        { name: 'shield-outline', color: '#FF453A', top: 6, right: 10 },
        { name: 'alert-circle', color: '#FB7185', bottom: 12, left: 6 },
      ]
    : [
        { name: 'diamond', color: '#FFB800', top: 4, right: 10 },
        { name: 'film', color: '#38BDF8', bottom: 12, left: 6 },
        { name: 'sparkles', color: '#34D399', top: 18, left: 2 },
      ];

  return (
    <Modal
      visible={visible}
      transparent={false}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {}}
    >
      <View style={styles.root}>
        <LinearGradient
          colors={['#07070B', '#0D0E18', '#09090E']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />

        {/* Ambient floating glow orbs */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.glowOrbOne,
            { backgroundColor: `${activeAccent}22` },
            orbOneStyle,
          ]}
        />
        <Animated.View
          pointerEvents="none"
          style={[
            styles.glowOrbTwo,
            { backgroundColor: `${isBlocked ? '#FF453A' : '#38BDF8'}16` },
            orbTwoStyle,
          ]}
        />

        {/* Top Bar matching RegistrationWizardModal */}
        <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 16) + 8 }]}>
          <View style={styles.brandRow}>
            <View
              style={[
                styles.brandIconWrap,
                {
                  backgroundColor: `${activeAccent}22`,
                  borderColor: `${activeAccent}55`,
                },
              ]}
            >
              <Ionicons name="play" size={14} color={activeAccent} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 }}>
              <Text style={styles.brandText}>Vplex</Text>
              <Text style={styles.brandSubText}>by Viki</Text>
            </View>
          </View>

          <View
            style={[
              styles.statusPill,
              {
                backgroundColor: `${activeAccent}18`,
                borderColor: `${activeAccent}44`,
              },
            ]}
          >
            <View style={[styles.statusDot, { backgroundColor: activeAccent }]} />
            <Text style={[styles.statusPillText, { color: activeAccent }]}>
              {isBlocked ? 'BLOCKED' : 'TRIAL ENDED'}
            </Text>
          </View>
        </View>

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 20) + 16 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <Animated.View entering={FadeInDown.duration(340)} style={styles.contentWrap}>
            {/* Hero Animated Icon Stage */}
            <View style={styles.heroStage}>
              <Animated.View
                style={[
                  styles.pulseOuterRing,
                  { borderColor: `${activeAccent}26` },
                  pulseRingStyle,
                ]}
              />
              <View
                style={[
                  styles.pulseInnerRing,
                  {
                    borderColor: `${activeAccent}50`,
                    backgroundColor: `${activeAccent}12`,
                  },
                ]}
              />

              <Animated.View style={[styles.heroIconBox, heroFloatStyle]}>
                <LinearGradient
                  colors={[`${activeAccent}38`, `${activeAccent}14`]}
                  style={[styles.heroIconGradient, { borderColor: `${activeAccent}70` }]}
                >
                  <Ionicons
                    name={isBlocked ? 'ban' : 'lock-closed'}
                    size={44}
                    color={activeAccent}
                  />
                </LinearGradient>
              </Animated.View>

              {orbitIcons.map((orb, idx) => (
                <Animated.View
                  key={orb.name}
                  entering={ZoomIn.delay(140 + idx * 90).duration(350)}
                  style={[
                    styles.orbitBadge,
                    {
                      top: orb.top,
                      bottom: orb.bottom,
                      left: orb.left,
                      right: orb.right,
                      borderColor: `${orb.color}55`,
                    },
                  ]}
                >
                  <Ionicons name={orb.name} size={16} color={orb.color} />
                </Animated.View>
              ))}
            </View>

            {/* Badge */}
            <View
              style={[
                styles.pillBadge,
                {
                  backgroundColor: `${activeAccent}18`,
                  borderColor: `${activeAccent}44`,
                },
              ]}
            >
              <Ionicons
                name={isBlocked ? 'alert-circle' : 'sparkles'}
                size={13}
                color={activeAccent}
              />
              <Text style={[styles.pillBadgeText, { color: activeAccent }]}>
                {isBlocked ? 'ACCESS RESTRICTED' : 'UPGRADE TO PRO'}
              </Text>
            </View>

            {isBlocked ? (
              <>
                <Text style={styles.title}>Device Deactivated</Text>
                <Text style={styles.subtitle}>
                  This device has been blocked by an administrator. You cannot access the app while
                  your device is deactivated.
                </Text>

                <Animated.View
                  entering={FadeInUp.delay(120).duration(360)}
                  style={[styles.blockedCard, { borderColor: 'rgba(255, 69, 58, 0.35)' }]}
                >
                  <Ionicons name="information-circle-outline" size={20} color="#FCA5A5" />
                  <Text style={styles.blockedCardText}>
                    If you believe this is a mistake, please reach out to the administrator with your
                    registered email ID.
                  </Text>
                </Animated.View>
              </>
            ) : (
              <>
                <Text style={styles.title}>Free Trial Ended</Text>
                <Text style={styles.subtitle}>
                  Your free trial has expired. Subscribe to the Monthly Plan for just{' '}
                  <Text style={styles.priceHighlight}>
                    {'\u20B9'}
                    {monthlyPrice}/month
                  </Text>{' '}
                  to continue streaming & downloading offline.
                </Text>

                {/* Staggered Feature Cards */}
                <View style={styles.featureList}>
                  {UNLOCK_FEATURES.map((feat, idx) => (
                    <Animated.View
                      key={feat.title}
                      entering={FadeInUp.delay(100 + idx * 90).duration(360)}
                      style={styles.featureCard}
                    >
                      <View
                        style={[
                          styles.featureIconWrap,
                          {
                            backgroundColor: `${feat.color}1C`,
                            borderColor: `${feat.color}40`,
                          },
                        ]}
                      >
                        <Ionicons name={feat.icon} size={20} color={feat.color} />
                      </View>
                      <View style={styles.featureTextWrap}>
                        <Text style={styles.featureTitle}>{feat.title}</Text>
                        <Text style={styles.featureDesc}>{feat.desc}</Text>
                      </View>
                      <Ionicons
                        name="checkmark-circle"
                        size={18}
                        color={`${feat.color}CC`}
                      />
                    </Animated.View>
                  ))}
                </View>
              </>
            )}

            <Text style={styles.versionLabel}>
              Vplex v{Constants.expoConfig?.version || '1.0.0'}
            </Text>
          </Animated.View>
        </ScrollView>

        {/* Bottom Action Footer */}
        {!isBlocked && (
          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 24) + 24 }]}>
            <Pressable
              onPress={handleSubscribePress}
              style={({ pressed }) => [
                styles.primaryBtnWrap,
                pressed && { transform: [{ scale: 0.97 }] },
              ]}
            >
              <LinearGradient
                colors={[activeAccent, '#FF8A00']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.primaryBtn}
              >
                <Ionicons name="diamond-outline" size={18} color="#09090B" />
                <Text style={styles.primaryBtnText}>
                  Subscribe Now {'\u2022'} {'\u20B9'}
                  {monthlyPrice}/mo
                </Text>
                <Ionicons name="arrow-forward" size={18} color="#09090B" />
              </LinearGradient>
            </Pressable>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#07070B',
  },
  glowOrbOne: {
    position: 'absolute',
    top: -60,
    right: -70,
    width: 260,
    height: 260,
    borderRadius: 130,
  },
  glowOrbTwo: {
    position: 'absolute',
    bottom: 60,
    left: -90,
    width: 240,
    height: 240,
    borderRadius: 120,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingBottom: 8,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  brandSubText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#9CA3AF',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 5,
    paddingHorizontal: 11,
    borderRadius: 16,
    borderWidth: 1,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: 12,
  },
  contentWrap: {
    alignItems: 'center',
    width: '100%',
    maxWidth: Math.min(SCREEN_WIDTH - 44, 440),
    alignSelf: 'center',
  },
  heroStage: {
    width: 152,
    height: 152,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  pulseOuterRing: {
    position: 'absolute',
    width: 136,
    height: 136,
    borderRadius: 68,
    borderWidth: 1.5,
  },
  pulseInnerRing: {
    position: 'absolute',
    width: 108,
    height: 108,
    borderRadius: 54,
    borderWidth: 1,
  },
  heroIconBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroIconGradient: {
    width: 84,
    height: 84,
    borderRadius: 26,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbitBadge: {
    position: 'absolute',
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: '#12131E',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 5,
  },
  pillBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 12,
  },
  pillBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
  },
  title: {
    fontSize: 27,
    fontWeight: '800',
    color: '#FFFFFF',
    textAlign: 'center',
    lineHeight: 33,
    letterSpacing: -0.4,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: '#9CA3AF',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
    paddingHorizontal: 8,
  },
  priceHighlight: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  featureList: {
    width: '100%',
    gap: 10,
  },
  featureCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
    borderRadius: 18,
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  featureIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTextWrap: {
    flex: 1,
  },
  featureTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 2,
  },
  featureDesc: {
    fontSize: 12.5,
    color: '#9CA3AF',
    lineHeight: 17,
  },
  blockedCard: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255, 69, 58, 0.1)',
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
  },
  blockedCardText: {
    flex: 1,
    fontSize: 13,
    color: '#FCA5A5',
    lineHeight: 19,
    fontWeight: '500',
  },
  versionLabel: {
    marginTop: 18,
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(156, 163, 175, 0.75)',
    letterSpacing: 0.4,
  },
  footer: {
    paddingHorizontal: 22,
    paddingTop: 10,
  },
  primaryBtnWrap: {
    width: '100%',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 50,
    width: '100%',
    borderRadius: 16,
    paddingHorizontal: 20,
  },
  primaryBtnText: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#09090B',
    letterSpacing: 0.2,
  },
});
