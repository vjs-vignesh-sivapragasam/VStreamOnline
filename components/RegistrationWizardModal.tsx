import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  ZoomIn,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components/Themed';
import { useTheme } from '@/contexts/ThemeContext';
import { subscriptionService } from '@/services/SubscriptionService';
import { isHapticsSupported } from '@/utils/platform';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface FeatureSlide {
  id: string;
  badge: string;
  badgeIcon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  heroIcon: keyof typeof Ionicons.glyphMap;
  orbitIcons: {
    name: keyof typeof Ionicons.glyphMap;
    color: string;
    top?: number;
    bottom?: number;
    left?: number;
    right?: number;
  }[];
  accentColor: string;
  features: {
    icon: keyof typeof Ionicons.glyphMap;
    title: string;
    desc: string;
    color: string;
  }[];
}

const FEATURE_SLIDES: FeatureSlide[] = [
  {
    id: 'cinema',
    badge: 'CINEMA ENGINE',
    badgeIcon: 'sparkles',
    title: 'Stream Movies &\nSeries Effortlessly',
    subtitle:
      'Discover trending blockbusters, regional hits, and binge-worthy series in crisp HD & 4K.',
    heroIcon: 'film',
    accentColor: '#FFB800',
    orbitIcons: [
      { name: 'play-circle', color: '#FF6B6B', top: 4, right: 10 },
      { name: 'star', color: '#FFD93D', bottom: 12, left: 6 },
      { name: 'videocam', color: '#4ECDC4', top: 18, left: 2 },
    ],
    features: [
      {
        icon: 'flash',
        title: 'Instant Smart Playback',
        desc: 'Zero-clutter streaming with adaptive buffering',
        color: '#FFB800',
      },
      {
        icon: 'globe-outline',
        title: 'Multi-Language Catalog',
        desc: 'Tamil, English, Malayalam, Hindi, Telugu & Kannada',
        color: '#38BDF8',
      },
      {
        icon: 'chatbubble-ellipses-outline',
        title: 'Auto Subtitles & Audio',
        desc: 'OpenSubtitles & multi-track audio built right in',
        color: '#A78BFA',
      },
    ],
  },
  {
    id: 'media',
    badge: 'ALL-IN-ONE MEDIA',
    badgeIcon: 'musical-notes',
    title: 'YouTube, Music &\nOffline Downloads',
    subtitle:
      'Watch YouTube ad-free, listen in the background, and save videos for offline viewing.',
    heroIcon: 'cloud-download',
    accentColor: '#38BDF8',
    orbitIcons: [
      { name: 'logo-youtube', color: '#FF453A', top: 6, left: 8 },
      { name: 'headset', color: '#34D399', bottom: 8, right: 8 },
      { name: 'albums', color: '#F472B6', top: 22, right: 2 },
    ],
    features: [
      {
        icon: 'logo-youtube',
        title: 'Integrated YouTube',
        desc: 'Search, stream & pick your preferred video quality',
        color: '#FF453A',
      },
      {
        icon: 'download-outline',
        title: 'Offline Library',
        desc: 'Download movies & clips to watch without internet',
        color: '#34D399',
      },
      {
        icon: 'headset-outline',
        title: 'Background Music Mode',
        desc: 'Keep audio playing smoothly while multitasking',
        color: '#F472B6',
      },
    ],
  },
  {
    id: 'addons',
    badge: 'POWERFUL & CUSTOM',
    badgeIcon: 'hardware-chip',
    title: 'Addons, Themes &\nNative Android Speed',
    subtitle:
      'Pre-loaded with top Stremio addons, dynamic glass themes, and hardware-accelerated players.',
    heroIcon: 'extension-puzzle',
    accentColor: '#A78BFA',
    orbitIcons: [
      { name: 'color-palette', color: '#FFB800', top: 4, right: 8 },
      { name: 'shield-checkmark', color: '#34D399', bottom: 10, left: 8 },
      { name: 'rocket', color: '#FB7185', bottom: 20, right: 0 },
    ],
    features: [
      {
        icon: 'layers-outline',
        title: 'Stremio Addon Support',
        desc: 'Cinemeta, Torrentio & MediaFusion ready out of the box',
        color: '#A78BFA',
      },
      {
        icon: 'color-palette-outline',
        title: 'Stunning Cinema Themes',
        desc: 'Personalize accent glows and dark glass aesthetics',
        color: '#FFB800',
      },
      {
        icon: 'phone-portrait-outline',
        title: 'Built for Android',
        desc: 'Native VLC & ExoPlayer support for smooth 60fps',
        color: '#34D399',
      },
    ],
  },
];

