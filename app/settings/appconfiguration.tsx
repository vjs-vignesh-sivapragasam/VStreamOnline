import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Text, View, StatusBar } from '@/components/Themed';
import BlurGradientBackground from '@/components/BlurGradientBackground';
import BottomSpacing from '@/components/BottomSpacing';
import { useTheme } from '@/contexts/ThemeContext';
import { isHapticsSupported } from '@/utils/platform';
import { subscriptionService } from '@/services/SubscriptionService';
import {
  PromoCodeManager,
  PromoCodeRow,
  getSupabaseConfig,
} from '@/components/settings/PromoCodeManager';

const TRIAL_DAY_OPTIONS = [1, 2, 3, 5] as const;

export default function AppConfigurationScreen() {
  const { theme } = useTheme();
  const [activeTab, setActiveTab] = useState<'config' | 'promos'>('config');
  const [loading, setLoading] = useState(false);

  // App Configuration state
  const [trialDays, setTrialDays] = useState<number>(5);
  const [monthlyPrice, setMonthlyPrice] = useState<string>('19');
  const [upiId, setUpiId] = useState<string>('');
  const [payeeName, setPayeeName] = useState<string>('S Vignesh');
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [configMsg, setConfigMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [deviceCount, setDeviceCount] = useState<number>(0);
  const [subscriptionCount, setSubscriptionCount] = useState<number>(0);
  const [isClearingData, setIsClearingData] = useState(false);
  const [clearMsg, setClearMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Promo Codes state
  const [promoCodes, setPromoCodes] = useState<PromoCodeRow[]>([]);
  const [promoSearch, setPromoSearch] = useState('');

  const triggerHaptic = async (style = Haptics.ImpactFeedbackStyle.Light) => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(style);
    }
  };

  const fetchData = useCallback(async () => {
    const cfg = getSupabaseConfig();
    if (!cfg) {
      setConfigMsg({ ok: false, text: 'Supabase environment variables are not configured.' });
      return;
    }

    setLoading(true);
    const headers = {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${cfg.anonKey}`,
      Accept: 'application/json',
    };

    try {
      const [configRes, promosRes, devRes, subRes] = await Promise.all([
        fetch(`${cfg.url}/rest/v1/appConfigurationDetails?config_key=eq.default&limit=1&select=*`, {
          headers,
        }),
        fetch(`${cfg.url}/rest/v1/promoCodeDetails?order=created_at.desc&limit=200`, {
          headers,
        }),
        fetch(`${cfg.url}/rest/v1/deviceDetails?select=device_id`, {
          headers,
        }),
        fetch(`${cfg.url}/rest/v1/subscriptionDetails?select=id`, {
          headers,
        }),
      ]);

      if (configRes.ok) {
        const rows = await configRes.json();
        if (Array.isArray(rows) && rows[0]) {
          const row = rows[0];
          const mins = Number(row.trial_duration_minutes ?? 7200);
          const computedDays = Math.max(1, Math.round(mins / 1440));
          setTrialDays(computedDays);
          setMonthlyPrice(String(Number(row.monthly_price_inr ?? 19)));
          setUpiId(String(row.upi_id ?? ''));
          setPayeeName(String(row.payee_name ?? 'S Vignesh'));
        }
      }

      if (promosRes.ok) {
        const rows = await promosRes.json();
        setPromoCodes(Array.isArray(rows) ? rows : []);
      }

      if (devRes.ok) {
        const rows = await devRes.json();
        setDeviceCount(Array.isArray(rows) ? rows.length : 0);
      }

      if (subRes.ok) {
        const rows = await subRes.json();
        setSubscriptionCount(Array.isArray(rows) ? rows.length : 0);
      }
    } catch {
      setConfigMsg({ ok: false, text: 'Network error loading configuration from Supabase.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleSaveConfig = async () => {
    await triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setConfigMsg(null);

    const parsedPrice = parseFloat(monthlyPrice);
    if (isNaN(parsedPrice) || parsedPrice < 0) {
      setConfigMsg({ ok: false, text: 'Enter a valid monthly price (e.g. 19).' });
      return;
    }
    const cleanUpi = upiId.trim();
    if (!cleanUpi || !cleanUpi.includes('@')) {
      setConfigMsg({ ok: false, text: 'Enter a valid UPI ID (e.g. name@okaxis).' });
      return;
    }
    const cleanPayee = payeeName.trim() || 'S Vignesh';
    const trialDurationMinutes = Math.max(1, trialDays) * 24 * 60;

    const cfg = getSupabaseConfig();
    if (!cfg) {
      setConfigMsg({ ok: false, text: 'Supabase is not configured.' });
      return;
    }

    setIsSavingConfig(true);
    try {
      const res = await fetch(
        `${cfg.url}/rest/v1/appConfigurationDetails?config_key=eq.default`,
        {
          method: 'PATCH',
          headers: {
            apikey: cfg.anonKey,
            Authorization: `Bearer ${cfg.anonKey}`,
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          },
          body: JSON.stringify({
            trial_duration_minutes: trialDurationMinutes,
            monthly_price_inr: Number(parsedPrice.toFixed(2)),
            upi_id: cleanUpi,
            payee_name: cleanPayee,
          }),
        }
      );

      if (res.ok) {
        await subscriptionService.syncRemoteConfig().catch(() => {});
        setConfigMsg({
          ok: true,
          text: `Saved! Trial: ${trialDays}d • Price: ₹${parsedPrice} • UPI updated.`,
        });
      } else {
        const txt = await res.text();
        setConfigMsg({ ok: false, text: `Failed to save configuration: ${txt}` });
      }
    } catch {
      setConfigMsg({ ok: false, text: 'Network error saving configuration.' });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleClearTestingData = () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      'Clear Testing Data?',
      `This will permanently delete all registered devices (${deviceCount}) and subscription records (${subscriptionCount}) from Supabase for development testing.\n\nThis action cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All Data',
          style: 'destructive',
          onPress: async () => {
            const cfg = getSupabaseConfig();
            if (!cfg) {
              setClearMsg({ ok: false, text: 'Supabase is not configured.' });
              return;
            }
            setIsClearingData(true);
            setClearMsg(null);
            const headers = {
              apikey: cfg.anonKey,
              Authorization: `Bearer ${cfg.anonKey}`,
            };
            try {
              const [delSubs, delDevs] = await Promise.all([
                fetch(`${cfg.url}/rest/v1/subscriptionDetails?id=not.is.null`, {
                  method: 'DELETE',
                  headers,
                }),
                fetch(`${cfg.url}/rest/v1/deviceDetails?device_id=not.is.null`, {
                  method: 'DELETE',
                  headers,
                }),
              ]);

              if (!delSubs.ok || !delDevs.ok) {
                const errTxt = !delSubs.ok ? await delSubs.text() : await delDevs.text();
                setClearMsg({
                  ok: false,
                  text: `Delete failed (check RLS DELETE policies in supabase/subscriptions.sql): ${errTxt}`,
                });
                return;
              }

              setDeviceCount(0);
              setSubscriptionCount(0);
              setClearMsg({
                ok: true,
                text: 'Cleared all registered devices and subscription records.',
              });
              fetchData();
            } catch {
              setClearMsg({ ok: false, text: 'Network error clearing testing data.' });
            } finally {
              setIsClearingData(false);
            }
          },
        },
      ]
    );
  };
  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar />
      <BlurGradientBackground />

      {/* Top Bar */}
      <Animated.View entering={FadeInDown.duration(280)} style={styles.topBar}>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() => router.back()}
          activeOpacity={0.7}
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={styles.titleWrap}>
          <Text style={styles.headerTitle}>App Configuration</Text>
          <Text style={styles.headerSubtitle}>Admin Only • Settings & Promo Generator</Text>
        </View>
        <TouchableOpacity style={styles.iconBtn} onPress={fetchData} activeOpacity={0.7}>
          <Ionicons name="refresh" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </Animated.View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl refreshing={loading} onRefresh={fetchData} tintColor={theme.primary} />
          }
        >
          {/* Tabs: Configuration & Promo Code Generation */}
          <View style={styles.tabRow}>
            <TouchableOpacity
              style={[
                styles.tabBtn,
                activeTab === 'config' && {
                  backgroundColor: theme.primary,
                  borderColor: theme.primary,
                },
              ]}
              onPress={() => {
                triggerHaptic();
                setActiveTab('config');
              }}
              activeOpacity={0.8}
            >
              <Ionicons
                name="options-outline"
                size={16}
                color={activeTab === 'config' ? '#000000' : '#C7C7CC'}
              />
              <Text
                style={[
                  styles.tabBtnText,
                  activeTab === 'config' && { color: '#000000', fontWeight: '800' },
                ]}
              >
                Configuration
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.tabBtn,
                activeTab === 'promos' && {
                  backgroundColor: theme.primary,
                  borderColor: theme.primary,
                },
              ]}
              onPress={() => {
                triggerHaptic();
                setActiveTab('promos');
              }}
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

          {activeTab === 'config' ? (
            <Animated.View entering={FadeInDown.duration(260)}>
              {/* Trial Duration Card */}
              <LinearGradient
                colors={[`${theme.primary}20`, 'rgba(18, 20, 30, 0.96)']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[styles.card, { borderColor: `${theme.primary}38` }]}
              >
                <View style={styles.cardHeaderRow}>
                  <View style={[styles.cardIconBox, { backgroundColor: `${theme.primary}22` }]}>
                    <Ionicons name="hourglass-outline" size={18} color={theme.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>Free Trial Duration</Text>
                    <Text style={styles.cardSub}>
                      Select trial length in days ({trialDays * 1440} mins)
                    </Text>
                  </View>
                </View>

                <View style={styles.daysGrid}>
                  {TRIAL_DAY_OPTIONS.map((d) => {
                    const active = trialDays === d;
                    return (
                      <TouchableOpacity
                        key={d}
                        style={[
                          styles.dayPill,
                          active && {
                            backgroundColor: `${theme.primary}28`,
                            borderColor: theme.primary,
                          },
                        ]}
                        onPress={() => {
                          triggerHaptic();
                          setTrialDays(d);
                        }}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={[
                            styles.dayPillNumber,
                            active && { color: theme.primary },
                          ]}
                        >
                          {d}
                        </Text>
                        <Text
                          style={[
                            styles.dayPillUnit,
                            active && { color: theme.primary },
                          ]}
                        >
                          {d === 1 ? 'Day' : 'Days'}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </LinearGradient>

              {/* Monthly Price & UPI Card */}
              <View style={styles.card}>
                <View style={styles.cardHeaderRow}>
                  <View style={[styles.cardIconBox, { backgroundColor: 'rgba(48, 209, 88, 0.16)' }]}>
                    <Ionicons name="wallet-outline" size={18} color="#30D158" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>Pricing & UPI Details</Text>
                    <Text style={styles.cardSub}>
                      Default monthly price is ₹19; updates apply immediately
                    </Text>
                  </View>
                </View>

                <Text style={styles.fieldLabel}>Monthly Price (₹ INR)</Text>
                <View style={styles.inputWrap}>
                  <Text style={styles.currencyPrefix}>₹</Text>
                  <TextInput
                    style={styles.input}
                    value={monthlyPrice}
                    onChangeText={(txt) => setMonthlyPrice(txt.replace(/[^0-9.]/g, ''))}
                    keyboardType="numeric"
                    placeholder="19"
                    placeholderTextColor="#6E6E73"
                  />
                  <TouchableOpacity
                    style={styles.resetDefaultBtn}
                    onPress={() => {
                      triggerHaptic();
                      setMonthlyPrice('19');
                    }}
                  >
                    <Text style={styles.resetDefaultText}>Default ₹19</Text>
                  </TouchableOpacity>
                </View>

                <Text style={[styles.fieldLabel, { marginTop: 14 }]}>UPI ID</Text>
                <View style={styles.inputWrap}>
                  <Ionicons name="at-outline" size={17} color="#8E8E93" />
                  <TextInput
                    style={styles.input}
                    value={upiId}
                    onChangeText={setUpiId}
                    placeholder="username@okaxis"
                    placeholderTextColor="#6E6E73"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>

                <Text style={[styles.fieldLabel, { marginTop: 14 }]}>Payee Name</Text>
                <View style={styles.inputWrap}>
                  <Ionicons name="person-outline" size={17} color="#8E8E93" />
                  <TextInput
                    style={styles.input}
                    value={payeeName}
                    onChangeText={setPayeeName}
                    placeholder="S Vignesh"
                    placeholderTextColor="#6E6E73"
                  />
                </View>

                {configMsg && (
                  <View
                    style={[
                      styles.msgBanner,
                      {
                        backgroundColor: configMsg.ok
                          ? 'rgba(48, 209, 88, 0.14)'
                          : 'rgba(255, 69, 58, 0.14)',
                        borderColor: configMsg.ok
                          ? 'rgba(48, 209, 88, 0.4)'
                          : 'rgba(255, 69, 58, 0.4)',
                      },
                    ]}
                  >
                    <Ionicons
                      name={configMsg.ok ? 'checkmark-circle' : 'alert-circle'}
                      size={16}
                      color={configMsg.ok ? '#30D158' : '#FF453A'}
                    />
                    <Text
                      style={[
                        styles.msgText,
                        { color: configMsg.ok ? '#30D158' : '#FF453A' },
                      ]}
                    >
                      {configMsg.text}
                    </Text>
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.saveBtn, { backgroundColor: theme.primary }]}
                  onPress={handleSaveConfig}
                  disabled={isSavingConfig}
                  activeOpacity={0.85}
                >
                  {isSavingConfig ? (
                    <ActivityIndicator size="small" color="#000000" />
                  ) : (
                    <>
                      <Ionicons name="save-outline" size={18} color="#000000" />
                      <Text style={styles.saveBtnText}>Save Configuration</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>

              {/* Developer & Testing Clear Data Card */}
              <View style={[styles.card, styles.dangerCard]}>
                <View style={styles.cardHeaderRow}>
                  <View style={[styles.cardIconBox, { backgroundColor: 'rgba(255, 69, 58, 0.16)' }]}>
                    <Ionicons name="trash-outline" size={18} color="#FF453A" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>Developer & Testing</Text>
                    <Text style={styles.cardSub}>
                      Clear registered devices ({deviceCount}) & subscriptions ({subscriptionCount})
                    </Text>
                  </View>
                </View>

                {clearMsg && (
                  <View
                    style={[
                      styles.msgBanner,
                      {
                        marginTop: 0,
                        marginBottom: 12,
                        backgroundColor: clearMsg.ok
                          ? 'rgba(52, 211, 153, 0.14)'
                          : 'rgba(255, 69, 58, 0.14)',
                        borderColor: clearMsg.ok
                          ? 'rgba(52, 211, 153, 0.4)'
                          : 'rgba(255, 69, 58, 0.4)',
                      },
                    ]}
                  >
                    <Ionicons
                      name={clearMsg.ok ? 'checkmark-circle' : 'alert-circle'}
                      size={16}
                      color={clearMsg.ok ? '#34D399' : '#FF453A'}
                    />
                    <Text
                      style={[
                        styles.msgText,
                        { color: clearMsg.ok ? '#34D399' : '#FF453A' },
                      ]}
                    >
                      {clearMsg.text}
                    </Text>
                  </View>
                )}

                <TouchableOpacity
                  style={styles.clearDataBtn}
                  onPress={handleClearTestingData}
                  disabled={isClearingData}
                  activeOpacity={0.85}
                >
                  {isClearingData ? (
                    <ActivityIndicator size="small" color="#FF453A" />
                  ) : (
                    <>
                      <Ionicons name="warning-outline" size={17} color="#FF453A" />
                      <Text style={styles.clearDataBtnText}>
                        Clear Registered Devices & Subscriptions
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </Animated.View>
          ) : (
            <View>
              <View style={styles.searchWrap}>
                <Ionicons name="search-outline" size={17} color="#8E8E93" style={{ marginRight: 8 }} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search promo codes..."
                  placeholderTextColor="#6E6E73"
                  value={promoSearch}
                  onChangeText={setPromoSearch}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {promoSearch.length > 0 && (
                  <TouchableOpacity onPress={() => setPromoSearch('')} hitSlop={8}>
                    <Ionicons name="close-circle" size={18} color="#8E8E93" />
                  </TouchableOpacity>
                )}
              </View>

              <PromoCodeManager
                promoCodes={promoCodes}
                searchQuery={promoSearch}
                onRefresh={fetchData}
                onPromoCodesChange={setPromoCodes}
              />
            </View>
          )}

          <BottomSpacing space={60} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  dangerCard: {
    borderColor: 'rgba(255, 69, 58, 0.25)',
    backgroundColor: 'rgba(255, 69, 58, 0.05)',
  },
  clearDataBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 46,
    borderRadius: 13,
    backgroundColor: 'rgba(255, 69, 58, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 69, 58, 0.42)',
  },
  clearDataBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FF453A',
  },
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
  tabRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#13131A',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  tabBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#C7C7CC',
  },
  card: {
    backgroundColor: '#13131A',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    padding: 16,
    marginBottom: 14,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  cardIconBox: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  cardSub: {
    fontSize: 12,
    color: '#8E8E93',
    marginTop: 2,
  },
  daysGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  dayPill: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayPillNumber: {
    fontSize: 18,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  dayPillUnit: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#A1A1AA',
    marginTop: 2,
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#A1A1AA',
    marginBottom: 6,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    height: 46,
    paddingHorizontal: 12,
  },
  currencyPrefix: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  input: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
  },
  resetDefaultBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  resetDefaultText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#D1D1D6',
  },
  msgBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  msgText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 46,
    borderRadius: 13,
    marginTop: 16,
  },
  saveBtnText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#000000',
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
});
