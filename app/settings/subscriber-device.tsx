import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { Text, View, StatusBar } from '@/components/Themed';
import BlurGradientBackground from '@/components/BlurGradientBackground';
import BottomSpacing from '@/components/BottomSpacing';
import { useTheme } from '@/contexts/ThemeContext';
import { isHapticsSupported } from '@/utils/platform';
import { PromoCodeRow, formatPromoBenefit, getSupabaseConfig } from '@/components/settings/PromoCodeManager';
import {
  DeviceRow,
  SubscriberRow,
  DeviceJourneyTimeline,
  calculateRemainingDays,
  findDeviceSubscription,
  getDeviceModeInfo,
  formatDate,
  formatDateTime,
  formatRelativeTime,
} from '@/components/settings/SubscriberTimeline';

export default function SubscriberDeviceDetailScreen() {
  const { theme } = useTheme();
  const { deviceId } = useLocalSearchParams<{ deviceId?: string }>();
  const targetDeviceId = typeof deviceId === 'string' ? deviceId : '';

  const [device, setDevice] = useState<DeviceRow | null>(null);
  const [subscribers, setSubscribers] = useState<SubscriberRow[]>([]);
  const [promoCodes, setPromoCodes] = useState<PromoCodeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [devicePromoCode, setDevicePromoCode] = useState('');
  const [promoTab, setPromoTab] = useState<'days' | 'discount'>('days');
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);
  const [isBlockingDevice, setIsBlockingDevice] = useState(false);
  const [isDeletingDevice, setIsDeletingDevice] = useState(false);
  const [devicePromoMsg, setDevicePromoMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const triggerHaptic = async (style = Haptics.ImpactFeedbackStyle.Light) => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(style);
    }
  };

  const fetchDeviceDetails = useCallback(async () => {
    if (!targetDeviceId) {
      setErrorMsg('Missing device ID.');
      setLoading(false);
      return;
    }
    const cfg = getSupabaseConfig();
    if (!cfg) {
      setErrorMsg('Supabase environment variables are not configured.');
      setLoading(false);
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
      const encoded = encodeURIComponent(targetDeviceId);
      const [devRes, subsRes, promosRes] = await Promise.all([
        fetch(`${cfg.url}/rest/v1/deviceDetails?device_id=eq.${encoded}&limit=1`, { headers }),
        fetch(`${cfg.url}/rest/v1/subscriptionDetails?order=created_at.desc&limit=200`, { headers }),
        fetch(`${cfg.url}/rest/v1/promoCodeDetails?order=created_at.desc&limit=200`, { headers }),
      ]);

      if (devRes.ok) {
        const rows = await devRes.json();
        setDevice(Array.isArray(rows) && rows[0] ? rows[0] : null);
      } else {
        setErrorMsg(`Failed to load device (${devRes.status}).`);
      }

      if (subsRes.ok) {
        const rows = await subsRes.json();
        setSubscribers(Array.isArray(rows) ? rows : []);
      }

      if (promosRes.ok) {
        const rows = await promosRes.json();
        setPromoCodes(Array.isArray(rows) ? rows : []);
      }
    } catch {
      setErrorMsg('Network error loading device details.');
    } finally {
      setLoading(false);
    }
  }, [targetDeviceId]);

  useEffect(() => {
    fetchDeviceDetails();
  }, [fetchDeviceDetails]);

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
    if (!device) return;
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
      const expiresIso =
        promoDays !== null ? new Date(Date.now() + promoDays * 24 * 60 * 60 * 1000).toISOString() : null;
      const nextUsed = (promo.used_count || 0) + 1;

      const patchPromo = await fetch(`${cfg.url}/rest/v1/promoCodeDetails?id=eq.${promo.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          used_count: nextUsed,
          active: nextUsed < (promo.max_uses || 1),
          redeemed_by_device_id: device.device_id,
          redeemed_by_email: device.email || 'admin-applied',
          redeemed_at: nowIso,
        }),
      });
      if (!patchPromo.ok) {
        setDevicePromoMsg({ ok: false, text: 'Failed to redeem promo code.' });
        return;
      }

      const patchDev = await fetch(
        `${cfg.url}/rest/v1/deviceDetails?device_id=eq.${encodeURIComponent(device.device_id)}`,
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
          username: device.username || device.device_model || 'Admin Grant',
          email: device.email || `${device.device_id}@device.local`,
          device_id: device.device_id,
          plan_name:
            promoDays !== null ? `Admin Promo Pass (${promoDays} Days)` : 'Admin Promo Pass (Unlimited)',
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

      setDevice({ ...device, is_subscribed: true });
      setDevicePromoCode('');
      setDevicePromoMsg({
        ok: true,
        text:
          promoDays !== null
            ? `Applied ${code}! Activated for ${promoDays} days.`
            : `Applied ${code}! Unlimited access activated.`,
      });
      fetchDeviceDetails();
    } catch {
      setDevicePromoMsg({ ok: false, text: 'Network error applying promo code.' });
    } finally {
      setIsApplyingPromo(false);
    }
  };

  const handleToggleBlockDevice = () => {
    if (!device) return;
    const nextBlocked = !Boolean(device.is_blocked);
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      nextBlocked ? 'Block Device' : 'Unblock Device',
      nextBlocked
        ? `Are you sure you want to block "${device.device_model || device.device_id}"? This device will lose access to the app.`
        : `Unblock "${device.device_model || device.device_id}" and restore access?`,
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
                `${cfg.url}/rest/v1/deviceDetails?device_id=eq.${encodeURIComponent(device.device_id)}`,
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
                setDevice((prev) => (prev ? { ...prev, is_blocked: nextBlocked } : prev));
                setDevicePromoMsg({
                  ok: true,
                  text: nextBlocked ? 'Device has been blocked.' : 'Device has been unblocked.',
                });
              } else {
                const errText = await res.text();
                Alert.alert('Block Failed', `Could not update device: ${errText}`);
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

  const handleDeleteDevice = () => {
    if (!device) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      'Delete Device',
      `Are you sure you want to permanently delete "${device.device_model || device.device_id}"? This will remove the registered device and clear all its timelines from Supabase.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const cfg = getSupabaseConfig();
            if (!cfg) return;
            setIsDeletingDevice(true);
            const headers = {
              apikey: cfg.anonKey,
              Authorization: `Bearer ${cfg.anonKey}`,
              'Content-Type': 'application/json',
            };
            const encodedId = encodeURIComponent(device.device_id);
            try {
              const [devRes, subRes] = await Promise.all([
                fetch(`${cfg.url}/rest/v1/deviceDetails?device_id=eq.${encodedId}`, {
                  method: 'DELETE',
                  headers,
                }),
                fetch(`${cfg.url}/rest/v1/subscriptionDetails?device_id=eq.${encodedId}`, {
                  method: 'DELETE',
                  headers,
                }),
                fetch(`${cfg.url}/rest/v1/promoCodeDetails?redeemed_by_device_id=eq.${encodedId}`, {
                  method: 'PATCH',
                  headers,
                  body: JSON.stringify({
                    redeemed_by_device_id: null,
                    redeemed_by_email: null,
                    redeemed_at: null,
                  }),
                }),
              ]);

              if (devRes.ok && subRes.ok) {
                router.back();
              } else {
                const errText = !devRes.ok ? await devRes.text() : await subRes.text();
                Alert.alert('Delete Failed', `Could not delete device record: ${errText}`);
              }
            } catch {
              Alert.alert('Network Error', 'Failed to delete device from Supabase.');
            } finally {
              setIsDeletingDevice(false);
            }
          },
        },
      ]
    );
  };

  const selectedSub = device ? findDeviceSubscription(device, subscribers) : undefined;
  const redeemedPromo = device
    ? promoCodes.find(
        (p) => p.redeemed_by_device_id && p.redeemed_by_device_id === device.device_id
      )
    : undefined;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar />
      <BlurGradientBackground />

      {/* Top Bar */}
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => router.back()} activeOpacity={0.7} hitSlop={8}>
          <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={styles.titleWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {device?.device_model || 'Device Profile'}
          </Text>
          <Text style={styles.headerSubtitle}>Registered Device Details</Text>
        </View>
        <TouchableOpacity style={styles.iconBtn} onPress={fetchDeviceDetails} activeOpacity={0.7}>
          <Ionicons name="refresh" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={fetchDeviceDetails} tintColor={theme.primary} />
        }
      >
        {loading && !device ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={theme.primary} />
            <Text style={styles.emptyText}>Loading device profile...</Text>
          </View>
        ) : !device ? (
          <View style={styles.centerBox}>
            <Ionicons name="phone-portrait-outline" size={38} color="#6E6E73" />
            <Text style={styles.emptyText}>{errorMsg || 'Device record not found.'}</Text>
          </View>
        ) : (
          (() => {
            const mode = getDeviceModeInfo(device, selectedSub);
            const isTrialEnded = mode.label === 'EXPIRED';
            const subRem = calculateRemainingDays(selectedSub?.expires_at);

            return (
              <>
                {/* Profile Hero Card */}
                <LinearGradient
                  colors={[`${mode.color}28`, 'rgba(22, 24, 36, 0.98)', 'rgba(14, 15, 22, 0.99)']}
                  start={{ x: 0.1, y: 0 }}
                  end={{ x: 0.9, y: 1 }}
                  style={[styles.profileHeroCard, { borderColor: `${mode.color}40` }]}
                >
                  <View style={styles.modalStatusRow}>
                    <View
                      style={[
                        styles.modePill,
                        { backgroundColor: `${mode.color}24`, borderColor: `${mode.color}66` },
                      ]}
                    >
                      <Ionicons name={mode.icon} size={12} color={mode.color} />
                      <Text style={[styles.modePillText, { color: mode.color }]}>{mode.label}</Text>
                    </View>
                    <Text style={[styles.modalStatusSub, { color: mode.color }]}>{mode.subLabel}</Text>
                  </View>

                  <View style={styles.profileIdentityWrap}>
                    <View style={styles.profileAvatarOuter}>
                      <LinearGradient
                        colors={[mode.color, `${mode.color}55`, 'rgba(255,255,255,0.14)']}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.profileAvatarRing}
                      >
                        <View style={styles.profileAvatarInner}>
                          {device.username ? (
                            <Text style={[styles.profileAvatarInitial, { color: mode.color }]}>
                              {device.username.trim().charAt(0).toUpperCase()}
                            </Text>
                          ) : (
                            <Ionicons name="phone-portrait" size={30} color={mode.color} />
                          )}
                        </View>
                      </LinearGradient>
                      <View style={[styles.profileStatusDot, { backgroundColor: mode.color }]} />
                    </View>

                    <Text style={styles.profileDisplayName} selectable>
                      {device.username || device.device_model || 'Android Device'}
                    </Text>
                    <Text style={styles.profileDeviceSubtitle}>
                      {device.username ? device.device_model || 'Android Device' : 'Guest Device Profile'}
                    </Text>

                    <View style={styles.profileEmailPill}>
                      <Ionicons
                        name="mail-outline"
                        size={12}
                        color={device.email ? '#D1D1D6' : '#6E6E73'}
                      />
                      <Text
                        style={[styles.profileEmailText, !device.email && { color: '#6E6E73' }]}
                        selectable
                      >
                        {device.email || 'No email linked'}
                      </Text>
                    </View>

                    <View style={styles.profileBadgesRow}>
                      <View style={styles.modalMetaChip}>
                        <Text style={styles.modalMetaChipText}>
                          {(device.platform || 'android').toUpperCase()}
                        </Text>
                      </View>
                      {device.os_version ? (
                        <View style={styles.modalMetaChip}>
                          <Text style={styles.modalMetaChipText}>OS {device.os_version}</Text>
                        </View>
                      ) : null}
                      <View style={styles.modalMetaChip}>
                        <Text style={styles.modalMetaChipText}>v{device.app_version || '1.0.0'}</Text>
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
                    <Text style={styles.profileStatValue}>{device.open_count ?? 1}</Text>
                    <Text style={styles.profileStatLabel}>Total Opens</Text>
                  </View>

                  <View style={styles.profileStatCard}>
                    <View style={[styles.profileStatIconBox, { backgroundColor: 'rgba(191, 90, 242, 0.14)' }]}>
                      <Ionicons name="time-outline" size={16} color="#BF5AF2" />
                    </View>
                    <Text style={styles.profileStatValue} numberOfLines={1}>
                      {formatRelativeTime(device.last_opened_at)}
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

                {/* Monthly Pass Card */}
                {(device.is_subscribed || selectedSub) && (
                  <View style={styles.profileSectionCard}>
                    <View style={styles.profileSectionHeader}>
                      <Ionicons name="card-outline" size={14} color="#30D158" />
                      <Text style={styles.profileSectionTitle}>MONTHLY PASS</Text>
                    </View>
                    <View style={styles.profileGrid}>
                      <View style={styles.profileGridTile}>
                        <View style={styles.profileGridTileTop}>
                          <Ionicons
                            name="checkmark-circle-outline"
                            size={13}
                            color={subRem.days === 0 ? '#FF453A' : '#30D158'}
                          />
                          <Text style={styles.profileGridLabel}>Monthly Pass</Text>
                        </View>
                        <Text
                          style={[
                            styles.profileGridValue,
                            { color: subRem.days === 0 ? '#FF453A' : '#30D158' },
                          ]}
                        >
                          {subRem.days === 0 ? 'Ended' : 'Enabled'}
                        </Text>
                      </View>

                      <View style={styles.profileGridTile}>
                        <View style={styles.profileGridTileTop}>
                          <Ionicons name="ribbon-outline" size={13} color="#0A84FF" />
                          <Text style={styles.profileGridLabel}>Plan</Text>
                        </View>
                        <Text style={styles.profileGridValue}>{selectedSub?.plan_name || 'Monthly Plan'}</Text>
                      </View>

                      <View style={styles.profileGridTile}>
                        <View style={styles.profileGridTileTop}>
                          <Ionicons name="calendar-outline" size={13} color="#FFB800" />
                          <Text style={styles.profileGridLabel}>Started</Text>
                        </View>
                        <Text style={styles.profileGridValue}>{formatDateTime(selectedSub?.subscribed_at)}</Text>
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

                {/* Device Journey Timeline */}
                <DeviceJourneyTimeline
                  dev={device}
                  subscription={selectedSub}
                  redeemedPromo={redeemedPromo}
                />

                {/* Hardware ID Badge Card + Device Actions */}
                <View style={styles.profileSectionCard}>
                  <View style={styles.profileSectionHeader}>
                    <Ionicons name="hardware-chip-outline" size={14} color="#A1A1AA" />
                    <Text style={styles.profileSectionTitle}>HARDWARE ID</Text>
                  </View>
                  <View style={styles.profileIdBox}>
                    <Text style={styles.profileIdText} selectable>
                      {device.device_id}
                    </Text>
                  </View>

                  <View style={styles.hardwareActionsRow}>
                    <TouchableOpacity
                      style={[
                        styles.actionBtn,
                        { flex: 1, marginBottom: 0 },
                        device.is_blocked
                          ? { backgroundColor: 'rgba(48, 209, 88, 0.14)', borderColor: 'rgba(48, 209, 88, 0.45)' }
                          : { backgroundColor: 'rgba(255, 159, 10, 0.14)', borderColor: 'rgba(255, 159, 10, 0.45)' },
                      ]}
                      onPress={handleToggleBlockDevice}
                      disabled={isBlockingDevice || isDeletingDevice}
                      activeOpacity={0.8}
                    >
                      {isBlockingDevice ? (
                        <ActivityIndicator size="small" color={device.is_blocked ? '#30D158' : '#FF9F0A'} />
                      ) : (
                        <>
                          <Ionicons
                            name={device.is_blocked ? 'checkmark-circle-outline' : 'ban-outline'}
                            size={17}
                            color={device.is_blocked ? '#30D158' : '#FF9F0A'}
                          />
                          <Text
                            style={[
                              styles.actionBtnText,
                              { color: device.is_blocked ? '#30D158' : '#FF9F0A' },
                            ]}
                          >
                            {device.is_blocked ? 'Unblock Device' : 'Block Device'}
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.actionBtn,
                        {
                          flex: 1,
                          marginBottom: 0,
                          backgroundColor: 'rgba(255, 69, 58, 0.12)',
                          borderColor: 'rgba(255, 69, 58, 0.4)',
                        },
                      ]}
                      onPress={handleDeleteDevice}
                      disabled={isDeletingDevice || isBlockingDevice}
                      activeOpacity={0.8}
                    >
                      {isDeletingDevice ? (
                        <ActivityIndicator size="small" color="#FF453A" />
                      ) : (
                        <>
                          <Ionicons name="trash-outline" size={17} color="#FF453A" />
                          <Text style={[styles.actionBtnText, { color: '#FF453A' }]}>Delete Device</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Admin-Only Promo Code Section */}
                {!device.is_subscribed && (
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
                      Select any Days Pass or Discount Code below, or enter one manually to activate this device.
                    </Text>

                    <View style={styles.adminPromoInputRow}>
                      <View style={styles.inputWithIcon}>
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

                    {availablePromoList.length > 0 ? (() => {
                      const daysPromos = availablePromoList.filter((p) => formatPromoBenefit(p).isDays);
                      const discountPromos = availablePromoList.filter((p) => !formatPromoBenefit(p).isDays);
                      const activeList = promoTab === 'days' ? daysPromos : discountPromos;
                      const activeAccent = promoTab === 'days' ? '#38BDF8' : '#30D158';

                      return (
                        <View style={styles.quickPromosWrap}>
                          {/* Two Separate Tabs: Days Pass | Discount */}
                          <View style={styles.promoTabRow}>
                            <TouchableOpacity
                              style={[
                                styles.promoTabBtn,
                                promoTab === 'days' && {
                                  backgroundColor: 'rgba(56, 189, 248, 0.16)',
                                  borderColor: '#38BDF8',
                                },
                              ]}
                              onPress={() => {
                                triggerHaptic();
                                setPromoTab('days');
                              }}
                              activeOpacity={0.8}
                            >
                              <Ionicons
                                name="calendar-outline"
                                size={14}
                                color={promoTab === 'days' ? '#38BDF8' : '#9CA3AF'}
                              />
                              <Text
                                style={[
                                  styles.promoTabText,
                                  promoTab === 'days' && { color: '#38BDF8' },
                                ]}
                              >
                                Days Pass ({daysPromos.length})
                              </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[
                                styles.promoTabBtn,
                                promoTab === 'discount' && {
                                  backgroundColor: 'rgba(48, 209, 88, 0.16)',
                                  borderColor: '#30D158',
                                },
                              ]}
                              onPress={() => {
                                triggerHaptic();
                                setPromoTab('discount');
                              }}
                              activeOpacity={0.8}
                            >
                              <Ionicons
                                name="pricetag-outline"
                                size={14}
                                color={promoTab === 'discount' ? '#30D158' : '#9CA3AF'}
                              />
                              <Text
                                style={[
                                  styles.promoTabText,
                                  promoTab === 'discount' && { color: '#30D158' },
                                ]}
                              >
                                Discount ({discountPromos.length})
                              </Text>
                            </TouchableOpacity>
                          </View>

                          {activeList.length > 0 ? (
                            <View style={styles.quickPromosRow}>
                              {activeList.map((p) => {
                                const benefit = formatPromoBenefit(p);
                                const isSelected =
                                  devicePromoCode.trim().toUpperCase() === (p.code || '').toUpperCase();
                                return (
                                  <TouchableOpacity
                                    key={p.id}
                                    style={[
                                      styles.quickPromoCard,
                                      isSelected && {
                                        backgroundColor: `${theme.primary}22`,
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
                                    <View
                                      style={[
                                        styles.quickPromoBenefitPill,
                                        { backgroundColor: `${activeAccent}1F` },
                                      ]}
                                    >
                                      <Text style={[styles.quickPromoBenefitText, { color: activeAccent }]}>
                                        {benefit.badge}
                                      </Text>
                                    </View>
                                  </TouchableOpacity>
                                );
                              })}
                            </View>
                          ) : (
                            <Text style={styles.noPromosHint}>
                              {promoTab === 'days'
                                ? 'No available Days Pass codes.'
                                : 'No available Discount codes.'}
                            </Text>
                          )}
                        </View>
                      );
                    })() : (
                      <Text style={styles.noPromosHint}>
                        No available promo codes. Create one in Promo Codes settings.
                      </Text>
                    )}

                    {selectedPromoObj && (() => {
                      const benefit = formatPromoBenefit(selectedPromoObj);
                      return (
                        <View style={styles.selectedPromoCard}>
                          <View style={styles.selectedPromoTop}>
                            <View style={styles.selectedPromoBadge}>
                              <Ionicons
                                name={benefit.isDays ? 'calendar-outline' : 'pricetag-outline'}
                                size={15}
                                color="#30D158"
                              />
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
                            backgroundColor: devicePromoMsg.ok
                              ? 'rgba(48, 209, 88, 0.14)'
                              : 'rgba(255, 69, 58, 0.14)',
                            borderColor: devicePromoMsg.ok
                              ? 'rgba(48, 209, 88, 0.4)'
                              : 'rgba(255, 69, 58, 0.4)',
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
              </>
            );
          })()
        )}

        <BottomSpacing space={60} />
      </ScrollView>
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
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleWrap: { alignItems: 'center', flex: 1, paddingHorizontal: 10 },
  headerTitle: { fontSize: 17, fontWeight: '800', color: '#FFFFFF' },
  headerSubtitle: { fontSize: 11, color: '#8E8E93', marginTop: 1 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 4 },
  centerBox: { alignItems: 'center', paddingVertical: 80, gap: 10 },
  emptyText: { color: '#8E8E93', fontSize: 13.5, textAlign: 'center' },
  profileHeroCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    marginBottom: 12,
    overflow: 'hidden',
  },
  modalStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  modePillText: { fontSize: 11, fontWeight: '800' },
  modalStatusSub: { fontSize: 12, fontWeight: '700' },
  profileIdentityWrap: {
    alignItems: 'center',
    paddingTop: 14,
    paddingBottom: 4,
  },
  profileAvatarOuter: { position: 'relative', marginBottom: 12 },
  profileAvatarRing: {
    width: 78,
    height: 78,
    borderRadius: 39,
    padding: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarInner: {
    width: '100%',
    height: '100%',
    borderRadius: 37,
    backgroundColor: '#12131E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarInitial: { fontSize: 30, fontWeight: '900' },
  profileStatusDot: {
    position: 'absolute',
    bottom: 3,
    right: 3,
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 2.5,
    borderColor: '#12131E',
  },
  profileDisplayName: {
    fontSize: 20,
    fontWeight: '900',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  profileDeviceSubtitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#A1A1AA',
    marginTop: 2,
    textAlign: 'center',
  },
  profileEmailPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginTop: 10,
  },
  profileEmailText: { fontSize: 12, fontWeight: '600', color: '#E4E4E7' },
  profileBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 7,
    marginTop: 12,
  },
  modalMetaChip: {
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  modalMetaChipText: { fontSize: 11, fontWeight: '700', color: '#D1D1D6' },
  profileStatsRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  profileStatCard: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.045)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    paddingVertical: 12,
    paddingHorizontal: 8,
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
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  profileStatLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: '#8E8E93',
    marginTop: 2,
    textAlign: 'center',
  },
  profileSectionCard: {
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    padding: 14,
    marginBottom: 12,
  },
  profileSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 10,
  },
  profileSectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#A1A1AA',
    letterSpacing: 0.9,
  },
  profileGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  profileGridTile: {
    width: '48.5%',
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    padding: 10,
  },
  profileGridTileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 5,
  },
  profileGridLabel: { fontSize: 11, fontWeight: '600', color: '#8E8E93' },
  profileGridValue: { fontSize: 12.5, fontWeight: '700', color: '#FFFFFF' },
  profileIdBox: {
    backgroundColor: 'rgba(0,0,0,0.3)',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  profileIdText: { fontSize: 11.5, color: '#D1D1D6', fontFamily: 'monospace' },
  hardwareActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 44,
    borderRadius: 13,
    borderWidth: 1,
    marginBottom: 12,
  },
  actionBtnText: { fontSize: 13.5, fontWeight: '800' },
  adminPromoSection: {
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    padding: 14,
    marginBottom: 14,
  },
  adminPromoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  adminPromoTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 },
  adminPromoTitle: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
  adminBadge: {
    backgroundColor: 'rgba(255, 184, 0, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 184, 0, 0.45)',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  adminBadgeText: { fontSize: 9.5, fontWeight: '900', color: '#FFB800', letterSpacing: 0.5 },
  adminPromoHint: { fontSize: 12, color: '#8E8E93', lineHeight: 17, marginBottom: 12 },
  adminPromoInputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  inputWithIcon: {
    flex: 1,
    height: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 11,
  },
  inputInner: { flex: 1, color: '#FFFFFF', fontSize: 13.5, fontWeight: '700' },
  adminApplyBtn: {
    height: 42,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  adminApplyBtnText: { fontSize: 13.5, fontWeight: '800', color: '#000000' },
  quickPromosWrap: { marginTop: 14, gap: 12 },
  promoTabRow: {
    flexDirection: 'row',
    gap: 8,
  },
  promoTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 38,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  promoTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#9CA3AF',
  },
  quickPromosRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quickPromoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  quickPromoChipText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800', letterSpacing: 0.4 },
  quickPromoBenefitPill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  quickPromoBenefitText: { fontSize: 9.5, fontWeight: '800', letterSpacing: 0.3 },
  noPromosHint: { marginTop: 12, fontSize: 12, color: '#8E8E93', fontStyle: 'italic' },
  selectedPromoCard: {
    marginTop: 12,
    backgroundColor: 'rgba(48, 209, 88, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(48, 209, 88, 0.3)',
    borderRadius: 12,
    padding: 10,
  },
  selectedPromoTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  selectedPromoBadge: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  selectedPromoDays: { color: '#30D158', fontSize: 12.5, fontWeight: '800' },
  selectedPromoDiscount: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  selectedPromoSub: { color: '#D1D1D6', fontSize: 11.5 },
  promoResultBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  promoResultText: { fontSize: 12, fontWeight: '700', flex: 1 },
});
