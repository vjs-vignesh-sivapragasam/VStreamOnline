import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { Text, View, StatusBar } from '@/components/Themed';
import BlurGradientBackground from '@/components/BlurGradientBackground';
import BottomSpacing from '@/components/BottomSpacing';
import { useTheme } from '@/contexts/ThemeContext';
import { isHapticsSupported } from '@/utils/platform';

const ADMIN_PIN = (process.env.EXPO_PUBLIC_ADMIN_PIN || '1212').trim();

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
  expires_at?: string | null;
  created_at: string;
}

interface PromoRedemptionRow {
  id: string;
  promo_code: string;
  device_id: string;
  email: string;
  redeemed_at: string;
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

export default function AdminSubscribersScreen() {
  const { theme } = useTheme();
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'subscribers' | 'promos'>('subscribers');
  const [subscribers, setSubscribers] = useState<SubscriberRow[]>([]);
  const [promoCodes, setPromoCodes] = useState<PromoCodeRow[]>([]);
  const [redemptions, setRedemptions] = useState<PromoRedemptionRow[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create promo form
  const [newPromoCode, setNewPromoCode] = useState('');
  const [newPromoDiscountInr, setNewPromoDiscountInr] = useState('10');
  const [newPromoDiscountPct, setNewPromoDiscountPct] = useState('0');
  const [isCreatingPromo, setIsCreatingPromo] = useState(false);
  const [promoActionMsg, setPromoActionMsg] = useState<string | null>(null);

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
      const [subsRes, promosRes, redempRes] = await Promise.all([
        fetch(`${cfg.url}/rest/v1/subscriptions?order=created_at.desc&limit=200`, { headers }),
        fetch(`${cfg.url}/rest/v1/subscription_promo_codes?order=created_at.desc&limit=200`, { headers }),
        fetch(`${cfg.url}/rest/v1/subscription_promo_redemptions?order=redeemed_at.desc&limit=200`, { headers }),
      ]);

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

      if (redempRes.ok) {
        const rows = await redempRes.json();
        setRedemptions(Array.isArray(rows) ? rows : []);
      }
    } catch {
      setErrorMsg('Network error loading Supabase data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isUnlocked) {
      fetchAdminData();
    }
  }, [isUnlocked, fetchAdminData]);

