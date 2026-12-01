import React, { useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  Dimensions,
  Easing,
  Platform,
  Pressable,
  Vibration,
  Image,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { WebView } from 'react-native-webview';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

// Responsive sizing based on viewport
const LOGO_SIZE = Math.min(SCREEN_WIDTH * 0.58, 260);
const STREAK_WIDTH = Math.min(SCREEN_WIDTH * 0.88, 440);

export interface StreamPlayCinematicSplashProps {
  onAnimationComplete?: () => void;
  enableSound?: boolean;
  enableHaptics?: boolean;
}

const CINEMATIC_SOUND_HTML = `
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="background:transparent;margin:0;padding:0;">
  <script>
    (function() {
      try {
        var AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        var ctx = new AudioCtx();

        function resume() {
          if (ctx.state === 'suspended') {
            ctx.resume().catch(function(){});
          }
        }
        document.addEventListener('touchstart', resume, { passive: true });
        document.addEventListener('click', resume, { passive: true });
        resume();

        var masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(0.85, ctx.currentTime);
        masterGain.connect(ctx.destination);

        var startT = ctx.currentTime + 0.05;

        // 1. T = 0.4s: Futuristic cinematic whoosh as neon aura awakens
        function scheduleWhoosh(t) {
          var osc = ctx.createOscillator();
          var filter = ctx.createBiquadFilter();
          var gain = ctx.createGain();

          osc.type = 'sine';
          osc.frequency.setValueAtTime(160, t);
          osc.frequency.exponentialRampToValueAtTime(55, t + 0.7);

          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(320, t);
          filter.frequency.exponentialRampToValueAtTime(80, t + 0.7);

          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(0.35, t + 0.2);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.75);

          osc.connect(filter);
          filter.connect(gain);
          gain.connect(masterGain);

          osc.start(t);
          osc.stop(t + 0.78);
        }

        // 2. T = 1.0s - 1.8s: Dreamy synth chime chords as 3D icon crystallizes
        function scheduleNote(freq, t) {
          var osc = ctx.createOscillator();
          var gain = ctx.createGain();

          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, t);

          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(0.16, t + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);

          osc.connect(gain);
          gain.connect(masterGain);

          osc.start(t);
          osc.stop(t + 0.4);
        }

        // 3. T = 2.0s: Resonant deep cinema sub-bass swell as StreamPlay locks in
        function scheduleSubBass(t) {
          var subOsc = ctx.createOscillator();
          var subGain = ctx.createGain();
          subOsc.type = 'sine';
          subOsc.frequency.setValueAtTime(65, t);
          subOsc.frequency.exponentialRampToValueAtTime(42, t + 1.2);

          subGain.gain.setValueAtTime(0.001, t);
          subGain.gain.linearRampToValueAtTime(0.42, t + 0.3);
          subGain.gain.exponentialRampToValueAtTime(0.001, t + 1.4);

          subOsc.connect(subGain);
          subGain.connect(masterGain);

          subOsc.start(t);
          subOsc.stop(t + 1.45);
        }

        scheduleWhoosh(startT + 0.4);
        scheduleNote(440.00, startT + 1.0);  // A4
        scheduleNote(554.37, startT + 1.25); // C#5
        scheduleNote(659.25, startT + 1.5);  // E5
        scheduleNote(880.00, startT + 1.8);  // A5 (Brilliant high sparkle)
        scheduleSubBass(startT + 1.85);

        // Fade out
        masterGain.gain.setValueAtTime(0.85, startT + 3.2);
        masterGain.gain.linearRampToValueAtTime(0.001, startT + 3.8);
      } catch (e) {}
    })();
  </script>
</body>
</html>
`;

export const StreamPlayCinematicSplash: React.FC<StreamPlayCinematicSplashProps> = ({
  onAnimationComplete,
  enableSound = true,
  enableHaptics = true,
}) => {
  const hasFinishedRef = useRef(false);
  const onAnimationCompleteRef = useRef(onAnimationComplete);
  onAnimationCompleteRef.current = onAnimationComplete;

  const enableHapticsRef = useRef(enableHaptics);
  enableHapticsRef.current = enableHaptics;

  const enableSoundRef = useRef(enableSound);
  enableSoundRef.current = enableSound;

  // Master opacity for entire splash screen exit
  const masterFade = useRef(new Animated.Value(1)).current;

  // 1. Ambient Aurora & Laser Streak
  const streakScaleX = useRef(new Animated.Value(0)).current;
  const streakOpacity = useRef(new Animated.Value(0)).current;
  const auroraScale = useRef(new Animated.Value(0.5)).current;
  const auroraOpacity = useRef(new Animated.Value(0)).current;
  const flareOpacity = useRef(new Animated.Value(0)).current;

  // 2. 3D Glowing Icon Animation
  const iconScale = useRef(new Animated.Value(0.85)).current;
  const iconOpacity = useRef(new Animated.Value(0)).current;
  const iconTranslateY = useRef(new Animated.Value(0)).current;
  const iconGlowScale = useRef(new Animated.Value(0.8)).current;
  const iconGlowOpacity = useRef(new Animated.Value(0)).current;

  // 3. Shimmer Light Sweep across emblem
  const shimmerTranslateX = useRef(new Animated.Value(-LOGO_SIZE)).current;
  const shimmerOpacity = useRef(new Animated.Value(0)).current;

  // 4. Tagline & Footer
  const taglineOpacity = useRef(new Animated.Value(0)).current;
  const taglineTranslateY = useRef(new Animated.Value(12)).current;

  // Haptic feedback trigger
  const triggerHaptic = useCallback(
    async (intensity: 'start' | 'swell' | 'peak' | 'settle') => {
      if (!enableHapticsRef.current) return;

      try {
        if (Platform.OS === 'android') {
          if (intensity === 'start') {
            Vibration.vibrate(35);
            try { await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); } catch {}
          } else if (intensity === 'swell') {
            Vibration.vibrate(50);
            try { await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); } catch {}
          } else if (intensity === 'peak') {
            Vibration.vibrate(70);
            try { await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); } catch {}
          } else if (intensity === 'settle') {
            Vibration.vibrate(25);
            try { await Haptics.selectionAsync(); } catch {}
          }
        } else {
          // iOS
          if (intensity === 'start') {
            await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          } else if (intensity === 'swell') {
            await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          } else if (intensity === 'peak') {
            await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
          } else if (intensity === 'settle') {
            await Haptics.selectionAsync();
          }
        }
      } catch {}
    },
    []
  );

  // Complete Splash Transition smoothly into Home
  const finishSplash = useCallback(() => {
    if (hasFinishedRef.current) return;
    hasFinishedRef.current = true;

    Animated.timing(masterFade, {
      toValue: 0,
      duration: 480,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      onAnimationCompleteRef.current?.();
    });
  }, [masterFade]);

  // Main cinematic timeline
  useEffect(() => {
    let isMounted = true;

    // T = 0.2s: Opening laser streak & glowing aurora
    Animated.parallel([
      Animated.timing(streakScaleX, {
        toValue: 1,
        duration: 800,
        easing: Easing.bezier(0.16, 1, 0.3, 1),
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.timing(streakOpacity, {
          toValue: 0.95,
          duration: 350,
          useNativeDriver: true,
        }),
        Animated.timing(streakOpacity, {
          toValue: 0,
          duration: 550,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
      Animated.timing(auroraOpacity, {
        toValue: 0.85,
        duration: 1100,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(auroraScale, {
        toValue: 1.15,
        duration: 1800,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start();

    // Haptic start
    setTimeout(() => {
      if (isMounted) triggerHaptic('start');
    }, 250);

    // T = 0.6s: 3D StreamPlay Logo Reveal with smooth spring
    setTimeout(() => {
      if (!isMounted) return;

      Animated.parallel([
        Animated.spring(iconScale, {
          toValue: 1,
          friction: 6,
          tension: 40,
          useNativeDriver: true,
        }),
        Animated.timing(iconOpacity, {
          toValue: 1,
          duration: 650,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.spring(iconTranslateY, {
          toValue: 0,
          friction: 7,
          tension: 38,
          useNativeDriver: true,
        }),
        Animated.timing(iconGlowOpacity, {
          toValue: 0.75,
          duration: 800,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(iconGlowScale, {
          toValue: 1.25,
          duration: 1400,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ]).start();

      triggerHaptic('swell');
    }, 600);

    // T = 1.6s: Shimmer beam sweeps across the glossy 3D emblem
    setTimeout(() => {
      if (!isMounted) return;

      Animated.sequence([
        Animated.timing(shimmerOpacity, {
          toValue: 0.7,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(shimmerTranslateX, {
          toValue: LOGO_SIZE * 1.5,
          duration: 850,
          easing: Easing.bezier(0.2, 0.8, 0.2, 1),
          useNativeDriver: true,
        }),
        Animated.timing(shimmerOpacity, {
          toValue: 0,
          duration: 250,
          useNativeDriver: true,
        }),
      ]).start();

      triggerHaptic('peak');
    }, 1600);

    // T = 2.0s: Tagline fades in with subtle rise
    setTimeout(() => {
      if (!isMounted) return;

      Animated.parallel([
        Animated.timing(taglineOpacity, {
          toValue: 1,
          duration: 650,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(taglineTranslateY, {
          toValue: 0,
          duration: 650,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();

      triggerHaptic('settle');
    }, 2000);

    // T = 3.6s: Seamless exit into main app
    const exitTimer = setTimeout(() => {
      if (isMounted) finishSplash();
    }, 3600);

    return () => {
      isMounted = false;
      clearTimeout(exitTimer);
    };
  }, [
    streakScaleX,
    streakOpacity,
    auroraOpacity,
    auroraScale,
    iconScale,
    iconOpacity,
    iconTranslateY,
    iconGlowOpacity,
    iconGlowScale,
    shimmerTranslateX,
    shimmerOpacity,
    taglineOpacity,
    taglineTranslateY,
    triggerHaptic,
    finishSplash,
  ]);

  return (
    <Animated.View style={[styles.container, { opacity: masterFade }]}>
      {/* Tap anywhere to skip immediately */}
      <Pressable
        style={[StyleSheet.absoluteFill, styles.pressableCentered]}
        onPress={finishSplash}
      >
        {/* 1. Deep Midnight Cosmic Background */}
        <LinearGradient
          colors={['#04050d', '#070817', '#0a0b1f']}
          style={StyleSheet.absoluteFill}
        />

        {/* 2. Ambient Neon Aurora Glow */}
        <Animated.View
          style={[
            styles.auroraContainer,
            {
              opacity: auroraOpacity,
              transform: [{ scale: auroraScale }],
            },
          ]}
          pointerEvents="none"
        >
          <LinearGradient
            colors={[
              'rgba(224, 40, 126, 0.28)',
              'rgba(121, 40, 202, 0.18)',
              'rgba(255, 120, 0, 0.08)',
              'transparent',
            ]}
            style={styles.radialAurora}
          />
        </Animated.View>

        {/* 3. Opening Laser Streak */}
        <Animated.View
          style={[
            styles.streakWrap,
            {
              opacity: streakOpacity,
              transform: [{ scaleX: streakScaleX }],
            },
          ]}
          pointerEvents="none"
        >
          <LinearGradient
            colors={[
              'transparent',
              'rgba(255, 120, 0, 0.4)',
              '#e0287e',
              'rgba(121, 40, 202, 0.8)',
              'transparent',
            ]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={styles.streakLine}
          />
        </Animated.View>

        {/* 4. Center Stage: 3D StreamPlay Logo */}
        <View style={styles.stage} pointerEvents="none">
          {/* Pulsing Backlight Halo behind emblem */}
          <Animated.View
            style={[
              styles.backlightHalo,
              {
                opacity: iconGlowOpacity,
                transform: [{ scale: iconGlowScale }],
              },
            ]}
          >
            <LinearGradient
              colors={[
                'rgba(224, 40, 126, 0.45)',
                'rgba(255, 120, 0, 0.25)',
                'transparent',
              ]}
              style={styles.backlightGradient}
            />
          </Animated.View>

          {/* 3D StreamPlay Emblem */}
          <Animated.View
            style={[
              styles.emblemContainer,
              {
                opacity: iconOpacity,
                transform: [
                  { scale: iconScale },
                  { translateY: iconTranslateY },
                ],
              },
            ]}
          >
            <Image
              source={require('@/assets/images/streamplay_logo.png')}
              style={styles.emblemImage}
              resizeMode="cover"
            />

            {/* Glossy Shimmer Light Sweep */}
            <Animated.View
              style={[
                styles.shimmerWrap,
                {
                  opacity: shimmerOpacity,
                  transform: [{ translateX: shimmerTranslateX }],
                },
              ]}
            >
              <LinearGradient
                colors={[
                  'transparent',
                  'rgba(255, 255, 255, 0.15)',
                  'rgba(255, 255, 255, 0.4)',
                  'rgba(255, 255, 255, 0.15)',
                  'transparent',
                ]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          </Animated.View>

          {/* Tagline / Subtitle */}
          <Animated.View
            style={[
              styles.taglineWrap,
              {
                opacity: taglineOpacity,
                transform: [{ translateY: taglineTranslateY }],
              },
            ]}
          >
            <Text style={styles.taglineText}>NEXT-GEN STREAMING</Text>
          </Animated.View>
        </View>

        {/* 5. Audio Synthesizer (Hidden Web Audio engine) */}
        {enableSound && (
          <View style={styles.hiddenAudioContainer} pointerEvents="none">
            <WebView
              originWhitelist={['*']}
              source={{ html: CINEMATIC_SOUND_HTML }}
              javaScriptEnabled={true}
              domStorageEnabled={true}
              allowsInlineMediaPlayback={true}
              mediaPlaybackRequiresUserAction={false}
              style={styles.hiddenWebView}
            />
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#060714',
    zIndex: 999999,
  },
  pressableCentered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    width: '100%',
    height: '100%',
  },
  auroraContainer: {
    position: 'absolute',
    width: SCREEN_WIDTH * 1.3,
    height: SCREEN_WIDTH * 1.3,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
  },
  radialAurora: {
    width: '100%',
    height: '100%',
    borderRadius: (SCREEN_WIDTH * 1.3) / 2,
  },
  streakWrap: {
    position: 'absolute',
    width: STREAK_WIDTH,
    height: 3,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
  },
  streakLine: {
    width: '100%',
    height: 3,
    borderRadius: 2,
  },
  stage: {
    width: LOGO_SIZE,
    height: LOGO_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  backlightHalo: {
    position: 'absolute',
    width: LOGO_SIZE * 1.4,
    height: LOGO_SIZE * 1.4,
    borderRadius: (LOGO_SIZE * 1.4) / 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backlightGradient: {
    width: '100%',
    height: '100%',
    borderRadius: (LOGO_SIZE * 1.4) / 2,
  },
  emblemContainer: {
    width: LOGO_SIZE,
    height: LOGO_SIZE,
    borderRadius: Math.round(LOGO_SIZE * 0.22),
    overflow: 'hidden',
    shadowColor: '#e0287e',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.5,
    shadowRadius: 28,
    elevation: 16,
  },
  emblemImage: {
    width: '100%',
    height: '100%',
    transform: [{ scale: 1.07 }],
  },
  shimmerWrap: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 60,
  },
  taglineWrap: {
    position: 'absolute',
    top: LOGO_SIZE + 20,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  taglineText: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2.8,
    textTransform: 'uppercase',
  },
  hiddenAudioContainer: {
    width: 1,
    height: 1,
    opacity: 0.001,
    position: 'absolute',
    bottom: 0,
    left: 0,
  },
  hiddenWebView: {
    width: 1,
    height: 1,
  },
});

export default StreamPlayCinematicSplash;
