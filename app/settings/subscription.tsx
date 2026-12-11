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
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  ZoomIn,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Text, StatusBar } from '@/components/Themed';
import { useTheme } from '@/contexts/ThemeContext';
import { isHapticsSupported } from '@/utils/platform';
import { subscriptionService } from '@/services/SubscriptionService';

const PASS_PERKS: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  desc: string;
  color: string;
}[] = [
  {
    icon: 'cloud-download-outline',
    title: 'Unlimited Offline Downloads',
    desc: 'Save movies, series & YouTube clips to watch anywhere',
    color: '#34D399',
  },
  {
    icon: 'sparkles-outline',
    title: '4K Streaming & All Addons',
    desc: 'Full access to Stremio addons, OpenSubtitles & HD streams',
    color: '#FFB800',
  },
  {
    icon: 'shield-checkmark-outline',
    title: 'Instant Direct GPay UPI',
    desc: 'Zero hidden fees — unlock immediately after payment',
    color: '#38BDF8',
  },
];

export default function SubscriptionScreen() {
  const { theme } = useTheme();
  const initialState = subscriptionService.getState();
  const initialRemote = subscriptionService.getRemoteConfig();

  const [subState, setSubState] = useState(initialState);
  const [remoteCfg, setRemoteCfg] = useState(initialRemote);

  const [promoCode, setPromoCode] = useState(initialState.promoCode || '');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [finalAmount, setFinalAmount] = useState(initialRemote.monthlyPriceInr);
  const [promoFeedback, setPromoFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isApplyingPromo, setIsApplyingPromo] = useState(false);

  const [focusedField, setFocusedField] = useState<'promo' | 'utr' | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [awaitingPaymentConfirm, setAwaitingPaymentConfirm] = useState(false);
  const [transactionRef, setTransactionRef] = useState('');
  const [isActivating, setIsActivating] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Wizard-style ambient & hero animations
  const floatY = useSharedValue(0);
  const pulseScale = useSharedValue(1);
  const orbOneY = useSharedValue(0);
  const orbTwoY = useSharedValue(0);
  const submitScale = useSharedValue(1);

  useEffect(() => {
    floatY.value = withRepeat(
      withSequence(
        withTiming(-8, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 2200, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      true
    );

    pulseScale.value = withRepeat(
      withSequence(
        withTiming(1.09, { duration: 1800, easing: Easing.inOut(Easing.ease) }),
        withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      true
    );

    orbOneY.value = withRepeat(
      withSequence(
        withTiming(18, { duration: 4200, easing: Easing.inOut(Easing.sin) }),
        withTiming(-12, { duration: 4200, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      true
    );

    orbTwoY.value = withRepeat(
      withSequence(
        withTiming(-16, { duration: 3600, easing: Easing.inOut(Easing.sin) }),
        withTiming(14, { duration: 3600, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      true
    );
  }, [floatY, pulseScale, orbOneY, orbTwoY]);

  const heroFloatStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: floatY.value }],
  }));

  const pulseRingStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
  }));

  const orbOneStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: orbOneY.value }],
  }));

  const orbTwoStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: orbTwoY.value }],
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

      if (res.valid && res.promoType === 'days' && res.extendDays > 0) {
        const ext = await subscriptionService.applyDaysPromoCode(res.code, res.extendDays);
        if (await isHapticsSupported()) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }
        showToast(ext.message);
      }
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

    const activeUsername = (subState.username || 'User').trim();
    const activeEmail = (subState.email || '').trim();

    setIsSubmitting(true);
    try {
      await subscriptionService.createSubscriptionAttempt({
        username: activeUsername,
        email: activeEmail,
        promoCode: promoFeedback?.ok ? promoCode.trim().toUpperCase() : undefined,
        discountAmountInr: discountAmount,
        finalAmountInr: finalAmount,
      });

      if (finalAmount <= 0) {
        showToast('Subscription activated!');
        return;
      }

      const amountStr = finalAmount.toFixed(2);
      const note = `Vplex Monthly Subscription (${activeUsername})`;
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
    const activeUsername = (subState.username || 'User').trim();
    const activeEmail = (subState.email || '').trim();
    setIsActivating(true);
    try {
      await subscriptionService.activateSubscription({
        username: activeUsername,
        email: activeEmail,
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
    const activeEmail = (subState.email || '').trim();
    if (!activeEmail) {
      setFormError('No registered Email ID found on this device.');
      return;
    }
    setIsActivating(true);
    try {
      const res = await subscriptionService.restoreByEmail(activeEmail);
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
  const statusLabel = subscriptionService.getSubscriptionRemainingLabel();
  const canGoBack = subscriptionService.hasAccess();
  const accentColor = theme.primary || '#FFB800';

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar />

      {/* Wizard-style obsidian gradient & floating ambient glow orbs */}
      <LinearGradient
        colors={['#07070B', '#0D0E18', '#09090E']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Animated.View
        pointerEvents="none"
        style={[styles.glowOrbOne, { backgroundColor: `${accentColor}22` }, orbOneStyle]}
      />
      <Animated.View
        pointerEvents="none"
        style={[styles.glowOrbTwo, { backgroundColor: `${accentColor}16` }, orbTwoStyle]}
      />

      {/* Top Bar */}
      <Animated.View entering={FadeInDown.duration(320)} style={styles.topBar}>
        {canGoBack ? (
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => router.back()}
            activeOpacity={0.75}
            hitSlop={8}
          >
            <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
          </TouchableOpacity>
        ) : (
          <View style={styles.topBarSpacer} />
        )}
        <Text style={styles.headerTitle}>Vplex Pass</Text>
        <View
          style={[
            styles.statusPill,
            {
              backgroundColor: isSubscribed
                ? 'rgba(52, 211, 153, 0.14)'
                : isTrial
                ? 'rgba(255, 184, 0, 0.14)'
                : 'rgba(255, 69, 58, 0.16)',
              borderColor: isSubscribed
                ? 'rgba(52, 211, 153, 0.35)'
                : isTrial
                ? 'rgba(255, 184, 0, 0.35)'
                : 'rgba(255, 69, 58, 0.35)',
            },
          ]}
        >
          <Text
            style={[
              styles.statusPillText,
              { color: isSubscribed ? '#34D399' : isTrial ? '#FFB800' : '#FF453A' },
            ]}
          >
            {statusLabel}
          </Text>
        </View>
      </Animated.View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          bounces={false}
          alwaysBounceVertical={false}
        >
          {/* Compact Hero Header */}
          <Animated.View entering={FadeInDown.delay(40).duration(340)} style={styles.heroWrap}>
            <View style={styles.heroRow}>
              <View style={styles.heroStage}>
                <Animated.View
                  style={[
                    styles.pulseOuterRing,
                    { borderColor: `${accentColor}26` },
                    pulseRingStyle,
                  ]}
                />
                <View
                  style={[
                    styles.pulseInnerRing,
                    {
                      borderColor: `${accentColor}50`,
                      backgroundColor: `${accentColor}12`,
                    },
                  ]}
                />
                <Animated.View style={heroFloatStyle}>
                  <LinearGradient
                    colors={[`${accentColor}38`, `${accentColor}14`]}
                    style={[styles.heroIconGradient, { borderColor: `${accentColor}75` }]}
                  >
                    <Ionicons
                      name={isSubscribed ? 'checkmark-done' : 'diamond'}
                      size={26}
                      color={isSubscribed ? '#34D399' : accentColor}
                    />
                  </LinearGradient>
                </Animated.View>
              </View>

              <View style={styles.heroInfoCol}>
                <View
                  style={[
                    styles.pillBadge,
                    {
                      backgroundColor: `${accentColor}18`,
                      borderColor: `${accentColor}44`,
                    },
                  ]}
                >
                  <Ionicons name="diamond" size={11} color={accentColor} />
                  <Text style={[styles.pillBadgeText, { color: accentColor }]}>MONTHLY PASS</Text>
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

                <Text style={styles.heroSubtitle} numberOfLines={2}>
                  4K streaming, Stremio addons & unlimited offline downloads.
                </Text>
              </View>
            </View>
          </Animated.View>

          {/* Compact 3-Column Perks Strip */}
          <View style={styles.featureList}>
            {PASS_PERKS.map((perk, idx) => (
              <Animated.View
                key={perk.title}
                entering={FadeInUp.delay(80 + idx * 60).duration(300)}
                style={styles.featureCard}
              >
                <View
                  style={[
                    styles.featureIconWrap,
                    {
                      backgroundColor: `${perk.color}1C`,
                      borderColor: `${perk.color}40`,
                    },
                  ]}
                >
                  <Ionicons name={perk.icon} size={16} color={perk.color} />
                </View>
                <Text style={styles.featureTitle} numberOfLines={2}>
                  {perk.title}
                </Text>
              </Animated.View>
            ))}
          </View>

          {isSubscribed ? (
            <Animated.View entering={ZoomIn.duration(360)} style={styles.activeBox}>
              <View style={styles.activeIconCircle}>
                <Ionicons name="checkmark-circle" size={44} color="#34D399" />
              </View>
              <Text style={styles.activeTitle}>Subscription Active</Text>
              {(subState.username || subState.email) && (
                <Text style={styles.activeSub}>
                  {[subState.username, subState.email].filter(Boolean).join(' • ')}
                </Text>
              )}
              {subState.expiresAt && (
                <View style={styles.expiryPill}>
                  <Ionicons name="calendar-outline" size={13} color="#34D399" />
                  <Text style={styles.activeExpiry}>
                    Valid until {new Date(subState.expiresAt).toLocaleDateString()}
                  </Text>
                </View>
              )}
            </Animated.View>
          ) : (
            <Animated.View
              entering={FadeInDown.delay(220).duration(340)}
              style={styles.formCard}
            >
              <Text style={styles.sectionLabel}>SUBSCRIPTION PAYMENT</Text>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>PROMO CODE (SINGLE-USE)</Text>
                <View style={styles.promoRow}>
                  <View
                    style={[
                      styles.inputWrap,
                      { flex: 1 },
                      focusedField === 'promo' && {
                        borderColor: accentColor,
                        backgroundColor: 'rgba(255,255,255,0.08)',
                      },
                    ]}
                  >
                    <Ionicons
                      name="pricetag-outline"
                      size={18}
                      color={focusedField === 'promo' ? accentColor : '#9CA3AF'}
                      style={styles.inputIcon}
                    />
                    <TextInput
                      style={styles.input}
                      placeholder="Enter promo code"
                      placeholderTextColor="#6B7280"
                      value={promoCode}
                      onChangeText={setPromoCode}
                      onFocus={() => setFocusedField('promo')}
                      onBlur={() => setFocusedField(null)}
                      autoCapitalize="characters"
                      autoCorrect={false}
                    />
                  </View>
                  <TouchableOpacity
                    style={[
                      styles.applyPromoBtn,
                      { backgroundColor: `${accentColor}1E`, borderColor: `${accentColor}75` },
                    ]}
                    onPress={handleApplyPromo}
                    disabled={isApplyingPromo}
                    activeOpacity={0.75}
                  >
                    {isApplyingPromo ? (
                      <ActivityIndicator size="small" color={accentColor} />
                    ) : (
                      <Text style={[styles.applyPromoText, { color: accentColor }]}>Apply</Text>
                    )}
                  </TouchableOpacity>
                </View>
                {promoFeedback && (
                  <Animated.Text
                    entering={FadeIn.duration(200)}
                    style={[
                      styles.promoFeedback,
                      { color: promoFeedback.ok ? '#34D399' : '#FF453A' },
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
                    <Text style={[styles.summaryLabel, { color: '#34D399' }]}>Promo Discount</Text>
                    <Text style={[styles.summaryValue, { color: '#34D399' }]}>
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
                  <Ionicons name="copy-outline" size={14} color="#FFFFFF" />
                  <Text style={styles.copyUpiText}>Copy</Text>
                </TouchableOpacity>
              </View>

              {formError && (
                <Animated.View entering={FadeIn.duration(180)} style={styles.errorBanner}>
                  <Ionicons name="alert-circle" size={16} color="#FF453A" />
                  <Text style={styles.errorText}>{formError}</Text>
                </Animated.View>
              )}

              <Animated.View style={submitAnimStyle}>
                <Pressable
                  onPressIn={() => {
                    submitScale.value = withSpring(0.96, { damping: 15, stiffness: 300 });
                  }}
                  onPressOut={() => {
                    submitScale.value = withSpring(1, { damping: 15, stiffness: 300 });
                  }}
                  onPress={handleSubmit}
                  disabled={isSubmitting}
                >
                  <LinearGradient
                    colors={[accentColor, '#FF8A00']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.submitBtn}
                  >
                    {isSubmitting ? (
                      <ActivityIndicator size="small" color="#09090B" />
                    ) : (
                      <>
                        <Ionicons name="logo-google" size={18} color="#09090B" />
                        <Text style={styles.submitBtnText}>
                          {finalAmount <= 0
                            ? 'Activate Free Subscription'
                            : `Pay ₹${finalAmount} via Google Pay`}
                        </Text>
                      </>
                    )}
                  </LinearGradient>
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
                      focusedField === 'utr' && { borderColor: '#34D399' },
                    ]}
                  >
                    <Ionicons name="receipt-outline" size={18} color="#9CA3AF" style={styles.inputIcon} />
                    <TextInput
                      style={styles.input}
                      placeholder="UPI Transaction Ref / UTR"
                      placeholderTextColor="#6B7280"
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
                      <ActivityIndicator size="small" color="#09090B" />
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
                <Ionicons name="refresh-outline" size={15} color="#9CA3AF" />
                <Text style={styles.restoreBtnText}>Already subscribed? Restore using Email ID</Text>
              </TouchableOpacity>
            </Animated.View>
          )}

          {toastMsg && (
            <Animated.View entering={FadeInUp.duration(220)} style={styles.toastBanner}>
              <Ionicons name="checkmark-circle" size={18} color="#34D399" />
              <Text style={styles.toastText}>{toastMsg}</Text>
            </Animated.View>
          )}

        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#07070B',
  },
  glowOrbOne: {
    position: 'absolute',
    top: -60,
    right: -70,
    width: 260,
    height: 260,
    borderRadius: 130,
  },
  glowOrbTwo: {
    position: 'absolute',
    bottom: 60,
    left: -90,
    width: 240,
    height: 240,
    borderRadius: 120,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarSpacer: { width: 36, height: 36 },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 16,
  },
  heroWrap: {
    marginBottom: 10,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.035)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 18,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  heroInfoCol: {
    flex: 1,
    alignItems: 'flex-start',
  },
  heroStage: {
    width: 68,
    height: 68,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseOuterRing: {
    position: 'absolute',
    width: 66,
    height: 66,
    borderRadius: 33,
    borderWidth: 1.5,
  },
  pulseInnerRing: {
    position: 'absolute',
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 1,
  },
  heroIconGradient: {
    width: 46,
    height: 46,
    borderRadius: 15,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 4,
  },
  pillBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 2,
  },
  priceCurrency: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    marginRight: 2,
  },
  priceAmount: {
    fontSize: 28,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: -0.8,
  },
  pricePeriod: {
    fontSize: 12.5,
    color: '#9CA3AF',
    marginLeft: 5,
    fontWeight: '600',
  },
  discountChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginLeft: 8,
    backgroundColor: 'rgba(52, 211, 153, 0.14)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  strikePrice: {
    fontSize: 11,
    color: '#9CA3AF',
    textDecorationLine: 'line-through',
  },
  saveTag: {
    fontSize: 10,
    fontWeight: '800',
    color: '#34D399',
  },
  heroSubtitle: {
    fontSize: 12,
    color: '#9CA3AF',
    lineHeight: 16,
  },
  featureList: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  featureCard: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.045)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 14,
    paddingVertical: 9,
    paddingHorizontal: 6,
  },
  featureIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#E5E7EB',
    textAlign: 'center',
    lineHeight: 14,
  },
  formCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.045)',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    padding: 14,
  },
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.9,
    marginBottom: 10,
  },
  inputGroup: {
    marginBottom: 10,
  },
  inputLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#9CA3AF',
    letterSpacing: 0.8,
    marginBottom: 5,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(10, 10, 16, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 42,
  },
  inputIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
    paddingVertical: 0,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  promoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  applyPromoBtn: {
    height: 42,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyPromoText: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  promoFeedback: {
    marginTop: 5,
    fontSize: 12,
    fontWeight: '600',
  },
  summaryBox: {
    backgroundColor: 'rgba(10, 10, 16, 0.72)',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    padding: 11,
    marginBottom: 10,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  summaryLabel: {
    fontSize: 12.5,
    color: '#9CA3AF',
  },
  summaryValue: {
    fontSize: 12.5,
    color: '#FFFFFF',
    fontWeight: '600',
  },
  summaryDivider: {
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    marginVertical: 6,
  },
  summaryTotalLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  summaryTotalValue: {
    fontSize: 15,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  upiBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
    padding: 10,
    marginBottom: 12,
  },
  gpayBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#1A73E8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  upiBoxLabel: {
    fontSize: 11,
    color: '#9CA3AF',
    fontWeight: '600',
  },
  upiBoxValue: {
    fontSize: 13,
    color: '#FFFFFF',
    fontWeight: '700',
    marginTop: 1,
  },
  copyUpiBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  copyUpiText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
    backgroundColor: 'rgba(255, 69, 58, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 69, 58, 0.35)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  errorText: {
    flex: 1,
    color: '#FCA5A5',
    fontSize: 12.5,
    fontWeight: '600',
  },
  submitBtn: {
    height: 46,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  submitBtnText: {
    color: '#09090B',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  confirmBox: {
    marginTop: 12,
    backgroundColor: 'rgba(52, 211, 153, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.28)',
    borderRadius: 16,
    padding: 12,
  },
  confirmTitle: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  confirmSub: {
    color: '#9CA3AF',
    fontSize: 11.5,
    marginTop: 3,
    lineHeight: 16,
  },
  confirmBtn: {
    marginTop: 10,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#34D399',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnText: {
    color: '#09090B',
    fontSize: 14,
    fontWeight: '800',
  },
  restoreBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  restoreBtnText: {
    color: '#9CA3AF',
    fontSize: 12.5,
    fontWeight: '600',
  },
  activeBox: {
    backgroundColor: 'rgba(52, 211, 153, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.3)',
    borderRadius: 22,
    padding: 24,
    alignItems: 'center',
  },
  activeIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(52, 211, 153, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  activeTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  activeSub: {
    fontSize: 13,
    color: '#9CA3AF',
    marginTop: 4,
    textAlign: 'center',
  },
  expiryPill: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(52, 211, 153, 0.16)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
  },
  activeExpiry: {
    fontSize: 13,
    fontWeight: '700',
    color: '#34D399',
  },
  toastBanner: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(52, 211, 153, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.35)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  toastText: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
});
