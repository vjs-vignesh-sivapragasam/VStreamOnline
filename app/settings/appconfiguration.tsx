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
import { getSupabaseConfig } from '@/components/settings/PromoCodeManager';

const DEFAULT_TRIAL_DAYS = 30;

export default function AppConfigurationScreen() {
  const { theme } = useTheme();
  const [loading, setLoading] = useState(false);

  // App Configuration state
  const [trialDays, setTrialDays] = useState<string>(String(DEFAULT_TRIAL_DAYS));
  const [monthlyPrice, setMonthlyPrice] = useState<string>('19');
  const [upiId, setUpiId] = useState<string>('');
  const [payeeName, setPayeeName] = useState<string>('S Vignesh');
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [configMsg, setConfigMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [deviceCount, setDeviceCount] = useState<number>(0);
  const [subscriptionCount, setSubscriptionCount] = useState<number>(0);
  const [isClearingData, setIsClearingData] = useState(false);
  const [clearMsg, setClearMsg] = useState<{ ok: boolean; text: string } | null>(null);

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
      const [configRes, devRes, subRes] = await Promise.all([
        fetch(`${cfg.url}/rest/v1/appConfigurationDetails?config_key=eq.default&limit=1&select=*`, {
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
          const mins = Number(row.trial_duration_minutes ?? DEFAULT_TRIAL_DAYS * 1440);
          const computedDays = Math.max(1, Math.round(mins / 1440));
          setTrialDays(String(computedDays));
          setMonthlyPrice(String(Number(row.monthly_price_inr ?? 19)));
          setUpiId(String(row.upi_id ?? ''));
          setPayeeName(String(row.payee_name ?? 'S Vignesh'));
        }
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

    const parsedTrialDays = parseInt(trialDays, 10);
    if (isNaN(parsedTrialDays) || parsedTrialDays < 1) {
      setConfigMsg({ ok: false, text: 'Enter a valid free trial duration in days (e.g. 30).' });
      return;
    }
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
    const trialDurationMinutes = parsedTrialDays * 24 * 60;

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
          <Text style={styles.headerSubtitle}>Admin Only • Trial, Pricing & UPI</Text>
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
            {/* Live Overview Hero Card */}
            <Animated.View entering={FadeInDown.duration(240)}>
              <LinearGradient
                colors={[`${theme.primary}22`, 'rgba(18, 20, 30, 0.96)']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[styles.heroOverviewCard, { borderColor: `${theme.primary}40` }]}
              >
                <View style={styles.heroOverviewTop}>
                  <View style={[styles.heroBadgePill, { borderColor: `${theme.primary}44`, backgroundColor: `${theme.primary}18` }]}>
                    <Ionicons name="options-outline" size={12} color={theme.primary} />
                    <Text style={[styles.heroBadgeText, { color: theme.primary }]}>ACTIVE CONFIGURATION</Text>
                  </View>
                  <Text style={styles.heroMinsText}>{(parseInt(trialDays, 10) || DEFAULT_TRIAL_DAYS) * 1440} mins trial</Text>
                </View>

                <View style={styles.heroStatsRow}>
                  <View style={styles.heroStatItem}>
                    <Text style={styles.heroStatLabel}>Free Trial</Text>
                    <Text style={[styles.heroStatValue, { color: theme.primary }]}>
                      {parseInt(trialDays, 10) || DEFAULT_TRIAL_DAYS}{' '}
                      {(parseInt(trialDays, 10) || DEFAULT_TRIAL_DAYS) === 1 ? 'Day' : 'Days'}
                    </Text>
                  </View>
                  <View style={styles.heroStatDivider} />
                  <View style={styles.heroStatItem}>
                    <Text style={styles.heroStatLabel}>Monthly Pass</Text>
                    <Text style={[styles.heroStatValue, { color: '#30D158' }]}>
                      ₹{monthlyPrice || '19'}
                    </Text>
                  </View>
                  <View style={styles.heroStatDivider} />
                  <View style={styles.heroStatItem}>
                    <Text style={styles.heroStatLabel}>Devices</Text>
                    <Text style={styles.heroStatValue}>{deviceCount}</Text>
                  </View>
                </View>
              </LinearGradient>
            </Animated.View>

            {/* Free Trial Duration Section */}
            <Animated.View entering={FadeInDown.delay(40).duration(250)} style={styles.sectionCard}>
              <View style={styles.cardHeaderRow}>
                <View style={[styles.cardIconBox, { backgroundColor: `${theme.primary}20` }]}>
                  <Ionicons name="hourglass-outline" size={18} color={theme.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>Free Trial Duration</Text>
                  <Text style={styles.cardSub}>
                    Default is 30 days for newly registered devices
                  </Text>
                </View>
              </View>

              <Text style={styles.fieldLabel}>TRIAL DURATION (DAYS)</Text>
              <View style={styles.inputWrap}>
                <Ionicons name="calendar-outline" size={17} color="#8E8E93" />
                <TextInput
                  style={styles.input}
                  value={trialDays}
                  onChangeText={(txt) => setTrialDays(txt.replace(/[^0-9]/g, ''))}
                  keyboardType="numeric"
                  placeholder="30"
                  placeholderTextColor="#6E6E73"
                />
                <TouchableOpacity
                  style={styles.resetDefaultBtn}
                  onPress={() => {
                    triggerHaptic();
                    setTrialDays(String(DEFAULT_TRIAL_DAYS));
                  }}
                >
                  <Text style={styles.resetDefaultText}>Default 30d</Text>
                </TouchableOpacity>
              </View>
            </Animated.View>

            {/* Pricing & UPI Section */}
            <Animated.View entering={FadeInDown.delay(80).duration(260)} style={styles.sectionCard}>
              <View style={styles.cardHeaderRow}>
                <View style={[styles.cardIconBox, { backgroundColor: 'rgba(48, 209, 88, 0.16)' }]}>
                  <Ionicons name="wallet-outline" size={18} color="#30D158" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>Pricing & UPI Billing</Text>
                  <Text style={styles.cardSub}>
                    Changes sync immediately to subscriber checkout
                  </Text>
                </View>
              </View>

              <Text style={styles.fieldLabel}>MONTHLY PRICE (₹ INR)</Text>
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

              <Text style={[styles.fieldLabel, { marginTop: 14 }]}>PAYEE NAME</Text>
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
                activeOpacity={0.85}
                style={{ marginTop: 16 }}
                onPress={handleSaveConfig}
                disabled={isSavingConfig}
              >
                <LinearGradient
                  colors={[theme.primary, '#7C3AED']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.saveGradientBtn}
                >
                  {isSavingConfig ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="save-outline" size={18} color="#FFFFFF" />
                      <Text style={styles.saveGradientBtnText}>Save Configuration</Text>
                    </>
                  )}
                </LinearGradient>
              </TouchableOpacity>
            </Animated.View>

            {/* Developer & Testing Clear Data Card */}
            <Animated.View entering={FadeInDown.delay(120).duration(260)} style={[styles.sectionCard, styles.dangerCard]}>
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
            </Animated.View>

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
    flexWrap: 'wrap',
    gap: 8,
    width: '100%',
  },
  dayPill: {
    flex: 1,
    minWidth: 56,
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  defaultMiniTag: {
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 6,
    marginBottom: 4,
  },
  defaultMiniTagText: {
    fontSize: 8,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  heroOverviewCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    marginBottom: 14,
  },
  heroOverviewTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  heroBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  heroBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  heroMinsText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#A1A1AA',
  },
  heroStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  heroStatItem: {
    flex: 1,
    alignItems: 'center',
  },
  heroStatLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#8E8E93',
    marginBottom: 3,
  },
  heroStatValue: {
    fontSize: 17,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  heroStatDivider: {
    width: 1,
    height: 30,
    backgroundColor: 'rgba(255,255,255,0.09)',
  },
  sectionCard: {
    backgroundColor: 'rgba(255,255,255,0.045)',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    padding: 16,
    marginBottom: 14,
  },
  saveGradientBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 14,
  },
  saveGradientBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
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
