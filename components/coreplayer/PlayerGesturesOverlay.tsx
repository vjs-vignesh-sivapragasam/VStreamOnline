import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions, PanResponder, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/contexts/ThemeContext';

const getNativeBrightness = (): any => {
  if (Platform.OS === 'web') return null;
  try {
    return require('expo-brightness');
  } catch {
    return null;
  }
};

const getNativeVolumeManager = (): any => {
  if (Platform.OS === 'web') return null;
  try {
    return require('react-native-volume-manager')?.VolumeManager || null;
  } catch {
    return null;
  }
};

interface PlayerGesturesOverlayProps {
  onSingleTap: () => void;
  onDoubleTapSeek: (seconds: number) => void;
  brightness?: number;
  onBrightnessChange?: (value: number) => void;
  volume?: number;
  onVolumeChange?: (value: number) => void;
  disabled?: boolean;
}

type ActiveHud =
  | { type: 'brightness'; value: number }
  | { type: 'volume'; value: number }
  | { type: 'seek'; seconds: number; side: 'left' | 'right' }
  | null;

const DOUBLE_TAP_WINDOW_MS = 260;
const SWIPE_THRESHOLD_PX = 6;

const triggerHaptic = (style: 'light' | 'selection') => {
  if (Platform.OS === 'web') return;
  try {
    if (style === 'light') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } else {
      void Haptics.selectionAsync();
    }
  } catch {
    // Ignore on unsupported devices
  }
};

