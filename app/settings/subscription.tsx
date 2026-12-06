import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Linking,
  Platform,
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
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
import { subscriptionService } from '@/services/SubscriptionService';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SubscriptionScreen() {
  const { theme } = useTheme();
  const initialState = subscriptionService.getState();
  const initialRemote = subscriptionService.getRemoteConfig();

  const [subState, setSubState] = useState(initialState);
  const [remoteCfg, setRemoteCfg] = useState(initialRemote);

  const [username, setUsername] = useState(initialState.username || '');
  const [email, setEmail] = useState(initialState.email || '');
  const [promoCode, setPromoCode] = useState(initialState.promoCode || '');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [finalAmount, setFinalAmount] = useState(initialRemote.monthlyPriceInr);
  const [promoFeedback, setPromoFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);

  const [focusedField, setFocusedField] = useState<'username' | 'email' | 'promo' | 'utr' | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [awaitingPaymentConfirm, setAwaitingPaymentConfirm] = useState(false);
  const [transactionRef, setTransactionRef] = useState('');
  const [isActivating, setIsActivating] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Animations
  const badgePulse = useSharedValue(1);
  const submitScale = useSharedValue(1);

  useEffect(() => {
    badgePulse.value = withRepeat(
      withSequence(
        withTiming(1.08, { duration: 1200 }),
        withTiming(1, { duration: 1200 })
      ),
      -1,
      true
    );
  }, [badgePulse]);

  const badgePulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: badgePulse.value }],
  }));

  const submitAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: submitScale.value }],
  }));

  useEffect(() => {
    subscriptionService.syncRemoteConfig().then((cfg) => {
      setRemoteCfg(cfg);
      if (!promoFeedback?.ok) {
        setFinalAmount(cfg.monthlyPriceInr);
      }
    });
    const unsub = subscriptionService.subscribe(() => {
      setSubState(subscriptionService.getState());
      setRemoteCfg(subscriptionService.getRemoteConfig());
    });
    return unsub;
  }, [promoFeedback?.ok]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2800);
  };

  const triggerHaptic = async (style = Haptics.ImpactFeedbackStyle.Light) => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(style);
    }
  };

  const handleApplyPromo = async () => {
    await triggerHaptic();
    if (!promoCode.trim()) {
      setPromoFeedback({ ok: false, text: 'Enter a promo code.' });
      return;
    }
    setIsApplyingPromo(true);
    try {
      const res = await subscriptionService.validatePromoCode(promoCode);
      setDiscountAmount(res.discountAmountInr);
      setFinalAmount(res.finalAmountInr);
      setPromoFeedback({ ok: res.valid, text: res.message });
    } finally {
      setIsApplyingPromo(false);
    }
  };

  const handleCopyUpi = async () => {
    await triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    await Clipboard.setStringAsync(remoteCfg.upiId);
    showToast('GPay UPI ID copied!');
  };

  const handleSubmit = async () => {
    await triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setFormError(null);

    if (!username.trim()) {
      setFormError('Username is required.');
      return;
    }
    if (!email.trim() || !EMAIL_REGEX.test(email.trim())) {
      setFormError('Please enter a valid Email ID.');
      return;
    }

    setIsSubmitting(true);
    try {
      await subscriptionService.createSubscriptionAttempt({
        username: username.trim(),
        email: email.trim(),
        promoCode: promoFeedback?.ok ? promoCode.trim().toUpperCase() : undefined,
        discountAmountInr: discountAmount,
        finalAmountInr: finalAmount,
      });

      if (finalAmount <= 0) {
        showToast('Subscription activated!');
        return;
      }

      const amountStr = finalAmount.toFixed(2);
      const note = `StreamPlay Monthly Subscription (${username.trim()})`;
      const gpayUrl = `tez://upi/pay?pa=${remoteCfg.upiId}&pn=${encodeURIComponent(
        remoteCfg.payeeName
      )}&am=${amountStr}&cu=INR&tn=${encodeURIComponent(note)}`;
      const genericUpiUrl = `upi://pay?pa=${remoteCfg.upiId}&pn=${encodeURIComponent(
        remoteCfg.payeeName
      )}&am=${amountStr}&cu=INR&tn=${encodeURIComponent(note)}`;

      setAwaitingPaymentConfirm(true);

      try {
        await Linking.openURL(gpayUrl);
      } catch {
        try {
          await Linking.openURL(genericUpiUrl);
        } catch {
          await Clipboard.setStringAsync(remoteCfg.upiId);
          showToast(`UPI ID (${remoteCfg.upiId}) copied! Pay ₹${amountStr} in Google Pay.`);
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmPayment = async () => {
    await triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setFormError(null);
    if (!username.trim() || !email.trim() || !EMAIL_REGEX.test(email.trim())) {
      setFormError('Username and valid Email ID are required.');
      return;
    }
    setIsActivating(true);
    try {
      await subscriptionService.activateSubscription({
        username: username.trim(),
        email: email.trim(),
        transactionRef: transactionRef.trim() || undefined,
        promoCode: promoFeedback?.ok ? promoCode.trim().toUpperCase() : undefined,
        discountAmountInr: discountAmount,
        finalAmountInr: finalAmount,
      });
      setAwaitingPaymentConfirm(false);
      showToast('Monthly subscription activated! Enjoy unlimited streaming & offline downloads.');
    } finally {
      setIsActivating(false);
    }
  };

  const handleRestoreByEmail = async () => {
    await triggerHaptic();
    if (!email.trim() || !EMAIL_REGEX.test(email.trim())) {
      setFormError('Enter your registered Email ID to restore subscription.');
      return;
    }
    setIsActivating(true);
    try {
      const res = await subscriptionService.restoreByEmail(email.trim());
      if (res.found) {
        setFormError(null);
        showToast(res.message);
      } else {
        setFormError(res.message);
      }
    } finally {
      setIsActivating(false);
    }
  };

  const isSubscribed = subscriptionService.isSubscribedActive();
  const isTrial = subscriptionService.isTrialActive();
  const statusLabel = subscriptionService.getTrialRemainingLabel();
  const canGoBack = subscriptionService.hasAccess();

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar />
      <BlurGradientBackground />

      {/* Top Bar */}
      <Animated.View entering={FadeInDown.duration(320)} style={styles.topBar}>
        {canGoBack ? (
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => router.back()}
            activeOpacity={0.7}
            hitSlop={8}
          >
            <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
          </TouchableOpacity>
        ) : (
          <View style={styles.topBarSpacer} />
        )}
        <Text style={styles.headerTitle}>StreamPlay Pass</Text>
        <View style={styles.topBarSpacer} />
      </Animated.View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Animated Hero Plan Card */}
          <Animated.View entering={FadeInDown.delay(60).springify().damping(16)}>
            <LinearGradient
              colors={[`${theme.primary}38`, '#161622', '#0B0B10']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.planCard, { borderColor: `${theme.primary}55` }]}
            >
              <View style={styles.planHeaderRow}>
                <Animated.View
                  style={[
                    styles.planBadge,
                    badgePulseStyle,
                    { backgroundColor: `${theme.primary}25`, borderColor: theme.primary },
                  ]}
                >
                  <Ionicons name="diamond" size={13} color={theme.primary} />
                  <Text style={[styles.planBadgeText, { color: theme.primary }]}>MONTHLY PASS</Text>
                </Animated.View>
                <View
                  style={[
                    styles.statusBadge,
                    {
                      backgroundColor: isSubscribed
                        ? 'rgba(48, 209, 88, 0.16)'
                        : isTrial
                        ? 'rgba(255, 159, 10, 0.16)'
                        : 'rgba(255, 69, 58, 0.16)',
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusBadgeText,
                      { color: isSubscribed ? '#30D158' : isTrial ? '#FF9F0A' : '#FF453A' },
                    ]}
                  >
                    {statusLabel}
                  </Text>
                </View>
              </View>

              <View style={styles.priceRow}>
                <Text style={styles.priceCurrency}>₹</Text>
                <Text style={styles.priceAmount}>{finalAmount}</Text>
                <Text style={styles.pricePeriod}>/ month</Text>
                {discountAmount > 0 && (
                  <View style={styles.discountChip}>
                    <Text style={styles.strikePrice}>₹{remoteCfg.monthlyPriceInr}</Text>
                    <Text style={styles.saveTag}>SAVE ₹{discountAmount}</Text>
                  </View>
                )}
              </View>

              <Text style={styles.planDesc}>
                Unlimited 4K streaming, Stremio addons, and offline downloads across your library.
              </Text>

              <View style={styles.perksGrid}>
                {[
                  { icon: 'cloud-download-outline', text: 'Offline Downloads' },
                  { icon: 'sparkles-outline', text: '4K & All Addons' },
                  { icon: 'shield-checkmark-outline', text: 'Direct GPay UPI' },
                  { icon: 'flash-outline', text: 'Instant Unlock' },
                ].map((perk, idx) => (
                  <Animated.View
                    key={perk.text}
                    entering={FadeIn.delay(140 + idx * 50)}
                    style={styles.perkChip}
                  >
                    <Ionicons name={perk.icon as any} size={14} color={theme.primary} />
                    <Text style={styles.perkChipText}>{perk.text}</Text>
                  </Animated.View>
                ))}
              </View>
            </LinearGradient>
          </Animated.View>

          {isSubscribed ? (
            <Animated.View entering={FadeInUp.springify().damping(16)} style={styles.activeBox}>
              <View style={styles.activeIconCircle}>
                <Ionicons name="checkmark-circle" size={46} color="#30D158" />
              </View>
              <Text style={styles.activeTitle}>Subscription Active</Text>
              <Text style={styles.activeSub}>
                {subState.username} • {subState.email}
              </Text>
              {subState.expiresAt && (
                <View style={styles.expiryPill}>
                  <Text style={styles.activeExpiry}>
                    Valid until {new Date(subState.expiresAt).toLocaleDateString()}
                  </Text>
                </View>
              )}
            </Animated.View>
          ) : (
            <Animated.View
              entering={FadeInDown.delay(140).springify().damping(16)}
              style={styles.formCard}
            >
              <Text style={styles.sectionLabel}>Account Details (Mandatory)</Text>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>
                  Username <Text style={styles.requiredStar}>*</Text>
                </Text>
                <View
                  style={[
                    styles.inputWrap,
                    focusedField === 'username' && { borderColor: theme.primary, backgroundColor: 'rgba(255,255,255,0.08)' },
                  ]}
                >
                  <Ionicons
                    name="person-outline"
                    size={18}
                    color={focusedField === 'username' ? theme.primary : '#8E8E93'}
                    style={styles.inputIcon}
                  />
                  <TextInput
                    style={styles.input}
                    placeholder="Enter your username"
                    placeholderTextColor="#6E6E73"
                    value={username}
                    onChangeText={setUsername}
                    onFocus={() => setFocusedField('username')}
                    onBlur={() => setFocusedField(null)}
                    autoCapitalize="words"
                  />
                </View>
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>
                  Email ID <Text style={styles.requiredStar}>*</Text>
                </Text>
                <View
                  style={[
                    styles.inputWrap,
                    focusedField === 'email' && { borderColor: theme.primary, backgroundColor: 'rgba(255,255,255,0.08)' },
                  ]}
                >
                  <Ionicons
                    name="mail-outline"
                    size={18}
                    color={focusedField === 'email' ? theme.primary : '#8E8E93'}
                    style={styles.inputIcon}
                  />
                  <TextInput
                    style={styles.input}
                    placeholder="you@example.com"
                    placeholderTextColor="#6E6E73"
                    value={email}
                    onChangeText={setEmail}
                    onFocus={() => setFocusedField('email')}
                    onBlur={() => setFocusedField(null)}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Promo Code (Single-Use)</Text>
                <View style={styles.promoRow}>
                  <View
                    style={[
                      styles.inputWrap,
                      { flex: 1 },
                      focusedField === 'promo' && { borderColor: theme.primary, backgroundColor: 'rgba(255,255,255,0.08)' },
                    ]}
                  >
                    <Ionicons
                      name="pricetag-outline"
                      size={18}
                      color={focusedField === 'promo' ? theme.primary : '#8E8E93'}
                      style={styles.inputIcon}
                    />
                    <TextInput
                      style={styles.input}
                      placeholder="Enter promo code"
                      placeholderTextColor="#6E6E73"
                      value={promoCode}
                      onChangeText={setPromoCode}
                      onFocus={() => setFocusedField('promo')}
                      onBlur={() => setFocusedField(null)}
                      autoCapitalize="characters"
                      autoCorrect={false}
                    />
                  </View>
                  <TouchableOpacity
                    style={[styles.applyPromoBtn, { backgroundColor: theme.iconBg, borderColor: theme.primary }]}
                    onPress={handleApplyPromo}
                    disabled={isApplyingPromo}
                    activeOpacity={0.75}
                  >
                    {isApplyingPromo ? (
                      <ActivityIndicator size="small" color={theme.primary} />
                    ) : (
                      <Text style={[styles.applyPromoText, { color: theme.primary }]}>Apply</Text>
                    )}
                  </TouchableOpacity>
                </View>
                {promoFeedback && (
                  <Animated.Text
                    entering={FadeIn.duration(200)}
                    style={[
                      styles.promoFeedback,
                      { color: promoFeedback.ok ? '#30D158' : '#FF453A' },
                    ]}
                  >
                    {promoFeedback.text}
                  </Animated.Text>
                )}
              </View>

              {/* Price Breakdown */}
              <View style={styles.summaryBox}>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Monthly Plan</Text>
                  <Text style={styles.summaryValue}>₹{remoteCfg.monthlyPriceInr.toFixed(2)}</Text>
                </View>
                {discountAmount > 0 && (
                  <View style={styles.summaryRow}>
                    <Text style={[styles.summaryLabel, { color: '#30D158' }]}>Promo Discount</Text>
                    <Text style={[styles.summaryValue, { color: '#30D158' }]}>
                      -₹{discountAmount.toFixed(2)}
                    </Text>
                  </View>
                )}
                <View style={styles.summaryDivider} />
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryTotalLabel}>Total Payable</Text>
                  <Text style={styles.summaryTotalValue}>₹{finalAmount.toFixed(2)}</Text>
                </View>
              </View>

              {/* Google Pay UPI Info */}
              <View style={styles.upiBox}>
                <View style={styles.gpayBadge}>
                  <Ionicons name="logo-google" size={16} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.upiBoxLabel}>Google Pay UPI ID</Text>
                  <Text style={styles.upiBoxValue} numberOfLines={1}>
                    {remoteCfg.upiId}
                  </Text>
                </View>
                <TouchableOpacity style={styles.copyUpiBtn} onPress={handleCopyUpi} activeOpacity={0.75}>
                  <Ionicons name="copy-outline" size={15} color="#FFFFFF" />
                  <Text style={styles.copyUpiText}>Copy</Text>
                </TouchableOpacity>
              </View>

              {formError && (
                <Animated.Text entering={FadeIn.duration(180)} style={styles.errorText}>
                  {formError}
                </Animated.Text>
              )}

              <Animated.View style={submitAnimStyle}>
                <Pressable
                  style={[styles.submitBtn, { backgroundColor: theme.primary }]}
                  onPressIn={() => {
                    submitScale.value = withSpring(0.96, { damping: 15, stiffness: 300 });
                  }}
                  onPressOut={() => {
                    submitScale.value = withSpring(1, { damping: 15, stiffness: 300 });
                  }}
                  onPress={handleSubmit}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <ActivityIndicator size="small" color="#000000" />
                  ) : (
                    <>
                      <Ionicons name="logo-google" size={18} color="#000000" />
                      <Text style={styles.submitBtnText}>
                        {finalAmount <= 0
                          ? 'Activate Free Subscription'
                          : `Submit & Pay ₹${finalAmount} via Google Pay`}
                      </Text>
                    </>
                  )}
                </Pressable>
              </Animated.View>

              {awaitingPaymentConfirm && (
                <Animated.View entering={FadeInUp.springify().damping(15)} style={styles.confirmBox}>
                  <Text style={styles.confirmTitle}>Completed payment in Google Pay?</Text>
                  <Text style={styles.confirmSub}>
                    Enter your UPI Transaction ID / UTR (optional) and tap below to unlock your subscription.
                  </Text>
                  <View
                    style={[
                      styles.inputWrap,
                      { marginTop: 10 },
                      focusedField === 'utr' && { borderColor: '#30D158' },
                    ]}
                  >
                    <Ionicons name="receipt-outline" size={18} color="#8E8E93" style={styles.inputIcon} />
                    <TextInput
                      style={styles.input}
                      placeholder="UPI Transaction Ref / UTR"
                      placeholderTextColor="#6E6E73"
                      value={transactionRef}
                      onChangeText={setTransactionRef}
                      onFocus={() => setFocusedField('utr')}
                      onBlur={() => setFocusedField(null)}
                      autoCapitalize="characters"
                    />
                  </View>
                  <TouchableOpacity
                    style={styles.confirmBtn}
                    onPress={handleConfirmPayment}
                    disabled={isActivating}
                    activeOpacity={0.85}
                  >
                    {isActivating ? (
                      <ActivityIndicator size="small" color="#000000" />
                    ) : (
                      <Text style={styles.confirmBtnText}>Verify & Activate Subscription</Text>
                    )}
                  </TouchableOpacity>
                </Animated.View>
              )}

              <TouchableOpacity
                style={styles.restoreBtn}
                onPress={handleRestoreByEmail}
                disabled={isActivating}
                activeOpacity={0.7}
              >
                <Text style={styles.restoreBtnText}>Already subscribed? Restore using Email ID</Text>
              </TouchableOpacity>
            </Animated.View>
          )}

          {toastMsg && (
            <Animated.View entering={FadeInUp.duration(220)} style={styles.toastBanner}>
              <Ionicons name="checkmark-circle" size={18} color="#30D158" />
              <Text style={styles.toastText}>{toastMsg}</Text>
            </Animated.View>
          )}

          <BottomSpacing space={60} />
        </ScrollView>
      </KeyboardAvoidingView>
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
  topBarSpacer: { width: 36, height: 36 },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  planCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 18,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 14,
    elevation: 6,
  },
  planHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  planBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  planBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 8,
    flexWrap: 'wrap',
  },
  priceCurrency: {
    fontSize: 22,
    fontWeight: '800',
    color: '#FFFFFF',
    marginRight: 2,
  },
  priceAmount: {
    fontSize: 42,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  pricePeriod: {
    fontSize: 14,
    color: '#8E8E93',
    marginLeft: 6,
    fontWeight: '600',
  },
  discountChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 12,
  },
  strikePrice: {
    fontSize: 15,
    color: '#8E8E93',
    textDecorationLine: 'line-through',
  },
  saveTag: {
    fontSize: 11,
    fontWeight: '800',
    color: '#30D158',
    backgroundColor: 'rgba(48, 209, 88, 0.16)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  planDesc: {
    fontSize: 13,
    color: '#C7C7CC',
    lineHeight: 19,
    marginBottom: 14,
  },
  perksGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  perkChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
  },
  perkChipText: {
    fontSize: 12,
    color: '#E5E5EA',
    fontWeight: '600',
  },
  formCard: {
    backgroundColor: '#13131A',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    padding: 16,
  },
  sectionLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 14,
  },
  inputGroup: {
    marginBottom: 14,
  },
  inputLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#C7C7CC',
    marginBottom: 6,
  },
  requiredStar: {
    color: '#FF453A',
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    height: 46,
    paddingHorizontal: 12,
  },
  inputIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
    paddingVertical: 0,
  },
  promoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  applyPromoBtn: {
    height: 46,
    paddingHorizontal: 16,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyPromoText: {
    fontSize: 13,
    fontWeight: '700',
  },
  promoFeedback: {
    fontSize: 12,
    marginTop: 6,
    fontWeight: '600',
  },
  summaryBox: {
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
    padding: 12,
    marginBottom: 14,
    gap: 6,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryLabel: {
    fontSize: 12.5,
    color: '#8E8E93',
    fontWeight: '500',
  },
  summaryValue: {
    fontSize: 12.5,
    color: '#E5E5EA',
    fontWeight: '600',
  },
  summaryDivider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
    marginVertical: 2,
  },
  summaryTotalLabel: {
    fontSize: 13.5,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  summaryTotalValue: {
    fontSize: 15,
    color: '#FFFFFF',
    fontWeight: '800',
  },
  upiBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    padding: 12,
    marginBottom: 14,
    gap: 10,
  },
  gpayBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  upiBoxLabel: {
    fontSize: 11,
    color: '#8E8E93',
    fontWeight: '600',
  },
  upiBoxValue: {
    fontSize: 13.5,
    color: '#FFFFFF',
    fontWeight: '700',
    marginTop: 2,
  },
  copyUpiBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
  },
  copyUpiText: {
    fontSize: 12,
    color: '#FFFFFF',
    fontWeight: '600',
  },
  errorText: {
    color: '#FF453A',
    fontSize: 12.5,
    fontWeight: '600',
    marginBottom: 10,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 52,
    borderRadius: 15,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  submitBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#000000',
  },
  confirmBox: {
    marginTop: 16,
    padding: 14,
    borderRadius: 15,
    backgroundColor: 'rgba(48, 209, 88, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(48, 209, 88, 0.35)',
  },
  confirmTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  confirmSub: {
    fontSize: 12,
    color: '#C7C7CC',
    marginTop: 4,
    lineHeight: 17,
  },
  confirmBtn: {
    marginTop: 12,
    height: 46,
    borderRadius: 12,
    backgroundColor: '#30D158',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#000000',
  },
  restoreBtn: {
    marginTop: 14,
    alignItems: 'center',
    paddingVertical: 6,
  },
  restoreBtnText: {
    fontSize: 12.5,
    color: '#8E8E93',
    textDecorationLine: 'underline',
  },
  activeBox: {
    backgroundColor: 'rgba(48, 209, 88, 0.08)',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(48, 209, 88, 0.35)',
    padding: 24,
    alignItems: 'center',
  },
  activeIconCircle: {
    marginBottom: 4,
  },
  activeTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 6,
  },
  activeSub: {
    fontSize: 13,
    color: '#C7C7CC',
    marginTop: 4,
  },
  expiryPill: {
    marginTop: 10,
    backgroundColor: 'rgba(48, 209, 88, 0.16)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 10,
  },
  activeExpiry: {
    fontSize: 12,
    color: '#30D158',
    fontWeight: '700',
  },
  toastBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#1C1C22',
    borderWidth: 1,
    borderColor: 'rgba(48, 209, 88, 0.4)',
  },
  toastText: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '600',
  },
});