const TOTAL_STEPS = FEATURE_SLIDES.length + 1; // 3 feature steps + 1 registration step

function StepDot({ active, completed, color }: { active: boolean; completed: boolean; color: string }) {
  const animStyle = useAnimatedStyle(() => ({
    width: withSpring(active ? 28 : 8, { damping: 16, stiffness: 180 }),
    backgroundColor: active
      ? color
      : completed
        ? 'rgba(255, 255, 255, 0.55)'
        : 'rgba(255, 255, 255, 0.2)',
  }));

  return <Animated.View style={[styles.dot, animStyle]} />;
}

export function RegistrationWizardModal({ ready = true }: { ready?: boolean }) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();

  const [initialized, setInitialized] = useState(false);
  const [registered, setRegistered] = useState(() => subscriptionService.isDeviceRegistered());
  const [step, setStep] = useState(0);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [successDone, setSuccessDone] = useState(false);
  const successDoneRef = useRef(false);

  // Ambient floating animations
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
    subscriptionService.ensureInitialized().then(() => {
      if (!mounted) return;
      setRegistered(subscriptionService.isDeviceRegistered());
      setInitialized(true);
    });

    const unsub = subscriptionService.subscribe(() => {
      if (mounted && !successDoneRef.current) {
        setRegistered(subscriptionService.isDeviceRegistered());
      }
    });

    return () => {
      mounted = false;
      unsub();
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

  const triggerHaptic = useCallback(async (type: 'light' | 'medium' | 'success' | 'error') => {
    if (!(await isHapticsSupported())) return;
    if (type === 'success') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else if (type === 'error') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } else if (type === 'medium') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  }, []);

  const handleNext = useCallback(() => {
    triggerHaptic('light');
    setErrorText(null);
    setStep((prev) => Math.min(prev + 1, TOTAL_STEPS - 1));
  }, [triggerHaptic]);

  const handleBack = useCallback(() => {
    triggerHaptic('light');
    setErrorText(null);
    setStep((prev) => Math.max(prev - 1, 0));
  }, [triggerHaptic]);

  const handleSkipToForm = useCallback(() => {
    triggerHaptic('light');
    setErrorText(null);
    setStep(TOTAL_STEPS - 1);
  }, [triggerHaptic]);

  const swipeRef = useRef({ step, submitting, successDone, handleNext, handleBack });
  swipeRef.current = { step, submitting, successDone, handleNext, handleBack };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => {
          const { submitting: isSub, successDone: isDone } = swipeRef.current;
          return !isSub && !isDone;
        },
        onMoveShouldSetPanResponder: (_, gestureState) => {
          const { submitting: isSub, successDone: isDone } = swipeRef.current;
          if (isSub || isDone) return false;
          return (
            Math.abs(gestureState.dx) > 12 &&
            Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.2
          );
        },
        onMoveShouldSetPanResponderCapture: (_, gestureState) => {
          const { submitting: isSub, successDone: isDone } = swipeRef.current;
          if (isSub || isDone) return false;
          return (
            Math.abs(gestureState.dx) > 15 &&
            Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.2
          );
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_, gestureState) => {
          const {
            step: curStep,
            submitting: isSub,
            successDone: isDone,
            handleNext: goNext,
            handleBack: goBack,
          } = swipeRef.current;
          if (isSub || isDone) return;

          if ((gestureState.dx < -35 || gestureState.vx < -0.3) && curStep < TOTAL_STEPS - 1) {
            goNext();
          } else if ((gestureState.dx > 35 || gestureState.vx > 0.3) && curStep > 0) {
            goBack();
          }
        },
      }),
    []
  );

  const handleRegister = useCallback(async () => {
    const cleanUser = username.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanUser.length < 2) {
      setErrorText('Please enter a username (at least 2 characters).');
      triggerHaptic('error');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorText('Please enter a valid email address.');
      triggerHaptic('error');
      return;
    }

    setErrorText(null);
    setSubmitting(true);
    triggerHaptic('medium');

    const res = await subscriptionService.registerDeviceWithUser(cleanUser, cleanEmail);
    setSubmitting(false);

    if (!res.ok) {
      setErrorText(res.error || 'Registration failed. Please try again.');
      triggerHaptic('error');
      return;
    }

    triggerHaptic('success');
    successDoneRef.current = true;
    setSuccessDone(true);
  }, [username, email, triggerHaptic]);

  const handleFinishWelcome = useCallback(() => {
    triggerHaptic('light');
    setRegistered(true);
  }, [triggerHaptic]);

  const activeAccent = useMemo(() => {
    if (step < FEATURE_SLIDES.length) {
      return FEATURE_SLIDES[step].accentColor;
    }
    return theme.primary || '#FFB800';
  }, [step, theme.primary]);

  // Android first-time installation only
  if (Platform.OS !== 'android' || !ready || !initialized || registered || subscriptionService.isBlocked()) {
    return null;
  }

  const isFormStep = step === TOTAL_STEPS - 1;
  const currentSlide = !isFormStep ? FEATURE_SLIDES[step] : null;

  return (
    <Modal
      visible
      transparent={false}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (step > 0 && !submitting && !successDone) {
          handleBack();
        }
      }}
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
            { backgroundColor: `${theme.primary || '#FFB800'}18` },
            orbTwoStyle,
          ]}
        />

        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior="padding"
        >
          {/* Top Bar */}
          <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 16) + 8 }]}>
            <View style={styles.brandRow}>
              <View style={[styles.brandIconWrap, { backgroundColor: `${activeAccent}22`, borderColor: `${activeAccent}55` }]}>
                <Ionicons name="play" size={14} color={activeAccent} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 }}>
                <Text style={styles.brandText}>Vplex</Text>
                <Text style={styles.brandSubText}>by Viki</Text>
              </View>
            </View>

            {!isFormStep && !successDone && (
              <TouchableOpacity
                onPress={handleSkipToForm}
                style={styles.skipBtn}
                activeOpacity={0.75}
              >
                <Text style={styles.skipText}>Skip</Text>
                <Ionicons name="chevron-forward" size={14} color="#9CA3AF" />
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.contentStage} {...panResponder.panHandlers}>
            <ScrollView
              style={styles.contentScroll}
              contentContainerStyle={styles.contentScrollInner}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              bounces={false}
            >
            {successDone ? (
              <Animated.View
                entering={ZoomIn.duration(420)}
                style={styles.successContainer}
              >
                {/* Hero Logo Stage */}
                <View style={styles.welcomeHeroStage}>
                  <Animated.View
                    style={[
                      styles.pulseOuterRing,
                      { width: 132, height: 132, borderRadius: 66, borderColor: `${activeAccent}30` },
                      pulseRingStyle,
                    ]}
                  />
                  <View
                    style={[
                      styles.pulseInnerRing,
                      {
                        width: 108,
                        height: 108,
                        borderRadius: 54,
                        borderColor: `${activeAccent}55`,
                        backgroundColor: `${activeAccent}14`,
                      },
                    ]}
                  />
                  <Animated.View style={heroFloatStyle}>
                    <LinearGradient
                      colors={[`${activeAccent}45`, `${activeAccent}15`]}
                      style={styles.welcomeLogoCircle}
                    >
                      <Image
                        source={require('../assets/images/icon.png')}
                        style={styles.welcomeLogoImage}
                        resizeMode="cover"
                      />
                    </LinearGradient>
                    <View style={styles.welcomeVerifiedBadge}>
                      <Ionicons name="checkmark" size={14} color="#09090B" />
                    </View>
                  </Animated.View>

                  <View style={[styles.orbitBadge, { top: 4, right: 8, borderColor: '#34D39955' }]}>
                    <Ionicons name="sparkles" size={14} color="#34D399" />
                  </View>
                  <View style={[styles.orbitBadge, { bottom: 10, left: 6, borderColor: `${activeAccent}55` }]}>
                    <Ionicons name="film" size={14} color={activeAccent} />
                  </View>
                  <View style={[styles.orbitBadge, { top: 18, left: 2, borderColor: '#38BDF855' }]}>
                    <Ionicons name="play-circle" size={14} color="#38BDF8" />
                  </View>
                </View>

                {/* Activation Pill */}
                <Animated.View
                  entering={FadeInDown.delay(120).duration(340)}
                  style={[
                    styles.pillBadge,
                    {
                      backgroundColor: 'rgba(52, 211, 153, 0.14)',
                      borderColor: 'rgba(52, 211, 153, 0.45)',
                    },
                  ]}
                >
                  <Ionicons name="checkmark-circle" size={14} color="#34D399" />
                  <Text style={[styles.pillBadgeText, { color: '#34D399' }]}>
                    REGISTRATION COMPLETE
                  </Text>
                </Animated.View>

                {/* Welcome Heading with Vplex Logo Badge */}
                <Animated.View entering={FadeInDown.delay(200).duration(360)} style={styles.welcomeTitleWrap}>
                  <Text style={styles.successTitle}>
                    Welcome, <Text style={{ color: activeAccent }}>{username.trim()}</Text>
                  </Text>
                  <View style={styles.welcomeBrandLine}>
                    <Text style={styles.welcomeToText}>to </Text>
                    <View style={[styles.welcomeBrandPill, { borderColor: `${activeAccent}55`, backgroundColor: `${activeAccent}18` }]}>
                      <Image
                        source={require('../assets/images/icon.png')}
                        style={styles.welcomeMiniLogo}
                        resizeMode="cover"
                      />
                      <Text style={[styles.welcomeBrandName, { color: '#FFFFFF' }]}>Vplex</Text>
                    </View>
                  </View>
                </Animated.View>

                <Animated.Text entering={FadeInDown.delay(280).duration(360)} style={styles.successSubtitle}>
                  Your personal cinema hub is ready! Enjoy unlimited 4K streams, curated addons, YouTube & offline downloads.
                </Animated.Text>

                {/* Welcome Highlights */}
                <View style={styles.welcomeCardsList}>
                  {[
                    {
                      icon: 'person-circle-outline' as const,
                      title: `Profile Ready for ${username.trim()}`,
                      desc: 'Personalized watch history & recommendations synced',
                      color: activeAccent,
                    },
                    {
                      icon: 'gift-outline' as const,
                      title: 'Free Trial Activated',
                      desc: 'Full access unlocked on this device right away',
                      color: '#34D399',
                    },
                    {
                      icon: 'rocket-outline' as const,
                      title: 'Hardware-Accelerated Player',
                      desc: 'Smooth HD & 4K playback with subtitles & multi-audio',
                      color: '#38BDF8',
                    },
                  ].map((item, idx) => (
                    <Animated.View
                      key={item.title}
                      entering={FadeInUp.delay(340 + idx * 90).duration(340)}
                      style={styles.featureCard}
                    >
                      <View
                        style={[
                          styles.featureIconWrap,
                          {
                            backgroundColor: `${item.color}1C`,
                            borderColor: `${item.color}40`,
                          },
                        ]}
                      >
                        <Ionicons name={item.icon} size={20} color={item.color} />
                      </View>
                      <View style={styles.featureTextWrap}>
                        <Text style={styles.featureTitle}>{item.title}</Text>
                        <Text style={styles.featureDesc}>{item.desc}</Text>
                      </View>
                      <Ionicons name="checkmark-circle" size={18} color={`${item.color}CC`} />
                    </Animated.View>
                  ))}
                </View>

                {/* Start Streaming CTA */}
                <Animated.View entering={FadeInUp.delay(620).duration(360)} style={styles.welcomeCtaWrap}>
                  <Pressable
                    onPress={handleFinishWelcome}
                    style={({ pressed }) => [
                      styles.welcomeCtaPressable,
                      pressed && { transform: [{ scale: 0.97 }] },
                    ]}
                  >
                    <LinearGradient
                      colors={[activeAccent, '#FF8A00']}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={styles.primaryBtn}
                    >
                      <Ionicons name="play" size={18} color="#09090B" />
                      <Text style={styles.primaryBtnText}>Start Streaming</Text>
                      <Ionicons name="arrow-forward" size={18} color="#09090B" />
                    </LinearGradient>
                  </Pressable>
                </Animated.View>
              </Animated.View>
            ) : currentSlide ? (
              <View key={currentSlide.id} style={styles.slideWrap}>
                {/* Hero Animated Icon Stage */}
                <View style={styles.heroStage}>
                  <Animated.View
                    style={[
                      styles.pulseOuterRing,
                      { borderColor: `${currentSlide.accentColor}26` },
                      pulseRingStyle,
                    ]}
                  />
                  <View
                    style={[
                      styles.pulseInnerRing,
                      {
                        borderColor: `${currentSlide.accentColor}50`,
                        backgroundColor: `${currentSlide.accentColor}12`,
                      },
                    ]}
                  />

                  <Animated.View style={[styles.heroIconBox, heroFloatStyle]}>
                    <LinearGradient
                      colors={[`${currentSlide.accentColor}38`, `${currentSlide.accentColor}14`]}
                      style={[styles.heroIconGradient, { borderColor: `${currentSlide.accentColor}70` }]}
                    >
                      <Ionicons
                        name={currentSlide.heroIcon}
                        size={38}
                        color={currentSlide.accentColor}
                      />
                    </LinearGradient>
                  </Animated.View>

                  {currentSlide.orbitIcons.map((orb, idx) => (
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
                      backgroundColor: `${currentSlide.accentColor}18`,
                      borderColor: `${currentSlide.accentColor}44`,
                    },
                  ]}
                >
                  <Ionicons name={currentSlide.badgeIcon} size={13} color={currentSlide.accentColor} />
                  <Text style={[styles.pillBadgeText, { color: currentSlide.accentColor }]}>
                    {currentSlide.badge}
                  </Text>
                </View>

                {/* Title & Subtitle */}
                <Text style={styles.slideTitle}>{currentSlide.title}</Text>
                <Text style={styles.slideSubtitle}>{currentSlide.subtitle}</Text>

                {/* Feature Cards */}
                <View style={styles.featureList}>
                  {currentSlide.features.map((feat, idx) => (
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
              </View>
            ) : (
              /* Step 4: Device Registration Form */
              <View key="register-form" style={styles.slideWrap}>
                <View style={styles.formHeroStage}>
                  <Animated.View
                    style={[
                      styles.pulseOuterRing,
                      { width: 92, height: 92, borderRadius: 46, borderColor: `${activeAccent}28` },
                      pulseRingStyle,
                    ]}
                  />
                  <Animated.View style={heroFloatStyle}>
                    <LinearGradient
                      colors={[`${activeAccent}38`, `${activeAccent}15`]}
                      style={[
                        styles.formHeroCircle,
                        { borderColor: `${activeAccent}75` },
                      ]}
                    >
                      <Image
                        source={require('../assets/images/icon.png')}
                        style={styles.formHeroLogo}
                        resizeMode="cover"
                      />
                    </LinearGradient>
                  </Animated.View>
                </View>

                <View
                  style={[
                    styles.pillBadge,
                    {
                      backgroundColor: 'rgba(52, 211, 153, 0.14)',
                      borderColor: 'rgba(52, 211, 153, 0.4)',
                    },
                  ]}
                >
                  <Ionicons name="sparkles" size={13} color="#34D399" />
                  <Text style={[styles.pillBadgeText, { color: '#34D399' }]}>
                    CREATE YOUR PROFILE
                  </Text>
                </View>

                <Text style={styles.slideTitle}>Register Your Device</Text>
                <Text style={styles.slideSubtitle}>
                  Enter your name and email to personalize your home screen and register this device.
                </Text>

                {/* Form Inputs */}
                <Animated.View entering={FadeInDown.delay(90).duration(320)} style={styles.formCard}>
                  <Text style={styles.inputLabel}>USERNAME</Text>
                  <View style={styles.inputWrap}>
                    <Ionicons name="person-outline" size={19} color={activeAccent} style={styles.inputIcon} />
                    <TextInput
                      value={username}
                      onChangeText={(t) => {
                        setUsername(t);
                        if (errorText) setErrorText(null);
                      }}
                      placeholder="e.g. Vignesh"
                      placeholderTextColor="#6B7280"
                      style={styles.textInput}
                      autoCapitalize="words"
                      autoCorrect={false}
                      returnKeyType="next"
                      editable={!submitting}
                    />
                    {username.length > 0 && (
                      <TouchableOpacity onPress={() => setUsername('')} hitSlop={8}>
                        <Ionicons name="close-circle" size={18} color="#6B7280" />
                      </TouchableOpacity>
                    )}
                  </View>

                  <Text style={[styles.inputLabel, { marginTop: 14 }]}>EMAIL ID</Text>
                  <View style={styles.inputWrap}>
                    <Ionicons name="mail-outline" size={19} color={activeAccent} style={styles.inputIcon} />
                    <TextInput
                      value={email}
                      onChangeText={(t) => {
                        setEmail(t);
                        if (errorText) setErrorText(null);
                      }}
                      placeholder="e.g. you@example.com"
                      placeholderTextColor="#6B7280"
                      style={styles.textInput}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      returnKeyType="done"
                      onSubmitEditing={handleRegister}
                      editable={!submitting}
                    />
                    {email.length > 0 && (
                      <TouchableOpacity onPress={() => setEmail('')} hitSlop={8}>
                        <Ionicons name="close-circle" size={18} color="#6B7280" />
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* Free Trial Notice */}
                  <View style={styles.noPaymentBanner}>
                    <Ionicons name="gift-outline" size={16} color="#34D399" />
                    <Text style={styles.noPaymentText}>
                      Enjoy your free trial now!
                    </Text>
                  </View>

                  {errorText && (
                    <Animated.View entering={FadeIn.duration(200)} style={styles.errorBanner}>
                      <Ionicons name="alert-circle" size={16} color="#FF453A" />
                      <Text style={styles.errorBannerText}>{errorText}</Text>
                    </Animated.View>
                  )}
                </Animated.View>

                <Text style={styles.versionLabel}>
                  Vplex v{Constants.expoConfig?.version || '1.0.0'}
                </Text>
              </View>
            )}
            </ScrollView>
          </View>

          {/* Bottom Navigation Footer */}
          {!successDone && (
            <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) + 18 }]}>
              {/* Progress Dots */}
              <View style={styles.dotsRow}>
                {Array.from({ length: TOTAL_STEPS }).map((_, idx) => (
                  <StepDot
                    key={idx}
                    active={idx === step}
                    completed={idx < step}
                    color={activeAccent}
                  />
                ))}
              </View>

              <View style={styles.footerButtonsRow}>
                {step > 0 && (
                  <TouchableOpacity
                    onPress={handleBack}
                    disabled={submitting}
                    style={styles.backBtn}
                    activeOpacity={0.75}
                  >
                    <Ionicons name="arrow-back" size={18} color="#E5E7EB" />
                    <Text style={styles.backBtnText}>Back</Text>
                  </TouchableOpacity>
                )}

                {!isFormStep ? (
                  <Pressable
                    onPress={handleNext}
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
                      <Text style={styles.primaryBtnText}>Next</Text>
                      <Ionicons name="arrow-forward" size={18} color="#09090B" />
                    </LinearGradient>
                  </Pressable>
                ) : (
                  <Pressable
                    onPress={handleRegister}
                    disabled={submitting}
                    style={({ pressed }) => [
                      styles.primaryBtnWrap,
                      pressed && !submitting && { transform: [{ scale: 0.97 }] },
                      submitting && { opacity: 0.8 },
                    ]}
                  >
                    <LinearGradient
                      colors={[activeAccent, '#FF8A00']}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={styles.primaryBtn}
                    >
                      {submitting ? (
                        <ActivityIndicator size="small" color="#09090B" />
                      ) : (
                        <>
                          <Ionicons name="rocket-outline" size={18} color="#09090B" />
                          <Text style={styles.primaryBtnText} numberOfLines={1}>
                            Register Device
                          </Text>
                        </>
                      )}
                    </LinearGradient>
                  </Pressable>
                )}
              </View>
            </View>
          )}
        </KeyboardAvoidingView>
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
  skipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  skipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#D1D5DB',
  },
  contentStage: {
    flex: 1,
    width: '100%',
  },
  contentScroll: {
    flex: 1,
    width: '100%',
  },
  contentScrollInner: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingVertical: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  slideWrap: {
    alignItems: 'center',
    width: '100%',
    maxWidth: Math.min(SCREEN_WIDTH - 44, 440),
    alignSelf: 'center',
  },
  heroStage: {
    width: 124,
    height: 124,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  formHeroStage: {
    width: 96,
    height: 96,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  pulseOuterRing: {
    position: 'absolute',
    width: 114,
    height: 114,
    borderRadius: 57,
    borderWidth: 1.5,
  },
  pulseInnerRing: {
    position: 'absolute',
    width: 90,
    height: 90,
    borderRadius: 45,
    borderWidth: 1,
  },
  heroIconBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroIconGradient: {
    width: 72,
    height: 72,
    borderRadius: 22,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formHeroCircle: {
    width: 68,
    height: 68,
    borderRadius: 22,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  formHeroLogo: {
    width: '100%',
    height: '100%',
    borderRadius: 20,
  },
  versionLabel: {
    marginTop: 10,
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(156, 163, 175, 0.75)',
    letterSpacing: 0.4,
  },
  orbitBadge: {
    position: 'absolute',
    width: 32,
    height: 32,
    borderRadius: 11,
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
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 8,
  },
  pillBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
  },
  slideTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#FFFFFF',
    textAlign: 'center',
    lineHeight: 30,
    letterSpacing: -0.4,
    marginBottom: 6,
  },
  slideSubtitle: {
    fontSize: 13.5,
    color: '#9CA3AF',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 14,
    paddingHorizontal: 8,
  },
  featureList: {
    width: '100%',
    gap: 8,
  },
  featureCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 13,
  },
  featureIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTextWrap: {
    flex: 1,
  },
  featureTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 1,
  },
  featureDesc: {
    fontSize: 12,
    color: '#9CA3AF',
    lineHeight: 16,
  },
  formCard: {
    width: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.045)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 20,
    padding: 15,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#9CA3AF',
    letterSpacing: 0.9,
    marginBottom: 6,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(10, 10, 16, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 13,
    paddingHorizontal: 12,
    height: 46,
  },
  inputIcon: {
    marginRight: 10,
  },
  textInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '600',
    paddingVertical: 0,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  noPaymentBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    backgroundColor: 'rgba(52, 211, 153, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.25)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  noPaymentText: {
    flex: 1,
    fontSize: 12,
    color: '#A7F3D0',
    lineHeight: 17,
    fontWeight: '500',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    backgroundColor: 'rgba(255, 69, 58, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 69, 58, 0.35)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12.5,
    color: '#FCA5A5',
    fontWeight: '600',
  },
  footer: {
    paddingHorizontal: 22,
    paddingTop: 10,
    gap: 14,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dot: {
    height: 8,
    borderRadius: 4,
  },
  footerButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 50,
    paddingHorizontal: 18,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  backBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#E5E7EB',
  },
  primaryBtnWrap: {
    flex: 1,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 50,
    width: '100%',
    borderRadius: 16,
    paddingHorizontal: 14,
  },
  primaryBtnText: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#09090B',
    letterSpacing: 0.2,
  },
  successContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    width: '100%',
  },
  welcomeHeroStage: {
    width: 148,
    height: 148,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  welcomeLogoCircle: {
    width: 84,
    height: 84,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 184, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  welcomeLogoImage: {
    width: 72,
    height: 72,
    borderRadius: 18,
  },
  welcomeVerifiedBadge: {
    position: 'absolute',
    bottom: -4,
    right: -4,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#34D399',
    borderWidth: 2,
    borderColor: '#07070B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  welcomeTitleWrap: {
    alignItems: 'center',
    marginBottom: 10,
  },
  successTitle: {
    fontSize: 27,
    fontWeight: '800',
    color: '#FFFFFF',
    textAlign: 'center',
    marginBottom: 6,
  },
  welcomeBrandLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  welcomeToText: {
    fontSize: 21,
    fontWeight: '700',
    color: '#E5E7EB',
  },
  welcomeBrandPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
  },
  welcomeMiniLogo: {
    width: 22,
    height: 22,
    borderRadius: 6,
  },
  welcomeBrandName: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  successSubtitle: {
    fontSize: 14,
    color: '#9CA3AF',
    textAlign: 'center',
    lineHeight: 20,
    paddingHorizontal: 10,
    marginBottom: 20,
  },
  welcomeCardsList: {
    width: '100%',
    gap: 10,
    marginBottom: 22,
  },
  welcomeCtaWrap: {
    width: '100%',
  },
  welcomeCtaPressable: {
    width: '100%',
  },
});