export const PlayerGesturesOverlay: React.FC<PlayerGesturesOverlayProps> = ({
  onSingleTap,
  onDoubleTapSeek,
  brightness: externalBrightness,
  onBrightnessChange,
  volume: externalVolume,
  onVolumeChange,
  disabled = false,
}) => {
  const { theme } = useTheme();
  const accentColor = theme.primary || '#FFB800';
  const [layout, setLayout] = useState(() => {
    const win = Dimensions.get('window');
    return { width: win.width, height: win.height };
  });
  const [hud, setHud] = useState<ActiveHud>(null);
  const [internalBrightness, setInternalBrightness] = useState<number>(externalBrightness ?? 0.5);
  const [internalVolume, setInternalVolume] = useState<number>(externalVolume ?? 0.5);
  const [hasNativeBrightness, setHasNativeBrightness] = useState<boolean>(false);
  const [hasNativeVolume, setHasNativeVolume] = useState<boolean>(false);

  const hudTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const singleTapTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' } | null>(null);

  const swipeStartRef = useRef<{
    side: 'left' | 'right';
    initialValue: number;
    hapticFired: boolean;
  } | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let mounted = true;
    const Brightness = getNativeBrightness();
    const VolumeManager = getNativeVolumeManager();

    (async () => {
      try {
        if (Brightness?.getBrightnessAsync) {
          const currentBrightness = await Brightness.getBrightnessAsync();
          if (mounted && typeof currentBrightness === 'number' && !isNaN(currentBrightness)) {
            const clamped = Math.max(0, Math.min(1, currentBrightness));
            setInternalBrightness(clamped);
            setHasNativeBrightness(true);
            onBrightnessChange?.(clamped);
          }
        }
      } catch {
        // Fallback to JS dimming overlay
      }

      try {
        if (VolumeManager?.getVolume) {
          await VolumeManager.showNativeVolumeUI?.({ enabled: false });
          const result = await VolumeManager.getVolume();
          if (mounted && typeof result?.volume === 'number' && !isNaN(result.volume)) {
            const clamped = Math.max(0, Math.min(1, result.volume));
            setInternalVolume(clamped);
            setHasNativeVolume(true);
          }
        }
      } catch {
        // Fallback if unavailable
      }
    })();

    return () => {
      mounted = false;
      try {
        void VolumeManager?.showNativeVolumeUI?.({ enabled: true });
      } catch {
        // Ignore
      }
    };
  }, []);

  useEffect(() => {
    if (!swipeStartRef.current && typeof externalVolume === 'number' && !isNaN(externalVolume)) {
      setInternalVolume(Math.max(0, Math.min(1, externalVolume)));
    }
  }, [externalVolume]);

  const applyBrightness = useCallback(
    (next: number) => {
      const clamped = Math.max(0.05, Math.min(1, next));
      setInternalBrightness(clamped);
      onBrightnessChange?.(clamped);
      const Brightness = getNativeBrightness();
      if (Brightness?.setBrightnessAsync) {
        try {
          void Brightness.setBrightnessAsync(clamped);
        } catch {
          // Ignore
        }
      }
    },
    [onBrightnessChange]
  );

  const applyVolume = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(1, next));
      setInternalVolume(clamped);
      onVolumeChange?.(clamped);
      const VolumeManager = getNativeVolumeManager();
      if (VolumeManager?.setVolume) {
        try {
          void VolumeManager.setVolume(clamped, { showUI: false });
        } catch {
          // Ignore
        }
      }
    },
    [onVolumeChange]
  );

  const latestRef = useRef({
    onSingleTap,
    onDoubleTapSeek,
    brightness: internalBrightness,
    applyBrightness,
    volume: internalVolume,
    applyVolume,
    layout,
    disabled,
  });
  latestRef.current = {
    onSingleTap,
    onDoubleTapSeek,
    brightness: internalBrightness,
    applyBrightness,
    volume: internalVolume,
    applyVolume,
    layout,
    disabled,
  };

  useEffect(() => {
    return () => {
      if (hudTimeoutRef.current) clearTimeout(hudTimeoutRef.current);
      if (singleTapTimeoutRef.current) clearTimeout(singleTapTimeoutRef.current);
    };
  }, []);

  const showHud = useCallback((nextHud: ActiveHud, durationMs = 700) => {
    if (hudTimeoutRef.current) clearTimeout(hudTimeoutRef.current);
    setHud(nextHud);
    hudTimeoutRef.current = setTimeout(() => {
      setHud(null);
    }, durationMs);
  }, []);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !latestRef.current.disabled,
      onMoveShouldSetPanResponder: (_, gestureState) =>
        !latestRef.current.disabled &&
        Math.abs(gestureState.dy) > SWIPE_THRESHOLD_PX &&
        Math.abs(gestureState.dy) > Math.abs(gestureState.dx),
      onMoveShouldSetPanResponderCapture: (_, gestureState) =>
        !latestRef.current.disabled &&
        Math.abs(gestureState.dy) > SWIPE_THRESHOLD_PX &&
        Math.abs(gestureState.dy) > Math.abs(gestureState.dx),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (evt) => {
        const width = latestRef.current.layout.width || Dimensions.get('window').width;
        const x = evt.nativeEvent.pageX ?? evt.nativeEvent.locationX ?? 0;
        const side: 'left' | 'right' = width > 0 && x >= width / 2 ? 'right' : 'left';
        swipeStartRef.current = {
          side,
          initialValue:
            side === 'left' ? latestRef.current.brightness : latestRef.current.volume,
          hapticFired: false,
        };
      },
      onPanResponderMove: (evt, gestureState) => {
        if (
          Math.abs(gestureState.dy) < SWIPE_THRESHOLD_PX ||
          Math.abs(gestureState.dy) <= Math.abs(gestureState.dx)
        ) {
          return;
        }
        if (!swipeStartRef.current) {
          const width = latestRef.current.layout.width || Dimensions.get('window').width;
          const x = gestureState.x0 || evt.nativeEvent.pageX || evt.nativeEvent.locationX || 0;
          const side: 'left' | 'right' = width > 0 && x >= width / 2 ? 'right' : 'left';
          swipeStartRef.current = {
            side,
            initialValue:
              side === 'left' ? latestRef.current.brightness : latestRef.current.volume,
            hapticFired: false,
          };
        }
        const start = swipeStartRef.current;

        if (!start.hapticFired) {
          start.hapticFired = true;
          triggerHaptic('selection');
        }

        const height = Math.max(latestRef.current.layout.height, 240);
        const delta = -gestureState.dy / (height * 0.65);

        if (start.side === 'left') {
          const next = Math.max(0, Math.min(1, start.initialValue + delta));
          latestRef.current.applyBrightness(next);
          showHud({ type: 'brightness', value: next });
        } else {
          const next = Math.max(0, Math.min(1, start.initialValue + delta));
          latestRef.current.applyVolume(next);
          showHud({ type: 'volume', value: next });
        }
      },
      onPanResponderRelease: (evt, gestureState) => {
        const isTap = Math.abs(gestureState.dx) < 10 && Math.abs(gestureState.dy) < 10;
        swipeStartRef.current = null;
        if (!isTap) return;

        const width = latestRef.current.layout.width || Dimensions.get('window').width;
        const x = evt.nativeEvent.pageX ?? evt.nativeEvent.locationX ?? 0;
        const side: 'left' | 'right' = width > 0 && x >= width / 2 ? 'right' : 'left';
        const now = Date.now();
        const prevTap = lastTapRef.current;

        if (
          prevTap &&
          prevTap.side === side &&
          now - prevTap.time <= DOUBLE_TAP_WINDOW_MS
        ) {
          if (singleTapTimeoutRef.current) {
            clearTimeout(singleTapTimeoutRef.current);
            singleTapTimeoutRef.current = null;
          }
          lastTapRef.current = null;
          const seconds = side === 'left' ? -10 : 10;
          triggerHaptic('light');
          latestRef.current.onDoubleTapSeek(seconds);
          showHud({ type: 'seek', seconds, side }, 650);
        } else {
          lastTapRef.current = { time: now, side };
          if (singleTapTimeoutRef.current) clearTimeout(singleTapTimeoutRef.current);
          singleTapTimeoutRef.current = setTimeout(() => {
            lastTapRef.current = null;
            latestRef.current.onSingleTap();
          }, DOUBLE_TAP_WINDOW_MS);
        }
      },
      onPanResponderTerminate: () => {
        swipeStartRef.current = null;
      },
    })
  ).current;

  const brightnessPct = Math.round(internalBrightness * 100);
  const volumePct = Math.round(internalVolume * 100);
  const dimOpacity = hasNativeBrightness ? 0 : Math.max(0, Math.min(0.7, (1 - internalBrightness) * 0.85));

  return (
    <>
      {dimOpacity > 0.01 && (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: dimOpacity }]}
        />
      )}

      <View
        collapsable={false}
        style={styles.touchLayer}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setLayout({ width, height });
        }}
        {...panResponder.panHandlers}
      />

      {hud && hud.type !== 'seek' && (
        <View pointerEvents="none" style={styles.centerHudWrapper}>
          <View style={styles.hudPill}>
            <Ionicons
              name={
                hud.type === 'brightness'
                  ? 'sunny'
                  : hud.value <= 0.01
                    ? 'volume-mute'
                    : 'volume-high'
              }
              size={20}
              color={accentColor}
            />
            <View style={styles.barTrack}>
              <View
                style={[
                  styles.barFill,
                  {
                    width: `${hud.type === 'brightness' ? brightnessPct : volumePct}%`,
                    backgroundColor: accentColor,
                  },
                ]}
              />
            </View>
            <Text style={styles.hudText}>
              {hud.type === 'brightness' ? `${brightnessPct}%` : `${volumePct}%`}
            </Text>
          </View>
        </View>
      )}

      {hud && hud.type === 'seek' && (
        <View
          pointerEvents="none"
          style={[
            styles.seekHudWrapper,
            hud.side === 'left' ? styles.seekLeft : styles.seekRight,
          ]}
        >
          <View style={[styles.seekPill, { borderColor: accentColor }]}>
            <Ionicons
              name={hud.seconds < 0 ? 'play-back' : 'play-forward'}
              size={22}
              color={accentColor}
            />
            <Text style={styles.seekText}>
              {hud.seconds > 0 ? `+${hud.seconds}s` : `${hud.seconds}s`}
            </Text>
          </View>
        </View>
      )}
    </>
  );
};

const styles = StyleSheet.create({
  touchLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'transparent',
  },
  centerHudWrapper: {
    position: 'absolute',
    top: 84,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 150,
    elevation: 30,
  },
  hudPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  barTrack: {
    width: 90,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    backgroundColor: '#FFB800',
    borderRadius: 2,
  },
  hudText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
    minWidth: 34,
    textAlign: 'right',
  },
  seekHudWrapper: {
    position: 'absolute',
    top: '44%',
    zIndex: 150,
    elevation: 30,
  },
  seekLeft: {
    left: '14%',
  },
  seekRight: {
    right: '14%',
  },
  seekPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 184, 0, 0.45)',
  },
  seekText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
