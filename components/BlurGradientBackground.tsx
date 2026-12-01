import React from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '@/contexts/ThemeContext';

interface BlurGradientBackgroundProps {
  intensity?: number;
  tint?: 'light' | 'dark' | 'default';
  colors?: string[];
  start?: { x: number; y: number };
  end?: { x: number; y: number };
}

export default function BlurGradientBackground({
  intensity = 80,
  tint = 'dark',
  colors,
  start = { x: 0, y: 0 },
  end = { x: 1, y: 1 },
}: BlurGradientBackgroundProps) {
  const { theme } = useTheme();
  const baseColors = colors ?? theme.gradientColors ?? ['rgba(0,0,0,0.95)', 'rgba(0,0,0,0.95)'];
  const isNeonLogoTheme = !colors && theme.id === 'streamplay';

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
    >
      {Platform.OS === 'ios' && (
        <BlurView
          intensity={intensity}
          tint={tint}
          style={StyleSheet.absoluteFill}
        />
      )}
      <LinearGradient
        colors={baseColors as any}
        start={start}
        end={end}
        style={StyleSheet.absoluteFill}
      />
      {isNeonLogoTheme && (
        <LinearGradient
          colors={[
            'rgba(255, 184, 0, 0.11)',
            'rgba(255, 42, 133, 0.14)',
            'rgba(123, 44, 191, 0.16)',
            'rgba(9, 7, 26, 0.0)',
          ]}
          locations={[0, 0.35, 0.72, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0.85 }}
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
}
