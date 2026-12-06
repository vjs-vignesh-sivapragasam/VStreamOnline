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
  Layout,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import { Text, View, StatusBar } from '@/components/Themed';
import BlurGradientBackground from '@/components/BlurGradientBackground';
import BottomSpacing from '@/components/BottomSpacing';
import { useTheme } from '@/contexts/ThemeContext';
import { isHapticsSupported } from '@/utils/platform';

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

interface PromoCodeRow {
  id: string;
  code: string;
  discount_percent: number;
  discount_amount_inr: number;
  max_uses: number;
  used_count: number;
  active: boolean;
  redeemed_by_device_id?: string | null;
  redeemed_by_email?: string | null;
  redeemed_at?: string | null;
  expires_at?: string | null;
  created_at: string;
}

function getSupabaseConfig(): { url: string; anonKey: string } | null {
  const url = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').trim().replace(/\/$/, '');
  const anonKey = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  if (!url || !anonKey) return null;
  return { url, anonKey };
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

function getDeviceModeInfo(dev: DeviceRow): {
  label: string;
  color: string;
  subLabel: string;
  icon: keyof typeof Ionicons.glyphMap;
} {
  if (dev.is_subscribed) {
    return {
      label: 'PAID',
      color: '#30D158',
      subLabel: 'Monthly Pass',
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

const DeviceListCard = React.memo(({
  dev,
  index,
  onSelect,
  primaryColor,
}: {
  dev: DeviceRow;
  index: number;
  onSelect: (dev: DeviceRow) => void;
  primaryColor: string;
}) => {
  const scale = useSharedValue(1);
  const mode = getDeviceModeInfo(dev);
  const relLast = formatRelativeTime(dev.last_opened_at);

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
        style={styles.deviceCard}
        onPressIn={() => {
          scale.value = withSpring(0.975, { damping: 16, stiffness: 300 });
        }}
        onPressOut={() => {
          scale.value = withSpring(1, { damping: 16, stiffness: 300 });
        }}
        onPress={() => onSelect(dev)}
      >
        <View style={styles.deviceHeaderRow}>
          <View style={[styles.serialBadge, { backgroundColor: `${primaryColor}20`, borderColor: `${primaryColor}50` }]}>
            <Text style={[styles.serialText, { color: primaryColor }]}>#{index + 1}</Text>
          </View>
          <View style={[styles.mobileIconBox, { backgroundColor: `${mode.color}18`, borderColor: `${mode.color}40` }]}>
            <Ionicons name="phone-portrait-outline" size={17} color={mode.color} />
          </View>
          <View style={styles.deviceTitleWrap}>
            <Text style={styles.deviceTitle} numberOfLines={1}>
              {dev.device_model || 'Android Device'}
            </Text>
            <Text style={styles.deviceOsSub} numberOfLines={1}>
              {(dev.platform || 'android').toUpperCase()} {dev.os_version ? `• OS ${dev.os_version}` : ''}
            </Text>
          </View>
          <View style={[styles.modePill, { backgroundColor: `${mode.color}1E`, borderColor: `${mode.color}66` }]}>
            <Ionicons name={mode.icon} size={11} color={mode.color} />
            <Text style={[styles.modePillText, { color: mode.color }]}>{mode.label}</Text>
          </View>
        </View>

        <View style={styles.deviceHighlightStrip}>
          <View style={styles.deviceSubRow}>
            <Ionicons name="time-outline" size={13} color="#8E8E93" />
            <Text style={styles.deviceSubText}>
              Last used {relLast} • {dev.open_count ?? 1} opens
            </Text>
          </View>
          <View style={styles.expandRow}>
            <Text style={[styles.modeSubText, { color: mode.color }]}>{mode.subLabel}</Text>
            <Ionicons name="chevron-forward" size={15} color="#8E8E93" />
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
});

export default function AdminSubscribersScreen() {
  const { theme } = useTheme();
  const [activeTab, setActiveTab] = useState<'devices' | 'subscribers' | 'promos'>('devices');
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [subscribers, setSubscribers] = useState<SubscriberRow[]>([]);
  const [promoCodes, setPromoCodes] = useState<PromoCodeRow[]>([]);
  const [selectedDevice, setSelectedDevice] = useState<DeviceRow | null>(null);
  const [devicePromoCode, setDevicePromoCode] = useState('');
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);
  const [devicePromoMsg, setDevicePromoMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create promo form
  const [newPromoCode, setNewPromoCode] = useState('');
  const [newPromoDays, setNewPromoDays] = useState('30');
  const [newPromoUnlimited, setNewPromoUnlimited] = useState(false);
  const [isCreatingPromo, setIsCreatingPromo] = useState(false);
  const [promoActionMsg, setPromoActionMsg] = useState<string | null>(null);
  const [promoFilter, setPromoFilter] = useState<'all' | 'available' | 'redeemed'>('all');
  const [editingPromo, setEditingPromo] = useState<PromoCodeRow | null>(null);
  const [editPromoCode, setEditPromoCode] = useState('');
  const [editPromoDays, setEditPromoDays] = useState('30');
  const [editPromoUnlimited, setEditPromoUnlimited] = useState(false);
  const [editPromoActive, setEditPromoActive] = useState(true);
  const [isSavingPromoEdit, setIsSavingPromoEdit] = useState(false);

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
      const promoDays = promo.expires_at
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

  const handleGenerateRandomCode = () => {
    const suffix = Math.random().toString(36).substring(2, 7).toUpperCase();
    setNewPromoCode(`PASS${suffix}`);
  };

  const handleCreatePromo = async () => {
    await triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    const code = newPromoCode.trim().toUpperCase();
    if (!code) {
      setPromoActionMsg('Enter or generate a promo code.');
      return;
    }
    const cfg = getSupabaseConfig();
    if (!cfg) {
      setPromoActionMsg('Supabase is not configured.');
      return;
    }

    setIsCreatingPromo(true);
    setPromoActionMsg(null);
    try {
      const res = await fetch(`${cfg.url}/rest/v1/promoCodeDetails`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          code,
          discount_amount_inr: 0,
          discount_percent: 100,
          expires_at: newPromoUnlimited
            ? null
            : new Date(Date.now() + Math.max(1, parseInt(newPromoDays, 10) || 30) * 24 * 60 * 60 * 1000).toISOString(),
          max_uses: 1,
          used_count: 0,
          active: true,
        }),
      });
      if (res.ok) {
        setNewPromoCode('');
        setPromoActionMsg(`Created ${code} (${newPromoUnlimited ? 'Unlimited' : `${Math.max(1, parseInt(newPromoDays, 10) || 30)} days`})!`);
        fetchAdminData();
      } else {
        const text = await res.text();
        setPromoActionMsg(`Could not create code: ${text}`);
      }
    } catch {
      setPromoActionMsg('Network error creating promo code.');
    } finally {
      setIsCreatingPromo(false);
    }
  };

  const handleOpenEditPromo = (promo: PromoCodeRow) => {
    triggerHaptic();
    setEditingPromo(promo);
    setEditPromoCode(promo.code || '');
    setEditPromoActive(Boolean(promo.active));
    if (!promo.expires_at) {
      setEditPromoUnlimited(true);
      setEditPromoDays('30');
    } else {
      setEditPromoUnlimited(false);
      const daysLeft = Math.max(1, Math.ceil((new Date(promo.expires_at).getTime() - Date.now()) / (1000 * 60 * 60 * 24)));
      setEditPromoDays(String(daysLeft));
    }
  };

  const handleSaveEditPromo = async () => {
    if (!editingPromo) return;
    await triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    const code = editPromoCode.trim().toUpperCase();
    if (!code) {
      setPromoActionMsg('Promo code cannot be empty.');
      return;
    }
    const cfg = getSupabaseConfig();
    if (!cfg) return;

    setIsSavingPromoEdit(true);
    try {
      const res = await fetch(`${cfg.url}/rest/v1/promoCodeDetails?id=eq.${editingPromo.id}`, {
        method: 'PATCH',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          code,
          active: editPromoActive,
          expires_at: editPromoUnlimited
            ? null
            : new Date(Date.now() + Math.max(1, parseInt(editPromoDays, 10) || 30) * 24 * 60 * 60 * 1000).toISOString(),
        }),
      });
      if (res.ok) {
        setPromoActionMsg(`Updated ${code}!`);
        setEditingPromo(null);
        fetchAdminData();
      } else {
        const txt = await res.text();
        setPromoActionMsg(`Failed to update promo: ${txt}`);
      }
    } catch {
      setPromoActionMsg('Network error updating promo code.');
    } finally {
      setIsSavingPromoEdit(false);
    }
  };

  const handleDeletePromo = (promo: PromoCodeRow) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      'Delete Promo Code',
      `Are you sure you want to delete "${promo.code}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const cfg = getSupabaseConfig();
            if (!cfg) return;
            try {
              const res = await fetch(`${cfg.url}/rest/v1/promoCodeDetails?id=eq.${promo.id}`, {
                method: 'DELETE',
                headers: {
                  apikey: cfg.anonKey,
                  Authorization: `Bearer ${cfg.anonKey}`,
                },
              });
              if (res.ok) {
                setPromoCodes((prev) => prev.filter((item) => item.id !== promo.id));
                setPromoActionMsg(`Deleted promo code ${promo.code}.`);
              } else {
                setPromoActionMsg('Failed to delete promo code.');
              }
            } catch {
              setPromoActionMsg('Network error deleting promo code.');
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

  const promoCounts = useMemo(() => {
    let available = 0;
    let redeemed = 0;
    for (const p of promoCodes) {
      const isUsed = !p.active || p.used_count >= p.max_uses || Boolean(p.redeemed_by_device_id);
      if (isUsed) redeemed += 1;
      else available += 1;
    }
    return { all: promoCodes.length, available, redeemed };
  }, [promoCodes]);

  const filteredPromos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return promoCodes.filter((p) => {
      const isUsed = !p.active || p.used_count >= p.max_uses || Boolean(p.redeemed_by_device_id);
      if (promoFilter === 'available' && isUsed) return false;
      if (promoFilter === 'redeemed' && !isUsed) return false;
      if (!q) return true;
      return (
        (p.code || '').toLowerCase().includes(q) ||
        (p.redeemed_by_email || '').toLowerCase().includes(q) ||
        (p.redeemed_by_device_id || '').toLowerCase().includes(q)
      );
    });
  }, [promoCodes, searchQuery, promoFilter]);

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

          <TouchableOpacity
            style={[
              styles.tabBtn,
              activeTab === 'promos' && { backgroundColor: theme.primary, borderColor: theme.primary },
            ]}
            onPress={() => setActiveTab('promos')}
            activeOpacity={0.8}
          >
            <Ionicons
              name="pricetag-outline"
              size={15}
              color={activeTab === 'promos' ? '#000000' : '#C7C7CC'}
            />
            <Text style={[styles.tabBtnText, activeTab === 'promos' && { color: '#000000', fontWeight: '800' }]}>
              Promos ({promoCodes.length})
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
                : activeTab === 'subscribers'
                ? 'Search username, email, device ID...'
                : 'Search promo codes...'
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

        {loading && devices.length === 0 && subscribers.length === 0 && promoCodes.length === 0 ? (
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
                index={idx}
                onSelect={handleSelectDevice}
                primaryColor={theme.primary}
              />
            ))
          )
        ) : activeTab === 'subscribers' ? (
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
        ) : (
          <View>
            {/* Generate New Single-Use Promo Code */}
            <Animated.View entering={FadeInDown.duration(260)} style={styles.createPromoCard}>
              <Text style={styles.createPromoTitle}>Create Single-Use Promo Code</Text>
              <View style={styles.createPromoRow}>
                <View style={[styles.inputWithIcon, { flex: 1 }]}>
                  <Ionicons name="pricetag-outline" size={16} color="#8E8E93" />
                  <TextInput
                    style={styles.inputInner}
                    placeholder="Code (e.g. PASS2026)"
                    placeholderTextColor="#6E6E73"
                    value={newPromoCode}
                    onChangeText={setNewPromoCode}
                    autoCapitalize="characters"
                  />
                </View>
                <TouchableOpacity style={styles.genBtn} onPress={handleGenerateRandomCode}>
                  <Ionicons name="shuffle-outline" size={18} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
              <Text style={[styles.smallLabel, { marginTop: 10, marginBottom: 6 }]}>
                Valid Duration (Days)
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.durationScrollRow}
              >
                {['7', '10', '12', '30', '90'].map((d) => {
                  const active = !newPromoUnlimited && newPromoDays === d;
                  return (
                    <TouchableOpacity
                      key={d}
                      style={[
                        styles.durationChip,
                        active && { backgroundColor: `${theme.primary}26`, borderColor: theme.primary },
                      ]}
                      onPress={() => {
                        setNewPromoUnlimited(false);
                        setNewPromoDays(d);
                      }}
                    >
                      <Text style={[styles.durationChipText, active && { color: theme.primary }]}>
                        {d} Days
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                <TouchableOpacity
                  style={[
                    styles.durationChip,
                    newPromoUnlimited && { backgroundColor: `${theme.primary}26`, borderColor: theme.primary },
                  ]}
                  onPress={() => setNewPromoUnlimited(true)}
                >
                  <Text style={[styles.durationChipText, newPromoUnlimited && { color: theme.primary }]}>
                    Unlimited
                  </Text>
                </TouchableOpacity>
              </ScrollView>

              <View style={[styles.createPromoRow, { marginTop: 10 }]}>
                <View style={[styles.inputWithIcon, { flex: 1 }, newPromoUnlimited && { opacity: 0.45 }]}>
                  <Ionicons name="calendar-outline" size={16} color="#8E8E93" />
                  <TextInput
                    style={styles.inputInner}
                    value={newPromoUnlimited ? 'Unlimited' : newPromoDays}
                    onChangeText={(txt) => {
                      setNewPromoUnlimited(false);
                      setNewPromoDays(txt.replace(/[^0-9]/g, ''));
                    }}
                    editable={!newPromoUnlimited}
                    keyboardType="numeric"
                    placeholder="Custom days (e.g. 15)"
                    placeholderTextColor="#6E6E73"
                  />
                </View>
                <TouchableOpacity
                  style={[styles.createBtn, { backgroundColor: theme.primary, marginTop: 0 }]}
                  onPress={handleCreatePromo}
                  disabled={isCreatingPromo}
                >
                  {isCreatingPromo ? (
                    <ActivityIndicator size="small" color="#000000" />
                  ) : (
                    <Text style={styles.createBtnText}>Add</Text>
                  )}
                </TouchableOpacity>
              </View>
              {promoActionMsg && <Text style={styles.promoActionMsg}>{promoActionMsg}</Text>}
            </Animated.View>

            {/* Promo Filter Pills (All / Available / Redeemed) */}
            <View style={styles.promoFilterRow}>
              {([
                { key: 'all', label: `All (${promoCounts.all})` },
                { key: 'available', label: `Available (${promoCounts.available})` },
                { key: 'redeemed', label: `Redeemed (${promoCounts.redeemed})` },
              ] as const).map((f) => {
                const active = promoFilter === f.key;
                return (
                  <TouchableOpacity
                    key={f.key}
                    style={[
                      styles.promoFilterPill,
                      active && { backgroundColor: `${theme.primary}26`, borderColor: theme.primary },
                    ]}
                    onPress={() => {
                      triggerHaptic();
                      setPromoFilter(f.key);
                    }}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.promoFilterText, active && { color: theme.primary }]}>
                      {f.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {filteredPromos.length === 0 ? (
              <View style={styles.emptyBox}>
                <Ionicons name="pricetag-outline" size={36} color="#6E6E73" />
                <Text style={styles.emptyText}>
                  {promoFilter === 'redeemed' ? 'No redeemed promo codes yet.' : 'No promo codes found.'}
                </Text>
              </View>
            ) : null}

            {filteredPromos.map((promo, idx) => {
              const isUsed =
                !promo.active ||
                promo.used_count >= promo.max_uses ||
                Boolean(promo.redeemed_by_device_id);
              const badgeColor = isUsed ? '#FF453A' : '#30D158';
              const promoDurationText = promo.expires_at
                ? calculateRemainingDays(promo.expires_at).label
                : 'Unlimited';

              return (
                <Animated.View
                  key={promo.id}
                  entering={FadeInDown.delay(Math.min(idx * 35, 250)).springify()}
                  style={styles.promoModernOuter}
                >
                  <LinearGradient
                    colors={[
                      isUsed ? 'rgba(255, 69, 58, 0.10)' : 'rgba(48, 209, 88, 0.10)',
                      'rgba(18, 20, 30, 0.96)',
                    ]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={[styles.promoModernCard, { borderColor: `${badgeColor}35` }]}
                  >
                    {/* Single Top Row: # + Icon + Code + Pill + Edit/Delete Icons */}
                    <View style={styles.promoModernTopRow}>
                      <View style={[styles.serialBadge, { backgroundColor: `${theme.primary}20`, borderColor: `${theme.primary}50` }]}>
                        <Text style={[styles.serialText, { color: theme.primary }]}>#{idx + 1}</Text>
                      </View>
                      <View style={[styles.promoTicketIconBox, { backgroundColor: `${badgeColor}1A`, borderColor: `${badgeColor}45` }]}>
                        <Ionicons name={isUsed ? 'checkmark-done-outline' : 'ticket-outline'} size={16} color={badgeColor} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.promoModernCode} numberOfLines={1}>{promo.code}</Text>
                      </View>
                      <View style={styles.promoRightActions}>
                        <View style={[styles.statusPill, { backgroundColor: `${badgeColor}1E`, borderColor: `${badgeColor}66` }]}>
                          <Text style={[styles.statusPillText, { color: badgeColor }]}>
                            {isUsed ? 'REDEEMED' : 'ACTIVE'}
                          </Text>
                        </View>
                        <TouchableOpacity
                          style={styles.promoIconBtn}
                          onPress={() => handleOpenEditPromo(promo)}
                          activeOpacity={0.75}
                          hitSlop={6}
                        >
                          <Ionicons name="create-outline" size={15} color="#0A84FF" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.promoIconBtn, { borderColor: 'rgba(255, 69, 58, 0.35)', backgroundColor: 'rgba(255, 69, 58, 0.10)' }]}
                          onPress={() => handleDeletePromo(promo)}
                          activeOpacity={0.75}
                          hitSlop={6}
                        >
                          <Ionicons name="trash-outline" size={15} color="#FF453A" />
                        </TouchableOpacity>
                      </View>
                    </View>

                    {/* Clean Metadata Pills */}
                    <View style={styles.promoMetaPillsRow}>
                      <View style={styles.promoMetaPill}>
                        <Ionicons name={promo.expires_at ? 'calendar-outline' : 'infinite-outline'} size={12} color="#A1A1AA" />
                        <Text style={styles.promoMetaPillText}>{promoDurationText}</Text>
                      </View>
                      <View style={styles.promoMetaPill}>
                        <Ionicons name="layers-outline" size={12} color="#A1A1AA" />
                        <Text style={styles.promoMetaPillText}>
                          Uses: {promo.used_count}/{promo.max_uses}
                        </Text>
                      </View>
                    </View>

                    {(promo.redeemed_by_device_id || promo.redeemed_at || isUsed) && (
                      <View style={styles.promoRedeemStrip}>
                        <Ionicons name="person-circle-outline" size={14} color="#FF9F0A" />
                        <Text style={styles.redemptionText} numberOfLines={2}>
                          {promo.redeemed_by_device_id
                            ? `${promo.redeemed_by_email || 'Device'} (${promo.redeemed_by_device_id}) • ${formatDateTime(promo.redeemed_at)}`
                            : (!promo.active ? 'Disabled by admin' : 'Fully redeemed')}
                        </Text>
                      </View>
                    )}
                  </LinearGradient>
                </Animated.View>
              );
            })}
          </View>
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
              const mode = getDeviceModeInfo(selectedDevice);
              const isTrialEnded = mode.label === 'EXPIRED';
              return (
                <ScrollView
                  style={{ flexShrink: 1 }}
                  nestedScrollEnabled
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={styles.modalScrollContent}
                  keyboardShouldPersistTaps="handled"
                >
                  {/* Modal Header Banner */}
                  <LinearGradient
                    colors={[`${mode.color}24`, 'rgba(20, 22, 32, 0.96)']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={[styles.modalHeaderCard, { borderColor: `${mode.color}45` }]}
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

                    <View style={styles.modalDeviceHeroRow}>
                      <View style={[styles.modalIconBox, { backgroundColor: `${mode.color}22`, borderColor: `${mode.color}55` }]}>
                        <Ionicons name="phone-portrait" size={24} color={mode.color} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.modalDeviceName}>
                          {selectedDevice.device_model || 'Android Device'}
                        </Text>
                        <View style={styles.modalMetaBadgesWrap}>
                          <View style={styles.modalMetaChip}>
                            <Text style={styles.modalMetaChipText}>
                              {(selectedDevice.platform || 'android').toUpperCase()}
                            </Text>
                          </View>
                          {selectedDevice.os_version ? (
                            <View style={styles.modalMetaChip}>
                              <Text style={styles.modalMetaChipText}>
                                {selectedDevice.os_version}
                              </Text>
                            </View>
                          ) : null}
                          <View style={styles.modalMetaChip}>
                            <Text style={styles.modalMetaChipText}>
                              App v{selectedDevice.app_version || '1.0.0'}
                            </Text>
                          </View>
                        </View>
                      </View>
                    </View>
                  </LinearGradient>

                  {/* Full Info Rows Card (no truncation) */}
                  <View style={styles.modalInfoCard}>
                    <View style={styles.modalInfoRow}>
                      <View style={styles.modalInfoLabelWrap}>
                        <Ionicons name="hardware-chip-outline" size={15} color="#8E8E93" />
                        <Text style={styles.modalInfoLabel}>Device ID</Text>
                      </View>
                      <Text style={styles.modalInfoValue} selectable>{selectedDevice.device_id}</Text>
                    </View>

                    <View style={styles.modalInfoDivider} />

                    <View style={styles.modalInfoRow}>
                      <View style={styles.modalInfoLabelWrap}>
                        <Ionicons name="time-outline" size={15} color="#8E8E93" />
                        <Text style={styles.modalInfoLabel}>Last Used</Text>
                      </View>
                      <Text style={styles.modalInfoValue}>
                        {formatDateTime(selectedDevice.last_opened_at)} ({formatRelativeTime(selectedDevice.last_opened_at)})
                      </Text>
                    </View>

                    <View style={styles.modalInfoDivider} />

                    <View style={styles.modalInfoRow}>
                      <View style={styles.modalInfoLabelWrap}>
                        <Ionicons name="calendar-outline" size={15} color="#8E8E93" />
                        <Text style={styles.modalInfoLabel}>First Opened</Text>
                      </View>
                      <Text style={styles.modalInfoValue}>{formatDateTime(selectedDevice.first_opened_at)}</Text>
                    </View>

                    <View style={styles.modalInfoDivider} />

                    <View style={styles.modalInfoRow}>
                      <View style={styles.modalInfoLabelWrap}>
                        <Ionicons name="pulse-outline" size={15} color="#8E8E93" />
                        <Text style={styles.modalInfoLabel}>Total Opens</Text>
                      </View>
                      <Text style={styles.modalInfoValue}>{selectedDevice.open_count ?? 1} opens</Text>
                    </View>

                    <View style={styles.modalInfoDivider} />

                    <View style={styles.modalInfoRow}>
                      <View style={styles.modalInfoLabelWrap}>
                        <Ionicons name="play-circle-outline" size={15} color="#8E8E93" />
                        <Text style={styles.modalInfoLabel}>Trial Started</Text>
                      </View>
                      <Text style={styles.modalInfoValue}>{formatDateTime(selectedDevice.trial_started_at)}</Text>
                    </View>

                    <View style={styles.modalInfoDivider} />

                    <View style={styles.modalInfoRow}>
                      <View style={styles.modalInfoLabelWrap}>
                        <Ionicons name="hourglass-outline" size={15} color={isTrialEnded ? '#FF453A' : '#8E8E93'} />
                        <Text style={styles.modalInfoLabel}>Trial Ends</Text>
                      </View>
                      <Text style={[styles.modalInfoValue, isTrialEnded && { color: '#FF453A' }]}>
                        {formatDateTime(selectedDevice.trial_ends_at)}
                      </Text>
                    </View>

                    <View style={styles.modalInfoDivider} />

                    <View style={styles.modalInfoRow}>
                      <View style={styles.modalInfoLabelWrap}>
                        <Ionicons name="person-outline" size={15} color="#8E8E93" />
                        <Text style={styles.modalInfoLabel}>Username</Text>
                      </View>
                      <Text style={[styles.modalInfoValue, !selectedDevice.username && { color: '#6E6E73' }]} selectable>
                        {selectedDevice.username || 'null'}
                      </Text>
                    </View>

                    <View style={styles.modalInfoDivider} />

                    <View style={styles.modalInfoRow}>
                      <View style={styles.modalInfoLabelWrap}>
                        <Ionicons name="mail-outline" size={15} color="#8E8E93" />
                        <Text style={styles.modalInfoLabel}>Email</Text>
                      </View>
                      <Text style={[styles.modalInfoValue, !selectedDevice.email && { color: '#6E6E73' }]} selectable>
                        {selectedDevice.email || 'null'}
                      </Text>
                    </View>
                  </View>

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
                        const promoDays = selectedPromoObj.expires_at
                          ? Math.max(1, Math.ceil((new Date(selectedPromoObj.expires_at).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
                          : null;
                        const validUntil = promoDays !== null
                          ? new Date(Date.now() + promoDays * 24 * 60 * 60 * 1000).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })
                          : null;
                        return (
                          <View style={styles.selectedPromoCard}>
                            <View style={styles.selectedPromoTop}>
                              <View style={styles.selectedPromoBadge}>
                                <Ionicons name={promoDays !== null ? 'calendar-outline' : 'infinite-outline'} size={15} color="#30D158" />
                                <Text style={styles.selectedPromoDays}>
                                  {promoDays !== null ? `Works for ${promoDays} Day${promoDays === 1 ? '' : 's'}` : 'Works Unlimited'}
                                </Text>
                              </View>
                              <Text style={styles.selectedPromoDiscount}>{selectedPromoObj.code}</Text>
                            </View>
                            <Text style={styles.selectedPromoSub}>
                              {validUntil ? `Active until ${validUntil} once applied` : 'Lifetime access with no expiry once applied'}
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
      {/* Edit Promo Modal */}
      <Modal
        visible={Boolean(editingPromo)}
        transparent
        animationType="slide"
        onRequestClose={() => setEditingPromo(null)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setEditingPromo(null)} />
          <View style={styles.modalSheet}>
            <View style={styles.modalDragHandle} />
            <ScrollView contentContainerStyle={styles.modalScrollContent} keyboardShouldPersistTaps="handled">
              <View style={styles.modalTopBarRow}>
                <Text style={styles.modalDeviceName}>Edit Promo Code</Text>
                <TouchableOpacity style={styles.modalCloseBtn} onPress={() => setEditingPromo(null)}>
                  <Ionicons name="close" size={18} color="#FFFFFF" />
                </TouchableOpacity>
              </View>

              <Text style={styles.smallLabel}>Promo Code</Text>
              <View style={[styles.inputWithIcon, { marginTop: 6 }]}>
                <Ionicons name="pricetag-outline" size={16} color="#8E8E93" />
                <TextInput
                  style={styles.inputInner}
                  value={editPromoCode}
                  onChangeText={setEditPromoCode}
                  autoCapitalize="characters"
                  placeholder="Code"
                  placeholderTextColor="#6E6E73"
                />
              </View>

              <Text style={[styles.smallLabel, { marginTop: 14, marginBottom: 6 }]}>Valid Duration (Days)</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.durationScrollRow}
              >
                {['7', '10', '12', '30', '90'].map((d) => {
                  const active = !editPromoUnlimited && editPromoDays === d;
                  return (
                    <TouchableOpacity
                      key={d}
                      style={[
                        styles.durationChip,
                        active && { backgroundColor: `${theme.primary}26`, borderColor: theme.primary },
                      ]}
                      onPress={() => {
                        setEditPromoUnlimited(false);
                        setEditPromoDays(d);
                      }}
                    >
                      <Text style={[styles.durationChipText, active && { color: theme.primary }]}>{d} Days</Text>
                    </TouchableOpacity>
                  );
                })}
                <TouchableOpacity
                  style={[
                    styles.durationChip,
                    editPromoUnlimited && { backgroundColor: `${theme.primary}26`, borderColor: theme.primary },
                  ]}
                  onPress={() => setEditPromoUnlimited(true)}
                >
                  <Text style={[styles.durationChipText, editPromoUnlimited && { color: theme.primary }]}>Unlimited</Text>
                </TouchableOpacity>
              </ScrollView>

              <View style={[styles.inputWithIcon, { marginTop: 10 }, editPromoUnlimited && { opacity: 0.45 }]}>
                <Ionicons name="calendar-outline" size={16} color="#8E8E93" />
                <TextInput
                  style={styles.inputInner}
                  value={editPromoUnlimited ? 'Unlimited' : editPromoDays}
                  onChangeText={(txt) => {
                    setEditPromoUnlimited(false);
                    setEditPromoDays(txt.replace(/[^0-9]/g, ''));
                  }}
                  editable={!editPromoUnlimited}
                  keyboardType="numeric"
                  placeholder="Custom days"
                  placeholderTextColor="#6E6E73"
                />
              </View>

              <View style={styles.editActiveRow}>
                <Text style={styles.editActiveLabel}>Active Status</Text>
                <TouchableOpacity
                  style={[
                    styles.durationChip,
                    editPromoActive
                      ? { backgroundColor: 'rgba(48, 209, 88, 0.18)', borderColor: '#30D158' }
                      : { backgroundColor: 'rgba(255, 69, 58, 0.18)', borderColor: '#FF453A' },
                  ]}
                  onPress={() => setEditPromoActive((v) => !v)}
                >
                  <Text style={[styles.durationChipText, { color: editPromoActive ? '#30D158' : '#FF453A' }]}>
                    {editPromoActive ? 'Active' : 'Disabled'}
                  </Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={[styles.adminApplyBtn, { backgroundColor: theme.primary, marginTop: 18 }]}
                onPress={handleSaveEditPromo}
                disabled={isSavingPromoEdit}
              >
                {isSavingPromoEdit ? (
                  <ActivityIndicator size="small" color="#000000" />
                ) : (
                  <Text style={styles.adminApplyBtnText}>Save Changes</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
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
    backgroundColor: '#13131A',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  tabBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#C7C7CC',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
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
    backgroundColor: '#13131A',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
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
