import React, { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  FadeInRight,
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Text, View } from '@/components/Themed';
import { PromoCodeRow, formatPromoBenefit } from '@/components/settings/PromoCodeManager';

export interface DeviceRow {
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
  created_at?: string | null;
}

export interface SubscriberRow {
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

export function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso?: string | null): string {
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

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '—';
  const ms = new Date(iso).getTime();
  if (isNaN(ms)) return '—';
  const diffSec = Math.max(1, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function calculateRemainingDays(expiresAt?: string | null): {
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

export function findDeviceSubscription(
  dev: DeviceRow,
  subscribers: SubscriberRow[]
): SubscriberRow | undefined {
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

export function getDeviceModeInfo(
  dev: DeviceRow,
  subscription?: SubscriberRow
): {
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
      const rem =
        days > 0 ? `${days}d ${hrs}h left` : hrs > 0 ? `${hrs}h ${mins}m left` : `${mins}m left`;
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

const PulsingTimelineNode: React.FC<{
  color: string;
  isActive?: boolean;
  icon: keyof typeof Ionicons.glyphMap;
}> = ({ color, isActive, icon }) => {
  const pulse = useSharedValue(1);
  const pulseOpacity = useSharedValue(0.55);

  useEffect(() => {
    if (!isActive) return;
    pulse.value = withRepeat(
      withSequence(withTiming(1.55, { duration: 1100 }), withTiming(1, { duration: 1100 })),
      -1,
      false
    );
    pulseOpacity.value = withRepeat(
      withSequence(withTiming(0, { duration: 1100 }), withTiming(0.55, { duration: 1100 })),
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
        <Animated.View style={[styles.timelineNodeHalo, { backgroundColor: color }, haloStyle]} />
      )}
      <View
        style={[
          styles.timelineNodeCore,
          { backgroundColor: `${color}22`, borderColor: color },
        ]}
      >
        <Ionicons name={icon} size={13} color={color} />
      </View>
    </View>
  );
};

export const DeviceJourneyTimeline: React.FC<{
  dev: DeviceRow;
  subscription?: SubscriberRow;
  redeemedPromo?: PromoCodeRow;
}> = ({ dev, subscription, redeemedPromo }) => {
  const trialEnded = Boolean(
    dev.trial_ends_at &&
      !isNaN(new Date(dev.trial_ends_at).getTime()) &&
      new Date(dev.trial_ends_at).getTime() <= Date.now()
  );
  const trialRem = calculateRemainingDays(dev.trial_ends_at);
  const promoCode = redeemedPromo?.code || subscription?.promo_code || null;
  const promoAppliedAt =
    redeemedPromo?.redeemed_at ||
    (subscription?.promo_code ? subscription.subscribed_at || subscription.created_at : null);
  const promoValidity = redeemedPromo
    ? formatPromoBenefit(redeemedPromo).detail
    : subscription?.plan_name
    ? subscription.plan_name
    : null;
  const couponExpiryIso = promoCode
    ? subscription?.expires_at || redeemedPromo?.expires_at || null
    : null;
  const couponRem = calculateRemainingDays(couponExpiryIso);
  const isCouponExpired = Boolean(couponExpiryIso && couponRem.days === 0);
  const mode = getDeviceModeInfo(dev, subscription);

  const steps: TimelineStep[] = [
    {
      key: 'registered',
      title: 'Device Registered',
      timestamp: formatDateTime(dev.first_opened_at || dev.created_at || dev.trial_started_at),
      subtitle: `${dev.device_model || 'Device'} • ${(dev.platform || 'android').toUpperCase()} • Initial registration`,
      badge: 'Registered',
      color: '#30D158',
      icon: 'phone-portrait-outline',
    },
    {
      key: 'trial_start',
      title: 'Free Trial Started',
      timestamp: formatDateTime(dev.trial_started_at || dev.first_opened_at),
      subtitle: 'Free trial period activated',
      badge: 'Started',
      color: '#64D2FF',
      icon: 'rocket-outline',
    },
    {
      key: 'trial_end',
      title: trialEnded ? 'Free Trial Ended' : 'Free Trial Ends',
      timestamp: dev.trial_ends_at ? formatDateTime(dev.trial_ends_at) : 'No trial end set',
      subtitle: trialEnded
        ? 'Free trial window completed'
        : dev.trial_ends_at
        ? `Free trial active • ${trialRem.label}`
        : 'Free trial currently active',
      badge: trialEnded ? 'Ended' : 'Active',
      color: trialEnded ? '#FF453A' : '#FF9F0A',
      icon: 'hourglass-outline',
      isActive: !trialEnded && !dev.is_subscribed && !dev.is_blocked,
    },
  ];

  if (promoCode) {
    steps.push(
      {
        key: 'coupon_applied',
        title: 'Coupon Code Applied',
        timestamp: promoAppliedAt ? formatDateTime(promoAppliedAt) : 'Applied',
        subtitle: `Code ${promoCode}${promoValidity ? ` • Validity: ${promoValidity}` : ''}`,
        badge: promoCode,
        color: '#BF5AF2',
        icon: 'pricetag-outline',
      },
      {
        key: 'coupon_expiry',
        title: couponExpiryIso && isCouponExpired ? 'Coupon Code Expired' : 'Coupon Code Expiry',
        timestamp: couponExpiryIso ? formatDateTime(couponExpiryIso) : 'No expiry (Unlimited)',
        subtitle: couponExpiryIso
          ? `${couponRem.label}${subscription?.plan_name ? ` • ${subscription.plan_name}` : ''}`
          : 'Unlimited validity',
        badge: couponExpiryIso ? (isCouponExpired ? 'Expired' : 'Active') : 'Unlimited',
        color: isCouponExpired ? '#FF453A' : '#0A84FF',
        icon: 'calendar-outline',
        isActive: !isCouponExpired && !dev.is_blocked,
      }
    );
  }

  steps.push({
    key: 'device_status',
    title: 'Current Device Status',
    timestamp: mode.label,
    subtitle: `${mode.subLabel} • Last active ${formatRelativeTime(dev.last_opened_at)} (${dev.open_count ?? 1} opens)`,
    badge: mode.label,
    color: mode.color,
    icon: mode.icon,
    isActive: true,
  });

  return (
    <View style={styles.sectionCard}>
      <View style={styles.sectionHeader}>
        <Ionicons name="git-commit-outline" size={14} color="#A855F7" />
        <Text style={styles.sectionTitle}>DEVICE JOURNEY TIMELINE</Text>
      </View>

      <View style={styles.timelineList}>
        {steps.map((step, idx) => {
          const isLast = idx === steps.length - 1;
          const nextColor = !isLast ? steps[idx + 1].color : step.color;
          return (
            <Animated.View
              key={step.key}
              entering={FadeInRight.delay(idx * 65).springify().damping(15)}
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
                {step.subtitle ? <Text style={styles.timelineSubtitle}>{step.subtitle}</Text> : null}
              </View>
            </Animated.View>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  sectionCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    padding: 14,
    marginBottom: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#A1A1AA',
    letterSpacing: 0.9,
  },
  timelineList: {
    paddingTop: 2,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  timelineRailCol: {
    width: 34,
    alignItems: 'center',
  },
  timelineNodeWrap: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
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
    marginVertical: 3,
    borderRadius: 1,
  },
  timelineCard: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.045)',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.075)',
    padding: 11,
    marginLeft: 10,
    marginBottom: 10,
  },
  timelineCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 3,
  },
  timelineTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#E5E7EB',
  },
  timelineBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  timelineBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  timelineTimestamp: {
    fontSize: 13,
    fontWeight: '700',
  },
  timelineSubtitle: {
    fontSize: 11.5,
    color: '#9CA3AF',
    marginTop: 2,
  },
});
