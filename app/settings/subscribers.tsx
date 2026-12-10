import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Pressable,
  Modal,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInRight,
  Layout,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Text, View, StatusBar } from '@/components/Themed';
import BlurGradientBackground from '@/components/BlurGradientBackground';
import BottomSpacing from '@/components/BottomSpacing';
import { useTheme } from '@/contexts/ThemeContext';
import { isHapticsSupported } from '@/utils/platform';
import { PromoCodeRow, formatPromoBenefit, getSupabaseConfig } from '@/components/settings/PromoCodeManager';

interface DeviceRow {
  device_id: string;
  platform: string;
  os_version?: string | null;
  device_model?: string | null;
  app_version?: string | null;
  trial_started_at?: string | null;
  trial_ends_at?: string | null;
  first_opened_at?: string | null;
  last_opened_at?: string | null;
  open_count?: number;
  username?: string | null;
  email?: string | null;
  is_subscribed?: boolean;
  is_blocked?: boolean;
}

interface SubscriberRow {
  id: string;
  username: string;
  email: string;
  device_id?: string | null;
  plan_name: string;
  base_amount_inr: number;
  discount_amount_inr: number;
  final_amount_inr: number;
  promo_code?: string | null;
  payment_method: string;
  transaction_ref?: string | null;
  status: 'pending' | 'active' | 'expired' | 'failed';
  subscribed_at?: string | null;
  expires_at?: string | null;
  created_at: string;
}



function calculateRemainingDays(expiresAt?: string | null): {
  days: number | null;
  label: string;
  color: string;
} {
  if (!expiresAt) {
    return { days: null, label: 'No expiry set', color: '#8E8E93' };
  }
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (isNaN(diffMs)) {
    return { days: null, label: 'Invalid date', color: '#8E8E93' };
  }
  if (diffMs <= 0) {
    return { days: 0, label: 'Expired', color: '#FF453A' };
  }
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  if (days <= 5) {
    return { days, label: `${days} day${days === 1 ? '' : 's'} left`, color: '#FF9F0A' };
  }
  return { days, label: `${days} days left`, color: '#30D158' };
}

function findDeviceSubscription(dev: DeviceRow, subscribers: SubscriberRow[]): SubscriberRow | undefined {
  const byDevice = subscribers.filter((s) => s.device_id && s.device_id === dev.device_id);
  if (byDevice.length > 0) {
    return byDevice.find((s) => s.status === 'active') || byDevice[0];
  }
  const email = (dev.email || '').trim().toLowerCase();
  if (email) {
    const byEmail = subscribers.filter((s) => (s.email || '').trim().toLowerCase() === email);
    if (byEmail.length > 0) {
      return byEmail.find((s) => s.status === 'active') || byEmail[0];
    }
  }
  return undefined;
}

function getDeviceModeInfo(dev: DeviceRow, subscription?: SubscriberRow): {
  label: string;
  color: string;
  subLabel: string;
  icon: keyof typeof Ionicons.glyphMap;
} {
  if (dev.is_blocked) {
    return {
      label: 'BLOCKED',
      color: '#FF453A',
      subLabel: 'Access Blocked',
      icon: 'ban-outline',
    };
  }
  const hasActiveSubRecord =
    subscription?.status === 'active' &&
    (!subscription.expires_at || new Date(subscription.expires_at).getTime() > Date.now());
  if (dev.is_subscribed || hasActiveSubRecord) {
    if (subscription?.expires_at) {
      const rem = calculateRemainingDays(subscription.expires_at);
      if (rem.days === 0) {
        return {
          label: 'EXPIRED',
          color: '#FF453A',
          subLabel: `Ended ${formatDate(subscription.expires_at)}`,
          icon: 'time-outline',
        };
      }
      const planLabel = subscription.plan_name || 'Monthly Pass';
      return {
        label: 'PAID',
        color: '#30D158',
        subLabel: `${planLabel} • Ends ${formatDate(subscription.expires_at)} (${rem.label})`,
        icon: 'card',
      };
    }
    return {
      label: 'PAID',
      color: '#30D158',
      subLabel: 'Monthly Pass • Enabled',
      icon: 'card',
    };
  }
  if (dev.trial_ends_at) {
    const diffMs = new Date(dev.trial_ends_at).getTime() - Date.now();
    if (!isNaN(diffMs) && diffMs > 0) {
      const totalMins = Math.ceil(diffMs / 60000);
      const days = Math.floor(totalMins / (60 * 24));
      const hrs = Math.floor((totalMins % (60 * 24)) / 60);
      const mins = totalMins % 60;
      const rem = days > 0 ? `${days}d ${hrs}h left` : hrs > 0 ? `${hrs}h ${mins}m left` : `${mins}m left`;
      return {
        label: 'FREE TRIAL',
        color: '#FF9F0A',
        subLabel: rem,
        icon: 'hourglass-outline',
      };
    }
    return {
      label: 'EXPIRED',
      color: '#FF453A',
      subLabel: 'Trial Ended',
      icon: 'time-outline',
    };
  }
  return {
    label: 'FREE TRIAL',
    color: '#FF9F0A',
    subLabel: 'Active',
    icon: 'hourglass-outline',
  };
}

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '—';
  const ms = new Date(iso).getTime();
  if (isNaN(ms)) return '—';
  const diffSec = Math.max(1, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

interface TimelineStep {
  key: string;
  title: string;
  timestamp: string;
  subtitle?: string;
  badge?: string;
  color: string;
  icon: keyof typeof Ionicons.glyphMap;
  isActive?: boolean;
  isMuted?: boolean;
}

const PulsingTimelineNode: React.FC<{ color: string; isActive?: boolean; icon: keyof typeof Ionicons.glyphMap }> = ({
  color,
  isActive,
  icon,
}) => {
  const pulse = useSharedValue(1);
  const pulseOpacity = useSharedValue(0.55);

  useEffect(() => {
    if (!isActive) return;
    pulse.value = withRepeat(
      withSequence(
        withTiming(1.55, { duration: 1100 }),
        withTiming(1, { duration: 1100 })
      ),
      -1,
      false
    );
    pulseOpacity.value = withRepeat(
      withSequence(
        withTiming(0, { duration: 1100 }),
        withTiming(0.55, { duration: 1100 })
      ),
      -1,
      false
    );
  }, [isActive, pulse, pulseOpacity]);

  const haloStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
    opacity: pulseOpacity.value,
  }));

  return (
    <View style={styles.timelineNodeWrap}>
      {isActive && (
        <Animated.View
          style={[
            styles.timelineNodeHalo,
            { backgroundColor: color },
            haloStyle,
          ]}
        />
      )}
      <View
        style={[
          styles.timelineNodeCore,
          {
            backgroundColor: `${color}22`,
            borderColor: color,
          },
        ]}
      >
        <Ionicons name={icon} size={13} color={color} />
      </View>
    </View>
  );
};