  const handleUnlock = async () => {
    await triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    if (pinInput.trim() === ADMIN_PIN) {
      setPinError(null);
      setIsUnlocked(true);
    } else {
      setPinError('Incorrect Admin PIN. Access denied.');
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
      const res = await fetch(`${cfg.url}/rest/v1/subscription_promo_codes`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          code,
          discount_amount_inr: Math.max(0, Number(newPromoDiscountInr) || 0),
          discount_percent: Math.max(0, Math.min(100, Number(newPromoDiscountPct) || 0)),
          max_uses: 1,
          used_count: 0,
          active: true,
        }),
      });
      if (res.ok) {
        setNewPromoCode('');
        setPromoActionMsg(`Created single-use promo code ${code}!`);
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

  const filteredPromos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return promoCodes;
    return promoCodes.filter((p) => (p.code || '').toLowerCase().includes(q));
  }, [promoCodes, searchQuery]);

  const redemptionMap = useMemo(() => {
    const map = new Map<string, PromoRedemptionRow>();
    for (const r of redemptions) {
      map.set((r.promo_code || '').toUpperCase(), r);
    }
    return map;
  }, [redemptions]);

  const stats = useMemo(() => {
    let activeCount = 0;
    let expiringSoon = 0;
    let totalRevenue = 0;
    for (const sub of subscribers) {
      if (sub.status === 'active') {
        totalRevenue += Number(sub.final_amount_inr || 0);
        const rem = calculateRemainingDays(sub.expires_at);
        if (rem.days !== null && rem.days > 0) {
          activeCount++;
          if (rem.days <= 5) expiringSoon++;
        }
      }
    }
    const availablePromos = promoCodes.filter(
      (p) => p.active && p.used_count < p.max_uses && !redemptionMap.has(p.code.toUpperCase())
    ).length;
    return {
      totalSubs: subscribers.length,
      activeCount,
      expiringSoon,
      totalRevenue,
      availablePromos,
      totalPromos: promoCodes.length,
    };
  }, [subscribers, promoCodes, redemptionMap]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar />
      <BlurGradientBackground />

      {/* Top Bar */}
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.back()}
          activeOpacity={0.7}
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={styles.titleWrap}>
          <Text style={styles.headerTitle}>Subscribers Details</Text>
          <View style={styles.adminBadge}>
            <Ionicons name="shield-checkmark" size={11} color="#FF9F0A" />
            <Text style={styles.adminBadgeText}>ADMIN ONLY</Text>
          </View>
        </View>
        {isUnlocked ? (
          <TouchableOpacity
            style={styles.lockBtn}
            onPress={() => {
              setIsUnlocked(false);
              setPinInput('');
            }}
            activeOpacity={0.7}
          >
            <Ionicons name="lock-closed-outline" size={18} color="#FFFFFF" />
          </TouchableOpacity>
        ) : (
          <View style={styles.topBarSpacer} />
        )}
      </View>

      {!isUnlocked ? (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            contentContainerStyle={styles.lockScrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Animated.View entering={FadeInDown.duration(300)} style={styles.lockContainer}>
              <View style={[styles.lockCard, { borderColor: `${theme.primary}45` }]}>
                <View style={[styles.lockIconCircle, { backgroundColor: `${theme.primary}20`, borderColor: theme.primary }]}>
                  <Ionicons name="shield-half-outline" size={32} color={theme.primary} />
                </View>
                <Text style={styles.lockTitle}>Admin Verification</Text>
                <Text style={styles.lockSub}>
                  Enter the Admin PIN to view subscriber device details, expiry days, and promo codes.
                </Text>

                <View style={styles.pinInputWrap}>
                  <Ionicons name="key-outline" size={18} color="#8E8E93" style={{ marginRight: 8 }} />
                  <TextInput
                    style={styles.pinInput}
                    placeholder="Enter Admin PIN"
                    placeholderTextColor="#6E6E73"
                    value={pinInput}
                    onChangeText={setPinInput}
                    secureTextEntry
                    keyboardType={Platform.OS === 'ios' ? 'number-pad' : 'numeric'}
                    maxLength={12}
                    onSubmitEditing={handleUnlock}
                  />
                </View>

                {pinError && <Text style={styles.pinErrorText}>{pinError}</Text>}

                <TouchableOpacity
                  style={[styles.unlockBtn, { backgroundColor: theme.primary }]}
                  onPress={handleUnlock}
                  activeOpacity={0.85}
                >
                  <Ionicons name="lock-open-outline" size={18} color="#000000" />
                  <Text style={styles.unlockBtnText}>Unlock Admin Panel</Text>
                </TouchableOpacity>
              </View>
            </Animated.View>
          </ScrollView>
        </KeyboardAvoidingView>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={loading} onRefresh={fetchAdminData} tintColor={theme.primary} />
          }
        >
          {/* Stats Strip */}
          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>{stats.activeCount}</Text>
              <Text style={styles.statLabel}>Active</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={[styles.statValue, { color: '#FF9F0A' }]}>{stats.expiringSoon}</Text>
              <Text style={styles.statLabel}>Expiring ≤5d</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={[styles.statValue, { color: '#30D158' }]}>₹{stats.totalRevenue}</Text>
              <Text style={styles.statLabel}>Revenue</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>{stats.availablePromos}/{stats.totalPromos}</Text>
              <Text style={styles.statLabel}>Promos Free</Text>
            </View>
          </View>

          {/* Tabs */}
          <View style={styles.tabRow}>
            <TouchableOpacity
              style={[
                styles.tabBtn,
                activeTab === 'subscribers' && { backgroundColor: theme.primary, borderColor: theme.primary },
              ]}
              onPress={() => setActiveTab('subscribers')}
              activeOpacity={0.8}
            >
              <Ionicons
                name="people-outline"
                size={16}
                color={activeTab === 'subscribers' ? '#000000' : '#C7C7CC'}
              />
              <Text
                style={[
                  styles.tabBtnText,
                  activeTab === 'subscribers' && { color: '#000000', fontWeight: '800' },
                ]}
              >
                Subscribers ({subscribers.length})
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
                size={16}
                color={activeTab === 'promos' ? '#000000' : '#C7C7CC'}
              />
              <Text
                style={[
                  styles.tabBtnText,
                  activeTab === 'promos' && { color: '#000000', fontWeight: '800' },
                ]}
              >
                Promo Codes ({promoCodes.length})
              </Text>
            </TouchableOpacity>
          </View>

          {/* Search */}
          <View style={styles.searchWrap}>
            <Ionicons name="search-outline" size={17} color="#8E8E93" style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchInput}
              placeholder={
                activeTab === 'subscribers'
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

          {loading && subscribers.length === 0 && promoCodes.length === 0 ? (
            <View style={styles.loadingWrap}>
              <ActivityIndicator size="large" color={theme.primary} />
              <Text style={styles.loadingText}>Loading Supabase records…</Text>
            </View>
          ) : activeTab === 'subscribers' ? (
            filteredSubscribers.length === 0 ? (
              <View style={styles.emptyBox}>
                <Ionicons name="people-outline" size={38} color="#6E6E73" />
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
                    entering={FadeIn.delay(Math.min(idx * 30, 300))}
                    style={styles.recordCard}
                  >
                    <View style={styles.recordTopRow}>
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
                        <Text style={styles.metaLabel}>Amount Paid</Text>
                        <Text style={styles.metaValue}>
                          ₹{Number(sub.final_amount_inr || 0).toFixed(0)}
                          {sub.promo_code ? ` (${sub.promo_code})` : ''}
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
              <View style={styles.createPromoCard}>
                <Text style={styles.createPromoTitle}>Create Single-Use Promo Code</Text>
                <View style={styles.createPromoRow}>
                  <TextInput
                    style={[styles.createInput, { flex: 1 }]}
                    placeholder="Code (e.g. PASS2026)"
                    placeholderTextColor="#6E6E73"
                    value={newPromoCode}
                    onChangeText={setNewPromoCode}
                    autoCapitalize="characters"
                  />
                  <TouchableOpacity style={styles.genBtn} onPress={handleGenerateRandomCode}>
                    <Ionicons name="shuffle-outline" size={18} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
                <View style={[styles.createPromoRow, { marginTop: 8 }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.smallLabel}>Flat Off (₹)</Text>
                    <TextInput
                      style={styles.createInput}
                      value={newPromoDiscountInr}
                      onChangeText={setNewPromoDiscountInr}
                      keyboardType="numeric"
                      placeholder="10"
                      placeholderTextColor="#6E6E73"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.smallLabel}>Percent Off (%)</Text>
                    <TextInput
                      style={styles.createInput}
                      value={newPromoDiscountPct}
                      onChangeText={setNewPromoDiscountPct}
                      keyboardType="numeric"
                      placeholder="0"
                      placeholderTextColor="#6E6E73"
                    />
                  </View>
                  <TouchableOpacity
                    style={[styles.createBtn, { backgroundColor: theme.primary }]}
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
              </View>

              {filteredPromos.map((promo, idx) => {
                const redemption = redemptionMap.get(promo.code.toUpperCase());
                const isUsed = !promo.active || promo.used_count >= promo.max_uses || Boolean(redemption);
                const badgeColor = isUsed ? '#FF453A' : '#30D158';
                const discountText =
                  promo.discount_percent > 0
                    ? `${promo.discount_percent}% OFF`
                    : `₹${promo.discount_amount_inr} OFF`;

                return (
                  <Animated.View
                    key={promo.id}
                    entering={FadeIn.delay(Math.min(idx * 25, 250))}
                    style={styles.recordCard}
                  >
                    <View style={styles.recordTopRow}>
                      <View>
                        <Text style={styles.promoCodeTitle}>{promo.code}</Text>
                        <Text style={styles.recordEmail}>
                          Discount: {discountText} • Uses: {promo.used_count}/{promo.max_uses}
                        </Text>
                      </View>
                      <View style={[styles.statusPill, { backgroundColor: `${badgeColor}20`, borderColor: badgeColor }]}>
                        <Text style={[styles.statusPillText, { color: badgeColor }]}>
                          {isUsed ? 'REDEEMED' : 'AVAILABLE'}
                        </Text>
                      </View>
                    </View>

                    {redemption && (
                      <View style={styles.redemptionBox}>
                        <Text style={styles.redemptionText}>
                          Used by: {redemption.email} ({redemption.device_id}) on {formatDate(redemption.redeemed_at)}
                        </Text>
                      </View>
                    )}
                  </Animated.View>
                );
              })}
            </View>
          )}

          <BottomSpacing space={60} />
        </ScrollView>
      )}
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
  lockBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarSpacer: { width: 36, height: 36 },
  titleWrap: { alignItems: 'center' },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  adminBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
    backgroundColor: 'rgba(255, 159, 10, 0.14)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  adminBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#FF9F0A',
    letterSpacing: 0.6,
  },
  lockScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: 24,
  },
  lockContainer: {
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  lockCard: {
    backgroundColor: '#13131A',
    borderRadius: 24,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
  },
  lockIconCircle: {
    width: 66,
    height: 66,
    borderRadius: 33,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  lockTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  lockSub: {
    fontSize: 13,
    color: '#8E8E93',
    textAlign: 'center',
    lineHeight: 19,
    marginTop: 6,
    marginBottom: 18,
  },
  pinInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    height: 48,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 14,
  },
  pinInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 16,
    letterSpacing: 2,
  },
  pinErrorText: {
    color: '#FF453A',
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 8,
  },
  unlockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    height: 48,
    borderRadius: 14,
    marginTop: 16,
  },
  unlockBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#000000',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  statCard: {
    flex: 1,
    backgroundColor: '#13131A',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  statLabel: {
    fontSize: 10,
    color: '#8E8E93',
    marginTop: 2,
    fontWeight: '600',
  },
  tabRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 42,
    borderRadius: 13,
    backgroundColor: '#13131A',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  tabBtnText: {
    fontSize: 13,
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
    alignItems: 'flex-start',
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
    fontSize: 12.5,
    color: '#E5E5EA',
    fontWeight: '600',
    marginTop: 1,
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
});
