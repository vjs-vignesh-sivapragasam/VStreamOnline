import React, { useState, useCallback, useMemo } from 'react';
import {
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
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
import { PromoCodeRow, getSupabaseConfig } from '@/components/settings/PromoCodeManager';
import {
  DeviceRow,
  SubscriberRow,
  calculateRemainingDays,
  findDeviceSubscription,
  getDeviceModeInfo,
  formatDate,
  formatRelativeTime,
} from '@/components/settings/SubscriberTimeline';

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
        style={[styles.deviceCard, { borderColor: `${mode.color}30` }]}
        onPressIn={() => {
          scale.value = withSpring(0.975, { damping: 16, stiffness: 300 });
        }}
        onPressOut={() => {
          scale.value = withSpring(1, { damping: 16, stiffness: 300 });
        }}
        onPress={() => onSelect(dev)}
      >
        {/* Left Accent Bar */}
        <View style={[styles.deviceCardAccent, { backgroundColor: mode.color }]} />

        <View style={styles.deviceCardBody}>
          {/* Top Row: Icon + Device Name + Status Pill */}
          <View style={styles.deviceCardTopRow}>
            <View
              style={[
                styles.deviceCardIconWrap,
                { backgroundColor: `${mode.color}1C`, borderColor: `${mode.color}48` },
              ]}
            >
              <Ionicons
                name={dev.is_blocked ? 'ban' : 'phone-portrait-outline'}
                size={19}
                color={mode.color}
              />
            </View>

            <View style={styles.deviceCardTitleCol}>
              <View style={styles.wizardTitleRow}>
                <Text style={styles.wizardTitle} numberOfLines={1}>
                  {dev.device_model || 'Android Device'}
                </Text>
                <Text style={[styles.wizardIndexText, { color: primaryColor }]}>#{index + 1}</Text>
              </View>
              <Text style={styles.wizardSubtitle} numberOfLines={1}>
                {subtitleText}
              </Text>
            </View>

            <View
              style={[
                styles.wizardPillBadge,
                { backgroundColor: `${mode.color}1A`, borderColor: `${mode.color}55` },
              ]}
            >
              <Text style={[styles.wizardPillBadgeText, { color: mode.color }]}>{mode.label}</Text>
            </View>
          </View>

          {/* Bottom Footer Row: Activity + Remaining Pass + Chevron */}
          <View style={styles.deviceCardFooter}>
            <View style={styles.deviceCardFooterLeft}>
              <Ionicons name="time-outline" size={12} color="#9CA3AF" />
              <Text style={styles.deviceCardFooterText}>
                {relLast} • {dev.open_count ?? 1} opens
              </Text>
            </View>

            <View style={styles.deviceCardFooterRight}>
              <Text style={[styles.deviceCardSubStatus, { color: mode.color }]} numberOfLines={1}>
                {mode.subLabel}
              </Text>
              <Ionicons name="chevron-forward" size={15} color="#6B7280" />
            </View>
          </View>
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

  useFocusEffect(
    useCallback(() => {
      fetchAdminData();
    }, [fetchAdminData])
  );

  const handleSelectDevice = useCallback(async (dev: DeviceRow) => {
    await triggerHaptic();
    router.push({
      pathname: '/settings/subscriber-device',
      params: { deviceId: dev.device_id },
    });
  }, []);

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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({

  deviceCard: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255, 255, 255, 0.045)',
    borderWidth: 1,
    borderRadius: 18,
    overflow: 'hidden',
    marginBottom: 11,
  },
  deviceCardAccent: {
    width: 4,
  },
  deviceCardBody: {
    flex: 1,
    paddingVertical: 13,
    paddingHorizontal: 13,
    gap: 10,
  },
  deviceCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  deviceCardIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deviceCardTitleCol: {
    flex: 1,
  },
  deviceCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.07)',
    gap: 8,
  },
  deviceCardFooterLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  deviceCardFooterText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#9CA3AF',
  },
  deviceCardFooterRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  deviceCardSubStatus: {
    fontSize: 11.5,
    fontWeight: '700',
    flexShrink: 1,
  },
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
    marginTop: 14,
    gap: 12,
  },
  promoGroupWrap: {
    gap: 8,
  },
  promoGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  promoGroupTitle: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.7,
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
  quickPromoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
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
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  quickPromoBenefitPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  quickPromoBenefitText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  noPromosHint: {
    marginTop: 12,
    fontSize: 12,
    color: '#8E8E93',
    fontStyle: 'italic',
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