const DeviceJourneyTimeline: React.FC<{
  dev: DeviceRow;
  subscription?: SubscriberRow;
  redeemedPromo?: PromoCodeRow;
}> = ({ dev, subscription, redeemedPromo }) => {
  const trialEnded = Boolean(
    dev.trial_ends_at && !isNaN(new Date(dev.trial_ends_at).getTime()) && new Date(dev.trial_ends_at).getTime() <= Date.now()
  );
  const promoCode = redeemedPromo?.code || subscription?.promo_code || null;
  const promoAppliedAt = redeemedPromo?.redeemed_at || (subscription?.promo_code ? subscription.subscribed_at : null);
  const subRem = calculateRemainingDays(subscription?.expires_at);

  const steps: TimelineStep[] = [
    {
      key: 'started',
      title: 'Device Started',
      timestamp: formatDateTime(dev.first_opened_at || dev.trial_started_at),
      subtitle: dev.trial_started_at && dev.first_opened_at && dev.trial_started_at !== dev.first_opened_at
        ? `Trial began ${formatDateTime(dev.trial_started_at)}`
        : 'Registered & free trial activated',
      badge: 'Start',
      color: '#30D158',
      icon: 'rocket-outline',
    },
    {
      key: 'trial_end',
      title: trialEnded ? 'Trial Ended' : 'Trial Ends',
      timestamp: formatDateTime(dev.trial_ends_at),
      subtitle: trialEnded ? 'Free trial window completed' : 'Free trial currently active',
      badge: trialEnded ? 'Ended' : 'Active',
      color: trialEnded ? '#FF453A' : '#FF9F0A',
      icon: 'hourglass-outline',
      isActive: !trialEnded && !dev.is_subscribed,
    },
    {
      key: 'promo',
      title: 'Promo Applied',
      timestamp: promoAppliedAt ? formatDateTime(promoAppliedAt) : 'Not applied',
      subtitle: promoCode
        ? `Code ${promoCode}${redeemedPromo ? ` • ${formatPromoBenefit(redeemedPromo).detail}` : ''}`
        : 'No promo code redeemed on this device',
      badge: promoCode || undefined,
      color: promoCode ? '#BF5AF2' : '#6E6E73',
      icon: 'pricetag-outline',
      isMuted: !promoCode,
      isActive: Boolean(promoCode && !subscription?.expires_at),
    },
  ];

  if (dev.is_subscribed || subscription) {
    steps.push({
      key: 'package_end',
      title: subRem.days === 0 ? 'Monthly Pass Ended' : 'Monthly Pass Ends',
      timestamp: subscription?.expires_at ? formatDateTime(subscription.expires_at) : 'No expiry set',
      subtitle: `${subscription?.plan_name || 'Monthly Plan'}${subscription?.expires_at ? ` • ${subRem.label}` : ''}`,
      badge: subRem.days === 0 ? 'Ended' : 'Enabled',
      color: subRem.days === 0 ? '#FF453A' : '#0A84FF',
      icon: 'card-outline',
      isActive: subRem.days !== 0,
    });
  }

  steps.push({
    key: 'last_active',
    title: 'Last Active',
    timestamp: formatDateTime(dev.last_opened_at),
    subtitle: `${formatRelativeTime(dev.last_opened_at)} • ${dev.open_count ?? 1} total opens`,
    color: '#64D2FF',
    icon: 'pulse-outline',
  });

  return (
    <View style={styles.profileSectionCard}>
      <View style={styles.profileSectionHeader}>
        <Ionicons name="git-commit-outline" size={14} color="#A855F7" />
        <Text style={styles.profileSectionTitle}>DEVICE JOURNEY TIMELINE</Text>
      </View>

      <View style={styles.timelineList}>
        {steps.map((step, idx) => {
          const isLast = idx === steps.length - 1;
          const nextColor = !isLast ? steps[idx + 1].color : step.color;
          return (
            <Animated.View
              key={step.key}
              entering={FadeInRight.delay(idx * 85).springify().damping(15)}
              style={[styles.timelineRow, step.isMuted && { opacity: 0.65 }]}
            >
              <View style={styles.timelineRailCol}>
                <PulsingTimelineNode color={step.color} isActive={step.isActive} icon={step.icon} />
                {!isLast && (
                  <LinearGradient
                    colors={[`${step.color}99`, `${nextColor}55`]}
                    start={{ x: 0.5, y: 0 }}
                    end={{ x: 0.5, y: 1 }}
                    style={styles.timelineConnector}
                  />
                )}
              </View>

              <View style={[styles.timelineCard, isLast && { marginBottom: 0 }]}>
                <View style={styles.timelineCardTop}>
                  <Text style={styles.timelineTitle}>{step.title}</Text>
                  {step.badge ? (
                    <View
                      style={[
                        styles.timelineBadge,
                        { backgroundColor: `${step.color}20`, borderColor: `${step.color}55` },
                      ]}
                    >
                      <Text style={[styles.timelineBadgeText, { color: step.color }]}>
                        {step.badge}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.timelineTimestamp, { color: step.isMuted ? '#8E8E93' : '#FFFFFF' }]}>
                  {step.timestamp}
                </Text>
                {step.subtitle ? (
                  <Text style={styles.timelineSubtitle}>{step.subtitle}</Text>
                ) : null}
              </View>
            </Animated.View>
          );
        })}
      </View>
    </View>
  );
};

const DeviceListCard = React.memo(({
  dev,
  subscription,
  index,
  onSelect,
  primaryColor,
}: {
  dev: DeviceRow;
  subscription?: SubscriberRow;
  index: number;
  onSelect: (dev: DeviceRow) => void;
  primaryColor: string;
}) => {
  const scale = useSharedValue(1);
  const mode = getDeviceModeInfo(dev, subscription);
  const relLast = formatRelativeTime(dev.last_opened_at);
  const subtitleText = dev.username
    ? `${dev.username}${dev.email ? ` • ${dev.email}` : ''}`
    : `${(dev.platform || 'android').toUpperCase()}${dev.os_version ? ` • ${dev.os_version}` : ''}`;

  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View
      entering={FadeInDown.delay(Math.min(index * 40, 280)).springify().damping(16)}
      layout={Layout.springify().damping(18)}
      style={pressStyle}
    >
      <Pressable
        style={styles.wizardDeviceCard}
        onPressIn={() => {
          scale.value = withSpring(0.975, { damping: 16, stiffness: 300 });
        }}
        onPressOut={() => {
          scale.value = withSpring(1, { damping: 16, stiffness: 300 });
        }}
        onPress={() => onSelect(dev)}
      >
        <View
          style={[
            styles.wizardIconWrap,
            { backgroundColor: `${mode.color}1C`, borderColor: `${mode.color}48` },
          ]}
        >
          <Ionicons
            name={dev.is_blocked ? 'ban' : 'phone-portrait-outline'}
            size={20}
            color={mode.color}
          />
        </View>

        <View style={styles.wizardTextWrap}>
          <View style={styles.wizardTitleRow}>
            <Text style={styles.wizardTitle} numberOfLines={1}>
              {dev.device_model || 'Android Device'}
            </Text>
            <Text style={[styles.wizardIndexText, { color: primaryColor }]}>#{index + 1}</Text>
          </View>

          <Text style={styles.wizardSubtitle} numberOfLines={1}>
            {subtitleText}
          </Text>

          <View style={styles.wizardMetaRow}>
            <View style={styles.wizardMetaChip}>
              <Ionicons name="time-outline" size={11} color="#9CA3AF" />
              <Text style={styles.wizardMetaChipText}>
                {relLast} • {dev.open_count ?? 1} opens
              </Text>
            </View>
            <Text style={[styles.wizardSubStatus, { color: mode.color }]} numberOfLines={1}>
              {mode.subLabel}
            </Text>
          </View>
        </View>

        <View style={styles.wizardTrailingCol}>
          <View
            style={[
              styles.wizardPillBadge,
              { backgroundColor: `${mode.color}1A`, borderColor: `${mode.color}55` },
            ]}
          >
            <Text style={[styles.wizardPillBadgeText, { color: mode.color }]}>{mode.label}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color="#6B7280" style={{ marginTop: 6 }} />
        </View>
      </Pressable>
    </Animated.View>
  );
});
export default function AdminSubscribersScreen() {
  const { theme } = useTheme();
  const [activeTab, setActiveTab] = useState<'devices' | 'subscribers'>('devices');
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [subscribers, setSubscribers] = useState<SubscriberRow[]>([]);
  const [promoCodes, setPromoCodes] = useState<PromoCodeRow[]>([]);
  const [selectedDevice, setSelectedDevice] = useState<DeviceRow | null>(null);
  const [devicePromoCode, setDevicePromoCode] = useState('');
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);
  const [isBlockingDevice, setIsBlockingDevice] = useState(false);

  const [devicePromoMsg, setDevicePromoMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);



  const triggerHaptic = async (style = Haptics.ImpactFeedbackStyle.Light) => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(style);
    }
  };

  const fetchAdminData = useCallback(async () => {
    const cfg = getSupabaseConfig();
    if (!cfg) {
      setErrorMsg('Supabase environment variables are not configured.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    const headers = {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${cfg.anonKey}`,
      Accept: 'application/json',
    };

    try {
      const [devRes, subsRes, promosRes] = await Promise.all([
        fetch(`${cfg.url}/rest/v1/deviceDetails?order=last_opened_at.desc&limit=200`, { headers }),
        fetch(`${cfg.url}/rest/v1/subscriptionDetails?order=created_at.desc&limit=200`, { headers }),
        fetch(`${cfg.url}/rest/v1/promoCodeDetails?order=created_at.desc&limit=200`, { headers }),
      ]);

      if (devRes.ok) {
        const rows = await devRes.json();
        setDevices(Array.isArray(rows) ? rows : []);
      }

      if (subsRes.ok) {
        const rows = await subsRes.json();
        setSubscribers(Array.isArray(rows) ? rows : []);
      } else {
        setErrorMsg(`Failed to load subscribers (${subsRes.status})`);
      }

      if (promosRes.ok) {
        const rows = await promosRes.json();
        setPromoCodes(Array.isArray(rows) ? rows : []);
      }
    } catch {
      setErrorMsg('Network error loading Supabase data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAdminData();
  }, [fetchAdminData]);

  const handleSelectDevice = useCallback(async (dev: DeviceRow) => {
    await triggerHaptic();
    setDevicePromoCode('');
    setDevicePromoMsg(null);
    setSelectedDevice(dev);
  }, []);

  const availablePromoList = useMemo(() => {
    return promoCodes.filter(
      (p) =>
        p.active &&
        p.used_count < p.max_uses &&
        !p.redeemed_by_device_id &&
        (!p.expires_at || new Date(p.expires_at).getTime() > Date.now())
    );
  }, [promoCodes]);

  const selectedPromoObj = useMemo(() => {
    const code = devicePromoCode.trim().toUpperCase();
    if (!code) return null;
    return promoCodes.find((p) => (p.code || '').toUpperCase() === code) || null;
  }, [devicePromoCode, promoCodes]);

  const handleApplyPromoToDevice = async (codeOverride?: string) => {
    if (!selectedDevice) return;
    await triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    const code = (codeOverride ?? devicePromoCode).trim().toUpperCase();
    if (!code) {
      setDevicePromoMsg({ ok: false, text: 'Enter or tap an available promo code.' });
      return;
    }
    const cfg = getSupabaseConfig();
    if (!cfg) {
      setDevicePromoMsg({ ok: false, text: 'Supabase is not configured.' });
      return;
    }

    setIsApplyingPromo(true);
    setDevicePromoMsg(null);
    const headers = {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${cfg.anonKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    };

    try {
      const promoRes = await fetch(
        `${cfg.url}/rest/v1/promoCodeDetails?code=eq.${encodeURIComponent(code)}&select=*`,
        { headers }
      );
      const promoRows: PromoCodeRow[] = promoRes.ok ? await promoRes.json() : [];
      const promo = promoRows[0];

      if (!promo) {
        setDevicePromoMsg({ ok: false, text: `Promo code "${code}" not found.` });
        return;
      }
      if (!promo.active || promo.used_count >= promo.max_uses || promo.redeemed_by_device_id) {
        setDevicePromoMsg({ ok: false, text: `Promo code "${code}" has already been redeemed.` });
        return;
      }
      if (promo.expires_at && new Date(promo.expires_at).getTime() <= Date.now()) {
        setDevicePromoMsg({ ok: false, text: `Promo code "${code}" has expired.` });
        return;
      }

      const nowIso = new Date().toISOString();
      const promoDays =
        promo.promo_type === 'days' && Number(promo.promo_value || 0) > 0
          ? Math.max(1, Math.round(Number(promo.promo_value)))
          : promo.expires_at
          ? Math.max(1, Math.ceil((new Date(promo.expires_at).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
          : null;
      const expiresIso = promoDays !== null
        ? new Date(Date.now() + promoDays * 24 * 60 * 60 * 1000).toISOString()
        : null;
      const nextUsed = (promo.used_count || 0) + 1;

      const patchPromo = await fetch(`${cfg.url}/rest/v1/promoCodeDetails?id=eq.${promo.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          used_count: nextUsed,
          active: nextUsed < (promo.max_uses || 1),
          redeemed_by_device_id: selectedDevice.device_id,
          redeemed_by_email: selectedDevice.email || 'admin-applied',
          redeemed_at: nowIso,
        }),
      });
      if (!patchPromo.ok) {
        setDevicePromoMsg({ ok: false, text: 'Failed to redeem promo code.' });
        return;
      }

      const patchDev = await fetch(
        `${cfg.url}/rest/v1/deviceDetails?device_id=eq.${encodeURIComponent(selectedDevice.device_id)}`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ is_subscribed: true }),
        }
      );
      if (!patchDev.ok) {
        setDevicePromoMsg({ ok: false, text: 'Promo redeemed, but failed to update device status.' });
        return;
      }

      await fetch(`${cfg.url}/rest/v1/subscriptionDetails`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          username: selectedDevice.username || selectedDevice.device_model || 'Admin Grant',
          email: selectedDevice.email || `${selectedDevice.device_id}@device.local`,
          device_id: selectedDevice.device_id,
          plan_name: promoDays !== null ? `Admin Promo Pass (${promoDays} Days)` : 'Admin Promo Pass (Unlimited)',
          base_amount_inr: 19,
          discount_amount_inr: promo.discount_percent === 100 ? 19 : promo.discount_amount_inr || 0,
          final_amount_inr: 0,
          promo_code: code,
          payment_method: 'admin_promo',
          status: 'active',
          subscribed_at: nowIso,
          expires_at: expiresIso,
        }),
      }).catch(() => {});

      setSelectedDevice({ ...selectedDevice, is_subscribed: true });
      setDevicePromoCode('');
      setDevicePromoMsg({ ok: true, text: promoDays !== null ? `Applied ${code}! Activated for ${promoDays} days.` : `Applied ${code}! Unlimited access activated.` });
      fetchAdminData();
    } catch {
      setDevicePromoMsg({ ok: false, text: 'Network error applying promo code.' });
    } finally {
      setIsApplyingPromo(false);
    }
  };

  const handleToggleBlockDevice = (dev: DeviceRow) => {
    const nextBlocked = !Boolean(dev.is_blocked);
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      nextBlocked ? 'Block Device' : 'Unblock Device',
      nextBlocked
        ? `Are you sure you want to block "${dev.device_model || dev.device_id}"? This device will lose access to the app.`
        : `Unblock "${dev.device_model || dev.device_id}" and restore access?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: nextBlocked ? 'Block' : 'Unblock',
          style: nextBlocked ? 'destructive' : 'default',
          onPress: async () => {
            const cfg = getSupabaseConfig();
            if (!cfg) return;
            setIsBlockingDevice(true);
            try {
              const res = await fetch(
                ` ${cfg.url}/rest/v1/deviceDetails?device_id=eq.${encodeURIComponent(dev.device_id)} `.trim(),
                {
                  method: 'PATCH',
                  headers: {
                    apikey: cfg.anonKey,
                    Authorization: `Bearer ${cfg.anonKey}`,
                    'Content-Type': 'application/json',
                    Prefer: 'return=representation',
                  },
                  body: JSON.stringify({ is_blocked: nextBlocked }),
                }
              );
              if (res.ok) {
                setDevices((prev) =>
                  prev.map((item) =>
                    item.device_id === dev.device_id ? { ...item, is_blocked: nextBlocked } : item
                  )
                );
                setSelectedDevice((prev) =>
                  prev && prev.device_id === dev.device_id ? { ...prev, is_blocked: nextBlocked } : prev
                );
                setDevicePromoMsg({
                  ok: true,
                  text: nextBlocked ? 'Device has been blocked.' : 'Device has been unblocked.',
                });
              } else {
                const errText = await res.text();
                Alert.alert(
                  'Block Failed',
                  errText.includes('is_blocked')
                    ? 'Please run the latest supabase/subscriptions.sql migration to add the is_blocked column to deviceDetails.'
                    : `Could not update device: ${errText}`
                );
              }
            } catch {
              Alert.alert('Network Error', 'Failed to update device block status.');
            } finally {
              setIsBlockingDevice(false);
            }
          },
        },
      ]
    );
  };

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return devices;
    return devices.filter(
      (d) =>
        (d.device_model || '').toLowerCase().includes(q) ||
        (d.device_id || '').toLowerCase().includes(q) ||
        (d.username || '').toLowerCase().includes(q) ||
        (d.email || '').toLowerCase().includes(q) ||
        (d.os_version || '').toLowerCase().includes(q)
    );
  }, [devices, searchQuery]);

  const filteredSubscribers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return subscribers;
    return subscribers.filter(
      (s) =>
        (s.username || '').toLowerCase().includes(q) ||
        (s.email || '').toLowerCase().includes(q) ||
        (s.device_id || '').toLowerCase().includes(q) ||
        (s.promo_code || '').toLowerCase().includes(q)
    );
  }, [subscribers, searchQuery]);

  const stats = useMemo(() => {
    let totalRevenue = 0;
    for (const sub of subscribers) {
      if (sub.status === 'active') {
        totalRevenue += Number(sub.final_amount_inr || 0);
      }
    }
    const paidDevices = devices.filter((d) => d.is_subscribed).length;
    const trialDevices = devices.filter((d) => !d.is_subscribed).length;
    const availablePromos = promoCodes.filter(
      (p) => p.active && p.used_count < p.max_uses && !p.redeemed_by_device_id
    ).length;
    return {
      totalDevices: devices.length,
      paidDevices,
      trialDevices,
      totalRevenue,
      availablePromos,
      totalPromos: promoCodes.length,
    };
  }, [devices, subscribers, promoCodes]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar />
      <BlurGradientBackground />

      {/* Top Bar */}
      <Animated.View entering={FadeInDown.duration(300)} style={styles.topBar}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.back()}
          activeOpacity={0.7}
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={styles.titleWrap}>
          <Text style={styles.headerTitle}>Subscribers</Text>
          <Text style={styles.headerSubtitle}>Tap any device to view full details</Text>
        </View>
        <TouchableOpacity style={styles.refreshBtn} onPress={fetchAdminData} activeOpacity={0.7}>
          <Ionicons name="refresh" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </Animated.View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={fetchAdminData} tintColor={theme.primary} />
        }
      >
        {/* Hero Overview Stats Card */}
        <Animated.View entering={FadeInDown.delay(50).springify().damping(16)}>
          <LinearGradient
            colors={[`${theme.primary}2E`, '#14141E', '#0D0D12']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.heroStatsCard, { borderColor: `${theme.primary}45` }]}
          >
            <View style={styles.heroStatItem}>
              <View style={[styles.heroStatIcon, { backgroundColor: `${theme.primary}25` }]}>
                <Ionicons name="phone-portrait-outline" size={16} color={theme.primary} />
              </View>
              <Text style={styles.statValue}>{stats.totalDevices}</Text>
              <Text style={styles.statLabel}>Registered</Text>
            </View>

            <View style={styles.heroStatItem}>
              <View style={[styles.heroStatIcon, { backgroundColor: 'rgba(48, 209, 88, 0.16)' }]}>
                <Ionicons name="card-outline" size={16} color="#30D158" />
              </View>
              <Text style={[styles.statValue, { color: '#30D158' }]}>{stats.paidDevices}</Text>
              <Text style={styles.statLabel}>Paid</Text>
            </View>

            <View style={styles.heroStatItem}>
              <View style={[styles.heroStatIcon, { backgroundColor: 'rgba(255, 159, 10, 0.16)' }]}>
                <Ionicons name="hourglass-outline" size={16} color="#FF9F0A" />
              </View>
              <Text style={[styles.statValue, { color: '#FF9F0A' }]}>{stats.trialDevices}</Text>
              <Text style={styles.statLabel}>Free Trial</Text>
            </View>

            <View style={styles.heroStatItem}>
              <View style={[styles.heroStatIcon, { backgroundColor: 'rgba(10, 132, 255, 0.16)' }]}>
                <Ionicons name="wallet-outline" size={16} color="#0A84FF" />
              </View>
              <Text style={[styles.statValue, { color: '#FFFFFF' }]}>₹{stats.totalRevenue}</Text>
              <Text style={styles.statLabel}>Revenue</Text>
            </View>
          </LinearGradient>
        </Animated.View>

        {/* Tabs */}
        <Animated.View entering={FadeInDown.delay(90).duration(300)} style={styles.tabRow}>
          <TouchableOpacity
            style={[
              styles.tabBtn,
              activeTab === 'devices' && { backgroundColor: theme.primary, borderColor: theme.primary },
            ]}
            onPress={() => setActiveTab('devices')}
            activeOpacity={0.8}
          >
            <Ionicons
              name="phone-portrait-outline"
              size={15}
              color={activeTab === 'devices' ? '#000000' : '#C7C7CC'}
            />
            <Text style={[styles.tabBtnText, activeTab === 'devices' && { color: '#000000', fontWeight: '800' }]}>
              Devices ({devices.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.tabBtn,
              activeTab === 'subscribers' && { backgroundColor: theme.primary, borderColor: theme.primary },
            ]}
            onPress={() => setActiveTab('subscribers')}
            activeOpacity={0.8}
          >
            <Ionicons
              name="card-outline"
              size={15}
              color={activeTab === 'subscribers' ? '#000000' : '#C7C7CC'}
            />
            <Text style={[styles.tabBtnText, activeTab === 'subscribers' && { color: '#000000', fontWeight: '800' }]}>
              Paid ({subscribers.length})
            </Text>
          </TouchableOpacity>

        </Animated.View>



        {/* Search */}
        <View style={styles.searchWrap}>
          <Ionicons name="search-outline" size={17} color="#8E8E93" style={{ marginRight: 8 }} />
          <TextInput
            style={styles.searchInput}
            placeholder={
              activeTab === 'devices'
                ? 'Search device model, ID, username, email...'
                : 'Search username, email, device ID...'
            }
            placeholderTextColor="#6E6E73"
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color="#8E8E93" />
            </TouchableOpacity>
          )}
        </View>

        {errorMsg && <Text style={styles.errorBanner}>{errorMsg}</Text>}

        {loading && devices.length === 0 && subscribers.length === 0 ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={theme.primary} />
            <Text style={styles.loadingText}>Loading Supabase records…</Text>
          </View>
        ) : activeTab === 'devices' ? (
          filteredDevices.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="phone-portrait-outline" size={38} color="#6E6E73" />
              <Text style={styles.emptyText}>No registered devices found.</Text>
            </View>
          ) : (
            filteredDevices.map((dev, idx) => (
              <DeviceListCard
                key={dev.device_id}
                dev={dev}
                subscription={findDeviceSubscription(dev, subscribers)}
                index={idx}
                onSelect={handleSelectDevice}
                primaryColor={theme.primary}
              />
            ))
          )
        ) : (
          filteredSubscribers.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="card-outline" size={38} color="#6E6E73" />
              <Text style={styles.emptyText}>No subscriber records found.</Text>
            </View>
          ) : (
            filteredSubscribers.map((sub, idx) => {
              const rem = calculateRemainingDays(sub.expires_at);
              const statusColor =
                sub.status === 'active'
                  ? '#30D158'
                  : sub.status === 'pending'
                  ? '#FF9F0A'
                  : '#FF453A';
              return (
                <Animated.View
                  key={sub.id}
                  entering={FadeInDown.delay(Math.min(idx * 40, 280)).springify()}
                  style={styles.recordCard}
                >
                  <View style={styles.recordTopRow}>
                    <View style={styles.serialAndIcon}>
                      <View style={[styles.serialBadge, { backgroundColor: `${theme.primary}22`, borderColor: `${theme.primary}55` }]}>
                        <Text style={[styles.serialText, { color: theme.primary }]}>#{idx + 1}</Text>
                      </View>
                      <View style={[styles.mobileIconBox, { backgroundColor: `${statusColor}18`, borderColor: `${statusColor}40` }]}>
                        <Ionicons name="logo-google" size={16} color={statusColor} />
                      </View>
                    </View>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={styles.recordName}>{sub.username}</Text>
                      <Text style={styles.recordEmail}>{sub.email}</Text>
                    </View>
                    <View style={[styles.statusPill, { backgroundColor: `${statusColor}20`, borderColor: statusColor }]}>
                      <Text style={[styles.statusPillText, { color: statusColor }]}>
                        {sub.status.toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.metaGrid}>
                    <View style={styles.metaItem}>
                      <Text style={styles.metaLabel}>Device ID</Text>
                      <Text style={styles.metaValue} numberOfLines={1}>
                        {sub.device_id || 'Unknown'}
                      </Text>
                    </View>
                    <View style={styles.metaItem}>
                      <Text style={styles.metaLabel}>Payment</Text>
                      <Text style={styles.metaValue}>
                        ₹{Number(sub.final_amount_inr || 0).toFixed(0)} ({sub.payment_method.toUpperCase()})
                        {sub.promo_code ? ` • ${sub.promo_code}` : ''}
                      </Text>
                    </View>
                    <View style={styles.metaItem}>
                      <Text style={styles.metaLabel}>Ends On</Text>
                      <Text style={styles.metaValue}>{formatDate(sub.expires_at)}</Text>
                    </View>
                    <View style={styles.metaItem}>
                      <Text style={styles.metaLabel}>Remaining</Text>
                      <Text style={[styles.metaValue, { color: rem.color, fontWeight: '800' }]}>
                        {rem.label}
                      </Text>
                    </View>
                  </View>

                  {sub.transaction_ref ? (
                    <Text style={styles.utrText}>UTR / Ref: {sub.transaction_ref}</Text>
                  ) : null}
                </Animated.View>
              );
            })
          )
        )}

        <BottomSpacing space={60} />
      </ScrollView>
      {/* Device Details & Admin Promo Modal */}
      <Modal
        visible={Boolean(selectedDevice)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedDevice(null)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setSelectedDevice(null)} />
          <View style={styles.modalSheet}>
            <View style={styles.modalDragHandle} />

            {selectedDevice && (() => {
              const selectedSub = findDeviceSubscription(selectedDevice, subscribers);
              const redeemedPromo = promoCodes.find(
                (p) => p.redeemed_by_device_id && p.redeemed_by_device_id === selectedDevice.device_id
              );
              const mode = getDeviceModeInfo(selectedDevice, selectedSub);
              const isTrialEnded = mode.label === 'EXPIRED';
              const subRem = calculateRemainingDays(selectedSub?.expires_at);
              return (
                <ScrollView
                  style={{ flexShrink: 1 }}
                  nestedScrollEnabled
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={styles.modalScrollContent}
                  keyboardShouldPersistTaps="handled"
                >
                  {/* Modern Profile Hero Card */}
                  <LinearGradient
                    colors={[`${mode.color}28`, 'rgba(22, 24, 36, 0.98)', 'rgba(14, 15, 22, 0.99)']}
                    start={{ x: 0.1, y: 0 }}
                    end={{ x: 0.9, y: 1 }}
                    style={[styles.profileHeroCard, { borderColor: `${mode.color}40` }]}
                  >
                    <View style={styles.modalTopBarRow}>
                      <View style={styles.modalStatusRow}>
                        <View style={[styles.modePill, { backgroundColor: `${mode.color}24`, borderColor: `${mode.color}66` }]}>
                          <Ionicons name={mode.icon} size={12} color={mode.color} />
                          <Text style={[styles.modePillText, { color: mode.color }]}>{mode.label}</Text>
                        </View>
                        <Text style={[styles.modalStatusSub, { color: mode.color }]}>{mode.subLabel}</Text>
                      </View>
                      <TouchableOpacity
                        style={styles.modalCloseBtn}
                        onPress={() => setSelectedDevice(null)}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="close" size={18} color="#FFFFFF" />
                      </TouchableOpacity>
                    </View>

                    {/* Centered Avatar & Identity */}
                    <View style={styles.profileIdentityWrap}>
                      <View style={styles.profileAvatarOuter}>
                        <LinearGradient
                          colors={[mode.color, `${mode.color}55`, 'rgba(255,255,255,0.14)']}
                          start={{ x: 0, y: 0 }}
                          end={{ x: 1, y: 1 }}
                          style={styles.profileAvatarRing}
                        >
                          <View style={styles.profileAvatarInner}>
                            {selectedDevice.username ? (
                              <Text style={[styles.profileAvatarInitial, { color: mode.color }]}>
                                {selectedDevice.username.trim().charAt(0).toUpperCase()}
                              </Text>
                            ) : (
                              <Ionicons name="phone-portrait" size={30} color={mode.color} />
                            )}
                          </View>
                        </LinearGradient>
                        <View style={[styles.profileStatusDot, { backgroundColor: mode.color }]} />
                      </View>

                      <Text style={styles.profileDisplayName} selectable>
                        {selectedDevice.username || selectedDevice.device_model || 'Android Device'}
                      </Text>

                      <Text style={styles.profileDeviceSubtitle}>
                        {selectedDevice.username
                          ? selectedDevice.device_model || 'Android Device'
                          : 'Guest Device Profile'}
                      </Text>

                      <View style={styles.profileEmailPill}>
                        <Ionicons
                          name="mail-outline"
                          size={12}
                          color={selectedDevice.email ? '#D1D1D6' : '#6E6E73'}
                        />
                        <Text
                          style={[
                            styles.profileEmailText,
                            !selectedDevice.email && { color: '#6E6E73' },
                          ]}
                          selectable
                        >
                          {selectedDevice.email || 'No email linked'}
                        </Text>
                      </View>

                      <View style={styles.profileBadgesRow}>
                        <View style={styles.modalMetaChip}>
                          <Text style={styles.modalMetaChipText}>
                            {(selectedDevice.platform || 'android').toUpperCase()}
                          </Text>
                        </View>
                        {selectedDevice.os_version ? (
                          <View style={styles.modalMetaChip}>
                            <Text style={styles.modalMetaChipText}>
                              OS {selectedDevice.os_version}
                            </Text>
                          </View>
                        ) : null}
                        <View style={styles.modalMetaChip}>
                          <Text style={styles.modalMetaChipText}>
                            v{selectedDevice.app_version || '1.0.0'}
                          </Text>
                        </View>
                      </View>
                    </View>
                  </LinearGradient>

                  {/* 3-Column Quick Stats Bento Row */}
                  <View style={styles.profileStatsRow}>
                    <View style={styles.profileStatCard}>
                      <View style={[styles.profileStatIconBox, { backgroundColor: 'rgba(10, 132, 255, 0.14)' }]}>
                        <Ionicons name="pulse-outline" size={16} color="#0A84FF" />
                      </View>
                      <Text style={styles.profileStatValue}>{selectedDevice.open_count ?? 1}</Text>
                      <Text style={styles.profileStatLabel}>Total Opens</Text>
                    </View>

                    <View style={styles.profileStatCard}>
                      <View style={[styles.profileStatIconBox, { backgroundColor: 'rgba(191, 90, 242, 0.14)' }]}>
                        <Ionicons name="time-outline" size={16} color="#BF5AF2" />
                      </View>
                      <Text style={styles.profileStatValue} numberOfLines={1}>
                        {formatRelativeTime(selectedDevice.last_opened_at)}
                      </Text>
                      <Text style={styles.profileStatLabel}>Last Active</Text>
                    </View>

                    <View style={styles.profileStatCard}>
                      <View style={[styles.profileStatIconBox, { backgroundColor: `${mode.color}20` }]}>
                        <Ionicons name={mode.icon} size={16} color={mode.color} />
                      </View>
                      <Text style={[styles.profileStatValue, { color: mode.color }]} numberOfLines={1}>
                        {mode.subLabel}
                      </Text>
                      <Text style={styles.profileStatLabel}>Pass Status</Text>
                    </View>
                  </View>

                  {/* Monthly Pass / Subscription Card (shown when subscribed or linked subscription exists) */}
                  {(selectedDevice.is_subscribed || selectedSub) && (
                    <View style={styles.profileSectionCard}>
                      <View style={styles.profileSectionHeader}>
                        <Ionicons name="card-outline" size={14} color="#30D158" />
                        <Text style={styles.profileSectionTitle}>MONTHLY PASS</Text>
                      </View>
                      <View style={styles.profileGrid}>
                        <View style={styles.profileGridTile}>
                          <View style={styles.profileGridTileTop}>
                            <Ionicons name="checkmark-circle-outline" size={13} color={subRem.days === 0 ? '#FF453A' : '#30D158'} />
                            <Text style={styles.profileGridLabel}>Monthly Pass</Text>
                          </View>
                          <Text style={[styles.profileGridValue, { color: subRem.days === 0 ? '#FF453A' : '#30D158' }]}>
                            {subRem.days === 0 ? 'Ended' : 'Enabled'}
                          </Text>
                        </View>

                        <View style={styles.profileGridTile}>
                          <View style={styles.profileGridTileTop}>
                            <Ionicons name="ribbon-outline" size={13} color="#0A84FF" />
                            <Text style={styles.profileGridLabel}>Plan</Text>
                          </View>
                          <Text style={styles.profileGridValue}>
                            {selectedSub?.plan_name || 'Monthly Plan'}
                          </Text>
                        </View>

                        <View style={styles.profileGridTile}>
                          <View style={styles.profileGridTileTop}>
                            <Ionicons name="calendar-outline" size={13} color="#FFB800" />
                            <Text style={styles.profileGridLabel}>Started</Text>
                          </View>
                          <Text style={styles.profileGridValue}>
                            {formatDateTime(selectedSub?.subscribed_at)}
                          </Text>
                        </View>

                        <View style={styles.profileGridTile}>
                          <View style={styles.profileGridTileTop}>
                            <Ionicons name="hourglass-outline" size={13} color={subRem.color} />
                            <Text style={styles.profileGridLabel}>Package Ends</Text>
                          </View>
                          <Text style={[styles.profileGridValue, { color: subRem.color }]}>
                            {selectedSub?.expires_at
                              ? `${formatDateTime(selectedSub.expires_at)} (${subRem.label})`
                              : 'No expiry set'}
                          </Text>
                        </View>
                      </View>
                    </View>
                  )}

                  {/* Animated Device Journey Timeline (Start, Trial Ended, Promo Applied, Package Ends) */}
                  <DeviceJourneyTimeline
                    dev={selectedDevice}
                    subscription={selectedSub}
                    redeemedPromo={redeemedPromo}
                  />

                  {/* Hardware ID Badge Card */}
                  <View style={styles.profileSectionCard}>
                    <View style={styles.profileSectionHeader}>
                      <Ionicons name="hardware-chip-outline" size={14} color="#A1A1AA" />
                      <Text style={styles.profileSectionTitle}>HARDWARE ID</Text>
                    </View>
                    <View style={styles.profileIdBox}>
                      <Text style={styles.profileIdText} selectable>
                        {selectedDevice.device_id}
                      </Text>
                    </View>
                  </View>

                  {/* Block / Unblock Device Action */}
                  <TouchableOpacity
                    style={[
                      styles.blockDeviceBtn,
                      selectedDevice.is_blocked
                        ? { backgroundColor: 'rgba(48, 209, 88, 0.14)', borderColor: 'rgba(48, 209, 88, 0.45)' }
                        : { backgroundColor: 'rgba(255, 69, 58, 0.14)', borderColor: 'rgba(255, 69, 58, 0.45)' },
                    ]}
                    onPress={() => handleToggleBlockDevice(selectedDevice)}
                    disabled={isBlockingDevice}
                    activeOpacity={0.8}
                  >
                    {isBlockingDevice ? (
                      <ActivityIndicator size="small" color={selectedDevice.is_blocked ? '#30D158' : '#FF453A'} />
                    ) : (
                      <>
                        <Ionicons
                          name={selectedDevice.is_blocked ? 'checkmark-circle-outline' : 'ban-outline'}
                          size={18}
                          color={selectedDevice.is_blocked ? '#30D158' : '#FF453A'}
                        />
                        <Text
                          style={[
                            styles.blockDeviceBtnText,
                            { color: selectedDevice.is_blocked ? '#30D158' : '#FF453A' },
                          ]}
                        >
                          {selectedDevice.is_blocked ? 'Unblock Device' : 'Block Device'}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>

                  {/* Admin-Only Promo Code Section when not subscribed */}
                  {!selectedDevice.is_subscribed && (
                    <View style={styles.adminPromoSection}>
                      <View style={styles.adminPromoHeader}>
                        <View style={styles.adminPromoTitleRow}>
                          <Ionicons name="pricetag" size={15} color={theme.primary} />
                          <Text style={styles.adminPromoTitle}>
                            {isTrialEnded ? 'Trial Ended — Apply Promo Code' : 'Admin Promo Activation'}
                          </Text>
                        </View>
                        <View style={styles.adminBadge}>
                          <Text style={styles.adminBadgeText}>ADMIN ONLY</Text>
                        </View>
                      </View>

                      <Text style={styles.adminPromoHint}>
                        Apply an active single-use promo code to activate a 30-day subscription for this device.
                      </Text>

                      <View style={styles.adminPromoInputRow}>
                        <View style={[styles.inputWithIcon, { flex: 1, height: 42 }]}>
                          <Ionicons name="pricetag-outline" size={16} color="#8E8E93" />
                          <TextInput
                            style={styles.inputInner}
                            placeholder="Enter promo code (e.g. FREE100)"
                            placeholderTextColor="#6E6E73"
                            value={devicePromoCode}
                            onChangeText={setDevicePromoCode}
                            autoCapitalize="characters"
                          />
                        </View>
                        <TouchableOpacity
                          style={[styles.adminApplyBtn, { backgroundColor: theme.primary }]}
                          onPress={() => handleApplyPromoToDevice()}
                          disabled={isApplyingPromo}
                          activeOpacity={0.8}
                        >
                          {isApplyingPromo ? (
                            <ActivityIndicator size="small" color="#000000" />
                          ) : (
                            <Text style={styles.adminApplyBtnText}>Apply</Text>
                          )}
                        </TouchableOpacity>
                      </View>

                      {availablePromoList.length > 0 && (
                        <View style={styles.quickPromosWrap}>
                          <Text style={styles.quickPromosLabel}>Available Codes (tap to select):</Text>
                          <View style={styles.quickPromosRow}>
                            {availablePromoList.slice(0, 8).map((p) => {
                              const isSelected = devicePromoCode.trim().toUpperCase() === (p.code || '').toUpperCase();
                              return (
                                <TouchableOpacity
                                  key={p.id}
                                  style={[
                                    styles.quickPromoChip,
                                    isSelected && {
                                      backgroundColor: `${theme.primary}26`,
                                      borderColor: theme.primary,
                                    },
                                  ]}
                                  onPress={() => {
                                    triggerHaptic();
                                    setDevicePromoCode(p.code);
                                    setDevicePromoMsg(null);
                                  }}
                                  disabled={isApplyingPromo}
                                  activeOpacity={0.75}
                                >
                                  <Text
                                    style={[
                                      styles.quickPromoChipText,
                                      isSelected && { color: theme.primary },
                                    ]}
                                  >
                                    {p.code}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        </View>
                      )}

                                            {selectedPromoObj && (() => {
                        const benefit = formatPromoBenefit(selectedPromoObj);
                        return (
                          <View style={styles.selectedPromoCard}>
                            <View style={styles.selectedPromoTop}>
                              <View style={styles.selectedPromoBadge}>
                                <Ionicons name={benefit.isDays ? 'calendar-outline' : 'pricetag-outline'} size={15} color="#30D158" />
                                <Text style={styles.selectedPromoDays}>{benefit.detail}</Text>
                              </View>
                              <Text style={styles.selectedPromoDiscount}>{selectedPromoObj.code}</Text>
                            </View>
                            <Text style={styles.selectedPromoSub}>
                              {benefit.isDays
                                ? `Activates ${benefit.detail.toLowerCase()} for this device`
                                : selectedPromoObj.expires_at
                                ? `Expires on ${formatDate(selectedPromoObj.expires_at)}`
                                : 'Single-use promo code'}
                            </Text>
                          </View>
                        );
                      })()}

                      {devicePromoMsg && (
                        <View
                          style={[
                            styles.promoResultBanner,
                            {
                              backgroundColor: devicePromoMsg.ok ? 'rgba(48, 209, 88, 0.14)' : 'rgba(255, 69, 58, 0.14)',
                              borderColor: devicePromoMsg.ok ? 'rgba(48, 209, 88, 0.4)' : 'rgba(255, 69, 58, 0.4)',
                            },
                          ]}
                        >
                          <Ionicons
                            name={devicePromoMsg.ok ? 'checkmark-circle' : 'alert-circle'}
                            size={16}
                            color={devicePromoMsg.ok ? '#30D158' : '#FF453A'}
                          />
                          <Text
                            style={[
                              styles.promoResultText,
                              { color: devicePromoMsg.ok ? '#30D158' : '#FF453A' },
                            ]}
                          >
                            {devicePromoMsg.text}
                          </Text>
                        </View>
                      )}
                    </View>
                  )}
                </ScrollView>
              );
            })()}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({

  wizardDeviceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
    borderRadius: 18,
    paddingVertical: 14,
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  wizardIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wizardTextWrap: {
    flex: 1,
  },
  wizardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  wizardTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#FFFFFF',
    flexShrink: 1,
  },
  wizardIndexText: {
    fontSize: 11,
    fontWeight: '800',
    opacity: 0.9,
  },
  wizardSubtitle: {
    fontSize: 12.5,
    color: '#9CA3AF',
    lineHeight: 17,
    marginBottom: 6,
  },
  wizardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  wizardMetaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  wizardMetaChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#9CA3AF',
  },
  wizardSubStatus: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  wizardTrailingCol: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  wizardPillBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
  },
  wizardPillBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  blockDeviceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 44,
    borderRadius: 13,
    borderWidth: 1,
    marginBottom: 14,
  },
  blockDeviceBtnText: {
    fontSize: 14,
    fontWeight: '800',
  },
  container: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleWrap: { alignItems: 'center' },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#8E8E93',
    marginTop: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
  },
  heroStatsCard: {
    flexDirection: 'row',
    borderRadius: 20,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 10,
    marginBottom: 14,
  },
  heroStatItem: {
    flex: 1,
    alignItems: 'center',
  },
  heroStatIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  statValue: {
    fontSize: 16,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  statLabel: {
    fontSize: 10.5,
    color: '#8E8E93',
    marginTop: 2,
    fontWeight: '600',
  },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
  },
  tabBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#C7C7CC',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(10, 10, 16, 0.85)',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    height: 44,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  searchInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 13.5,
  },
  errorBanner: {
    color: '#FF453A',
    fontSize: 13,
    marginBottom: 12,
  },
  loadingWrap: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    color: '#8E8E93',
    fontSize: 13,
  },
  emptyBox: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 8,
  },
  emptyText: {
    color: '#8E8E93',
    fontSize: 14,
  },
  deviceCard: {
    backgroundColor: '#13131A',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    padding: 14,
    marginBottom: 10,
  },
  deviceHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  deviceTitleWrap: {
    flex: 1,
  },
  deviceTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  deviceHighlightStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.06)',
  },
  serialAndIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginRight: 10,
  },
  serialBadge: {
    minWidth: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  serialText: {
    fontSize: 11,
    fontWeight: '800',
  },
  mobileIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deviceSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  deviceSubText: {
    fontSize: 12,
    color: '#A1A1AA',
    fontWeight: '500',
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  modePillText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  expandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  modeSubText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  expandedSection: {
    marginTop: 10,
  },
  expandedDivider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.07)',
    marginBottom: 10,
  },
  detailTilesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  detailTile: {
    width: '48.5%',
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    padding: 9,
  },
  recordCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
    padding: 14,
    marginBottom: 10,
  },
  recordTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  recordName: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  recordEmail: {
    fontSize: 12,
    color: '#8E8E93',
    marginTop: 2,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metaItem: {
    width: '47%',
  },
  metaLabel: {
    fontSize: 10.5,
    color: '#8E8E93',
    fontWeight: '600',
  },
  metaValue: {
    fontSize: 12,
    color: '#E5E5EA',
    fontWeight: '600',
    marginTop: 1,
  },
  linkedUserBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.06)',
  },
  linkedUserText: {
    fontSize: 12,
    color: '#30D158',
    fontWeight: '600',
  },
  utrText: {
    fontSize: 11,
    color: '#8E8E93',
    marginTop: 8,
  },
  createPromoCard: {
    backgroundColor: '#13131A',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    padding: 14,
    marginBottom: 12,
  },
  createPromoTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 10,
  },
  createPromoRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  createInput: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    height: 40,
    paddingHorizontal: 10,
    color: '#FFFFFF',
    fontSize: 13,
  },
  smallLabel: {
    fontSize: 10.5,
    color: '#8E8E93',
    marginBottom: 4,
  },
  genBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  createBtn: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#000000',
  },
  promoActionMsg: {
    fontSize: 12,
    color: '#30D158',
    marginTop: 8,
    fontWeight: '600',
  },
  promoCodeTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.6,
  },
  redemptionBox: {
    marginTop: 6,
    padding: 8,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 69, 58, 0.08)',
  },
  redemptionText: {
    fontSize: 11.5,
    color: '#FF9F0A',
  },
  deviceOsSub: {
    fontSize: 11,
    color: '#8E8E93',
    marginTop: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#12131B',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    paddingTop: 10,
    maxHeight: '88%',
  },
  modalDragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    alignSelf: 'center',
    marginBottom: 14,
  },
  modalScrollContent: {
    paddingHorizontal: 18,
    paddingBottom: 34,
  },

  profileHeroCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    marginBottom: 12,
  },
  profileIdentityWrap: {
    alignItems: 'center',
    paddingTop: 4,
    paddingBottom: 6,
  },
  profileAvatarOuter: {
    position: 'relative',
    marginBottom: 12,
  },
  profileAvatarRing: {
    width: 76,
    height: 76,
    borderRadius: 38,
    padding: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarInner: {
    width: '100%',
    height: '100%',
    borderRadius: 36,
    backgroundColor: '#131520',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarInitial: {
    fontSize: 30,
    fontWeight: '800',
  },
  profileStatusDot: {
    position: 'absolute',
    bottom: 3,
    right: 3,
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 3,
    borderColor: '#131520',
  },
  profileDisplayName: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  profileDeviceSubtitle: {
    color: '#A1A1AA',
    fontSize: 13,
    fontWeight: '500',
    marginTop: 2,
    textAlign: 'center',
  },
  profileEmailPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
  },
  profileEmailText: {
    color: '#E4E4E7',
    fontSize: 12,
    fontWeight: '500',
  },
  profileBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
    marginTop: 12,
  },
  profileStatsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  profileStatCard: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  profileStatIconBox: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  profileStatValue: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'center',
  },
  profileStatLabel: {
    color: '#8E8E93',
    fontSize: 10.5,
    fontWeight: '600',
    marginTop: 2,
  },
  profileSectionCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    padding: 14,
    marginBottom: 12,
  },
  profileSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  profileSectionTitle: {
    color: '#A1A1AA',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  profileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  profileGridTile: {
    width: '48.5%',
    backgroundColor: 'rgba(0, 0, 0, 0.24)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
    padding: 10,
  },
  profileGridTileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 4,
  },
  profileGridLabel: {
    color: '#8E8E93',
    fontSize: 11,
    fontWeight: '600',
  },
  profileGridValue: {
    color: '#F4F4F5',
    fontSize: 12.5,
    fontWeight: '700',
    lineHeight: 17,
  },
  profileIdBox: {
    backgroundColor: 'rgba(0, 0, 0, 0.28)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.07)',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  profileIdText: {
    color: '#D4D4D8',
    fontSize: 12.5,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  modalHeaderCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
  },
  modalHeaderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  modalIconBox: {
    width: 44,
    height: 44,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalDeviceName: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  modalDeviceMeta: {
    color: '#A1A1AA',
    fontSize: 12,
    marginTop: 2,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  modalStatusSub: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  adminPromoSection: {
    marginTop: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
    padding: 14,
  },
  adminPromoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  adminPromoTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  adminPromoTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  timelineList: {
    marginTop: 2,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  timelineRailCol: {
    width: 32,
    alignItems: 'center',
  },
  timelineNodeWrap: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineNodeHalo: {
    position: 'absolute',
    width: 26,
    height: 26,
    borderRadius: 13,
  },
  timelineNodeCore: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineConnector: {
    width: 2,
    flex: 1,
    minHeight: 16,
    borderRadius: 1,
    marginVertical: 3,
  },
  timelineCard: {
    flex: 1,
    marginLeft: 10,
    marginBottom: 10,
    padding: 11,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.07)',
  },
  timelineCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 3,
  },
  timelineTitle: {
    color: '#A1A1AA',
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  timelineBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  timelineBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  timelineTimestamp: {
    fontSize: 13,
    fontWeight: '700',
  },
  timelineSubtitle: {
    color: '#8E8E93',
    fontSize: 11.5,
    marginTop: 2,
  },
  adminBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 159, 10, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 159, 10, 0.4)',
  },
  adminBadgeText: {
    color: '#FF9F0A',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  adminPromoHint: {
    color: '#8E8E93',
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 12,
  },
  adminPromoInputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  adminPromoInput: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: 12,
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  adminApplyBtn: {
    height: 42,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  adminApplyBtnText: {
    color: '#000000',
    fontSize: 13.5,
    fontWeight: '800',
  },
  quickPromosWrap: {
    marginTop: 12,
  },
  quickPromosLabel: {
    color: '#A1A1AA',
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 8,
  },
  quickPromosRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  quickPromoChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  quickPromoChipText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  promoResultBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  promoResultText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  selectedPromoCard: {
    marginTop: 12,
    padding: 11,
    borderRadius: 12,
    backgroundColor: 'rgba(48, 209, 88, 0.09)',
    borderWidth: 1,
    borderColor: 'rgba(48, 209, 88, 0.28)',
  },
  selectedPromoTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  selectedPromoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  selectedPromoDays: {
    color: '#30D158',
    fontSize: 13,
    fontWeight: '800',
  },
  selectedPromoDiscount: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  selectedPromoSub: {
    color: '#A1A1AA',
    fontSize: 11.5,
  },
  modalTopBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalDeviceHeroRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  modalMetaBadgesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  modalMetaChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  modalMetaChipText: {
    color: '#E4E4E7',
    fontSize: 11.5,
    fontWeight: '600',
  },
  modalInfoCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  modalInfoRow: {
    paddingVertical: 10,
    gap: 4,
  },
  modalInfoLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  modalInfoLabel: {
    color: '#8E8E93',
    fontSize: 11.5,
    fontWeight: '600',
  },
  modalInfoValue: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '600',
    paddingLeft: 21,
    lineHeight: 19,
  },
  modalInfoDivider: {
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  durationPresetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  durationChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  durationChipText: {
    color: '#D1D1D6',
    fontSize: 12,
    fontWeight: '700',
  },
  promoFilterRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  promoFilterPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
  },
  promoFilterText: {
    color: '#A1A1AA',
    fontSize: 12,
    fontWeight: '700',
  },
  promoRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  promoIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(10, 132, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(10, 132, 255, 0.32)',
  },
  promoCardFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
  },
  promoActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(10, 132, 255, 0.10)',
    borderWidth: 1,
    borderColor: 'rgba(10, 132, 255, 0.32)',
  },
  promoActionBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  editActiveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
  },
  editActiveLabel: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '600',
  },
  durationScrollRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: 8,
  },
  inputWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    borderRadius: 11,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: 11,
  },
  inputInner: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '600',
    paddingVertical: 0,
  },
  promoModernOuter: {
    marginBottom: 10,
    borderRadius: 16,
    overflow: 'hidden',
  },
  promoModernCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
  },
  promoModernTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  promoTicketIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promoModernCode: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  promoMetaPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  promoMetaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  promoMetaPillText: {
    color: '#D1D1D6',
    fontSize: 11.5,
    fontWeight: '600',
  },
  promoRedeemStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 159, 10, 0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255, 159, 10, 0.25)',
  },
});
