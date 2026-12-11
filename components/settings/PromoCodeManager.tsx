import React, { useState, useMemo } from 'react';
import {
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  Pressable,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { FadeInDown, FadeIn } from 'react-native-reanimated';
import { Text, View } from '@/components/Themed';
import { useTheme } from '@/contexts/ThemeContext';
import { isHapticsSupported } from '@/utils/platform';

export interface PromoCodeRow {
  id: string;
  code: string;
  promo_type?: 'amount' | 'days' | string | null;
  promo_value?: number | null;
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

export function getSupabaseConfig(): { url: string; anonKey: string } | null {
  const url = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').trim().replace(/\/$/, '');
  const anonKey = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

function formatSupabasePromoError(rawText: string, fallback: string): string {
  try {
    const parsed = JSON.parse(rawText);
    const code = String(parsed?.code || '');
    const msg = String(parsed?.message || '');
    if (code === '42501' || /row-level security/i.test(msg)) {
      return 'Supabase RLS blocked this action. Run supabase/subscriptions.sql in your Supabase SQL Editor to enable promoCodeDetails insert/update/delete policies.';
    }
    if (code === '23505' || /duplicate key/i.test(msg)) {
      return 'That promo code already exists.';
    }
    if (msg) return `${fallback}: ${msg}`;
  } catch {
    // non-JSON response
  }
  return rawText ? `${fallback}: ${rawText}` : fallback;
}

export function formatPromoBenefit(promo: PromoCodeRow): {
  badge: string;
  detail: string;
  isDays: boolean;
} {
  if (promo.promo_type === 'days' && Number(promo.promo_value || 0) > 0) {
    const days = Math.max(1, Math.round(Number(promo.promo_value)));
    return {
      badge: `${days}D PASS`,
      detail: `${days} Day${days === 1 ? '' : 's'} Free Access`,
      isDays: true,
    };
  }
  if (Number(promo.discount_percent || 0) >= 100) {
    return { badge: '100% FREE', detail: '100% Off (Free Pass)', isDays: false };
  }
  if (Number(promo.discount_percent || 0) > 0) {
    return {
      badge: `${promo.discount_percent}% OFF`,
      detail: `${promo.discount_percent}% Discount`,
      isDays: false,
    };
  }
  const flatAmt =
    Number(promo.discount_amount_inr || 0) > 0
      ? Number(promo.discount_amount_inr)
      : Number(promo.promo_value || 0);
  return {
    badge: `₹${flatAmt.toFixed(0)} OFF`,
    detail: `₹${flatAmt.toFixed(0)} Flat Discount`,
    isDays: false,
  };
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

function formatExpiryLabel(expiresAt?: string | null): string {
  if (!expiresAt) return 'No Expiry';
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (isNaN(diffMs)) return 'Invalid';
  if (diffMs <= 0) return 'Expired';
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  return `Expires in ${days}d`;
}

interface PromoCodeManagerProps {
  promoCodes: PromoCodeRow[];
  searchQuery?: string;
  onRefresh: () => void;
  onPromoCodesChange?: React.Dispatch<React.SetStateAction<PromoCodeRow[]>>;
}

export const PromoCodeManager: React.FC<PromoCodeManagerProps> = ({
  promoCodes,
  searchQuery = '',
  onRefresh,
  onPromoCodesChange,
}) => {
  const { theme } = useTheme();

  // Create modal & form state
  const [createModalVisible, setCreateModalVisible] = useState(false);
  const [newPromoCode, setNewPromoCode] = useState('');
  const [newPromoType, setNewPromoType] = useState<'days' | 'amount'>('days');
  const [newPromoDays, setNewPromoDays] = useState('5');
  const [newAmountMode, setNewAmountMode] = useState<'flat' | 'percent'>('flat');
  const [newAmountValue, setNewAmountValue] = useState('10');
  const [newMaxUses, setNewMaxUses] = useState('1');
  const [isCreatingPromo, setIsCreatingPromo] = useState(false);
  const [promoActionMsg, setPromoActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [promoFilter, setPromoFilter] = useState<'available' | 'redeemed'>('available');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Edit modal state
  const [editingPromo, setEditingPromo] = useState<PromoCodeRow | null>(null);
  const [editPromoCode, setEditPromoCode] = useState('');
  const [editPromoType, setEditPromoType] = useState<'days' | 'amount'>('days');
  const [editPromoDays, setEditPromoDays] = useState('5');
  const [editAmountMode, setEditAmountMode] = useState<'flat' | 'percent'>('flat');
  const [editAmountValue, setEditAmountValue] = useState('10');
  const [editPromoActive, setEditPromoActive] = useState(true);
  const [isSavingPromoEdit, setIsSavingPromoEdit] = useState(false);

  const triggerHaptic = async (style = Haptics.ImpactFeedbackStyle.Light) => {
    if (await isHapticsSupported()) {
      Haptics.impactAsync(style);
    }
  };

  const handleCopyCode = async (promo: PromoCodeRow) => {
    await triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    await Clipboard.setStringAsync(promo.code);
    setCopiedId(promo.id);
    setTimeout(() => {
      setCopiedId((prev) => (prev === promo.id ? null : prev));
    }, 1800);
  };

  const handleGenerateRandomCode = () => {
    triggerHaptic();
    const suffix = Math.random().toString(36).substring(2, 7).toUpperCase();
    setNewPromoCode(
      newPromoType === 'days'
        ? `DAYS${newPromoDays || '5'}${suffix.slice(0, 3)}`
        : `PASS${suffix}`
    );
  };

  const handleCreatePromo = async () => {
    await triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    const code = newPromoCode.trim().toUpperCase();
    if (!code) {
      setPromoActionMsg({ ok: false, text: 'Enter or generate a promo code.' });
      return;
    }
    const cfg = getSupabaseConfig();
    if (!cfg) {
      setPromoActionMsg({ ok: false, text: 'Supabase is not configured.' });
      return;
    }

    const maxUses = Math.max(1, parseInt(newMaxUses, 10) || 1);
    let payload: Record<string, any>;

    if (newPromoType === 'days') {
      const days = Math.max(1, parseInt(newPromoDays, 10) || 5);
      payload = {
        code,
        promo_type: 'days',
        promo_value: days,
        discount_percent: 0,
        discount_amount_inr: 0,
        max_uses: maxUses,
        used_count: 0,
        active: true,
        expires_at: null,
      };
    } else {
      const val = Math.max(0, parseFloat(newAmountValue) || 0);
      if (val <= 0) {
        setPromoActionMsg({ ok: false, text: 'Enter a valid discount value.' });
        return;
      }
      const isPct = newAmountMode === 'percent';
      payload = {
        code,
        promo_type: 'amount',
        promo_value: isPct ? 0 : val,
        discount_percent: isPct ? Math.min(100, Math.round(val)) : 0,
        discount_amount_inr: isPct ? 0 : val,
        max_uses: maxUses,
        used_count: 0,
        active: true,
        expires_at: null,
      };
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
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const createdRows = await res.json().catch(() => []);
        if (Array.isArray(createdRows) && createdRows.length > 0 && onPromoCodesChange) {
          onPromoCodesChange((prev) => [createdRows[0], ...prev.filter((p) => p.id !== createdRows[0].id)]);
        }
        setNewPromoCode('');
        const label =
          newPromoType === 'days'
            ? `${payload.promo_value} Days`
            : newAmountMode === 'percent'
            ? `${payload.discount_percent}% Off`
            : `₹${payload.discount_amount_inr} Off`;
        setPromoActionMsg({ ok: true, text: `Created ${code} (${label})!` });
        setCreateModalVisible(false);
        onRefresh();
      } else {
        const text = await res.text();
        setPromoActionMsg({ ok: false, text: formatSupabasePromoError(text, 'Could not create code') });
      }
    } catch {
      setPromoActionMsg({ ok: false, text: 'Network error creating promo code.' });
    } finally {
      setIsCreatingPromo(false);
    }
  };

  const handleOpenEditPromo = (promo: PromoCodeRow) => {
    triggerHaptic();
    setEditingPromo(promo);
    setEditPromoCode(promo.code || '');
    setEditPromoActive(Boolean(promo.active));
    if (promo.promo_type === 'days') {
      setEditPromoType('days');
      setEditPromoDays(String(Math.max(1, Math.round(Number(promo.promo_value || 5)))));
    } else {
      setEditPromoType('amount');
      if (Number(promo.discount_percent || 0) > 0) {
        setEditAmountMode('percent');
        setEditAmountValue(String(promo.discount_percent));
      } else {
        setEditAmountMode('flat');
        const flat = Number(promo.discount_amount_inr || 0) || Number(promo.promo_value || 0);
        setEditAmountValue(String(flat));
      }
    }
  };

  const handleSaveEditPromo = async () => {
    if (!editingPromo) return;
    await triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    const code = editPromoCode.trim().toUpperCase();
    if (!code) {
      setPromoActionMsg({ ok: false, text: 'Promo code cannot be empty.' });
      return;
    }
    const cfg = getSupabaseConfig();
    if (!cfg) return;

    let body: Record<string, any>;
    if (editPromoType === 'days') {
      const days = Math.max(1, parseInt(editPromoDays, 10) || 5);
      body = {
        code,
        promo_type: 'days',
        promo_value: days,
        discount_percent: 0,
        discount_amount_inr: 0,
        active: editPromoActive,
      };
    } else {
      const val = Math.max(0, parseFloat(editAmountValue) || 0);
      const isPct = editAmountMode === 'percent';
      body = {
        code,
        promo_type: 'amount',
        promo_value: isPct ? 0 : val,
        discount_percent: isPct ? Math.min(100, Math.round(val)) : 0,
        discount_amount_inr: isPct ? 0 : val,
        active: editPromoActive,
      };
    }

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
        body: JSON.stringify(body),
      });
      if (res.ok) {
        setPromoActionMsg({ ok: true, text: `Updated ${code}!` });
        setEditingPromo(null);
        onRefresh();
      } else {
        const txt = await res.text();
        setPromoActionMsg({ ok: false, text: formatSupabasePromoError(txt, 'Failed to update promo') });
      }
    } catch {
      setPromoActionMsg({ ok: false, text: 'Network error updating promo code.' });
    } finally {
      setIsSavingPromoEdit(false);
    }
  };

  const handleDeletePromo = (promo: PromoCodeRow) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert('Delete Promo Code', `Are you sure you want to delete "${promo.code}"?`, [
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
              onPromoCodesChange?.((prev) => prev.filter((item) => item.id !== promo.id));
              setPromoActionMsg({ ok: true, text: `Deleted promo code ${promo.code}.` });
              onRefresh();
            } else {
              const txt = await res.text();
              setPromoActionMsg({ ok: false, text: formatSupabasePromoError(txt, 'Failed to delete promo code') });
            }
          } catch {
            setPromoActionMsg({ ok: false, text: 'Network error deleting promo code.' });
          }
        },
      },
    ]);
  };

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
        (p.promo_type || '').toLowerCase().includes(q) ||
        (p.redeemed_by_email || '').toLowerCase().includes(q) ||
        (p.redeemed_by_device_id || '').toLowerCase().includes(q)
      );
    });
  }, [promoCodes, searchQuery, promoFilter]);

  return (
    <View>
      {/* Summary Stats Strip */}
      <Animated.View entering={FadeInDown.duration(240)}>
        <LinearGradient
          colors={[theme.iconBg, 'rgba(255, 255, 255, 0.03)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.statsStrip, { borderColor: theme.cardBorder }]}
        >
          <View style={styles.statCol}>
            <View style={[styles.statIcon, { backgroundColor: theme.iconBg }]}>
              <Ionicons name="ticket-outline" size={15} color={theme.primary} />
            </View>
            <Text style={styles.statValue}>{promoCounts.all}</Text>
            <Text style={styles.statLabel}>Total</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statCol}>
            <View style={[styles.statIcon, { backgroundColor: 'rgba(52, 211, 153, 0.15)' }]}>
              <Ionicons name="sparkles-outline" size={15} color="#34D399" />
            </View>
            <Text style={[styles.statValue, { color: '#34D399' }]}>{promoCounts.available}</Text>
            <Text style={styles.statLabel}>Available</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statCol}>
            <View style={[styles.statIcon, { backgroundColor: 'rgba(255, 69, 58, 0.15)' }]}>
              <Ionicons name="checkmark-done-outline" size={15} color="#FF453A" />
            </View>
            <Text style={[styles.statValue, { color: '#FF453A' }]}>{promoCounts.redeemed}</Text>
            <Text style={styles.statLabel}>Redeemed</Text>
          </View>
        </LinearGradient>
      </Animated.View>

      {/* Primary Create Promo Trigger */}
      <Animated.View entering={FadeInDown.delay(40).duration(240)} style={{ marginBottom: 16 }}>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => {
            triggerHaptic();
            setCreateModalVisible(true);
          }}
        >
          <LinearGradient
            colors={[theme.primary, '#7C3AED']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.createTriggerBtn}
          >
            <Ionicons name="add-circle-outline" size={20} color="#FFFFFF" />
            <Text style={styles.createTriggerBtnText}>Create New Promo Code</Text>
          </LinearGradient>
        </TouchableOpacity>

        {promoActionMsg && (
          <Animated.View
            entering={FadeIn.duration(200)}
            style={[
              styles.feedbackBanner,
              {
                backgroundColor: promoActionMsg.ok
                  ? 'rgba(52, 211, 153, 0.12)'
                  : 'rgba(255, 69, 58, 0.12)',
                borderColor: promoActionMsg.ok
                  ? 'rgba(52, 211, 153, 0.35)'
                  : 'rgba(255, 69, 58, 0.35)',
              },
            ]}
          >
            <Ionicons
              name={promoActionMsg.ok ? 'checkmark-circle' : 'alert-circle'}
              size={16}
              color={promoActionMsg.ok ? '#34D399' : '#FF453A'}
            />
            <Text
              style={[
                styles.feedbackText,
                { color: promoActionMsg.ok ? '#34D399' : '#FF453A' },
              ]}
            >
              {promoActionMsg.text}
            </Text>
            <TouchableOpacity onPress={() => setPromoActionMsg(null)} hitSlop={8}>
              <Ionicons name="close" size={16} color="#9CA3AF" />
            </TouchableOpacity>
          </Animated.View>
        )}
      </Animated.View>

      {/* Filter Pills */}
      <View style={styles.filterRow}>
        {([
          { key: 'available', label: `Available (${promoCounts.available})` },
          { key: 'redeemed', label: `Redeemed (${promoCounts.redeemed})` },
        ] as const).map((f) => {
          const active = promoFilter === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              style={[
                styles.filterPill,
                active && { backgroundColor: theme.iconBg, borderColor: theme.primary },
              ]}
              onPress={() => {
                triggerHaptic();
                setPromoFilter(f.key);
              }}
              activeOpacity={0.75}
            >
              <Text style={[styles.filterPillText, active && { color: theme.primary }]}>
                {f.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Empty State */}
      {filteredPromos.length === 0 ? (
        <View style={styles.emptyBox}>
          <View style={[styles.emptyIconBox, { backgroundColor: theme.iconBg, borderColor: theme.cardBorder }]}>
            <Ionicons name="ticket-outline" size={28} color={theme.primary} />
          </View>
          <Text style={styles.emptyTitle}>No Promo Codes</Text>
          <Text style={styles.emptyText}>
            {promoFilter === 'redeemed'
              ? 'No redeemed promo codes yet.'
              : 'Generate a new code above to get started.'}
          </Text>
        </View>
      ) : null}

      {/* Promo Ticket Cards */}
      {filteredPromos.map((promo, idx) => {
        const isUsed =
          !promo.active ||
          promo.used_count >= promo.max_uses ||
          Boolean(promo.redeemed_by_device_id);
        const benefit = formatPromoBenefit(promo);
        const accentColor = isUsed
          ? '#FF453A'
          : benefit.isDays
          ? '#38BDF8'
          : theme.primary;
        const statusColor = isUsed ? '#FF453A' : '#34D399';
        const isCopied = copiedId === promo.id;

        return (
          <Animated.View
            key={promo.id}
            entering={FadeInDown.delay(Math.min(idx * 30, 220)).springify()}
            style={styles.ticketCard}
          >
            <View style={styles.ticketMainRow}>
              {/* Left Status Icon Tile */}
              <View
                style={[
                  styles.ticketIconWrap,
                  { backgroundColor: `${accentColor}1C`, borderColor: `${accentColor}48` },
                ]}
              >
                <Ionicons
                  name={
                    isUsed
                      ? 'checkmark-done'
                      : benefit.isDays
                      ? 'calendar'
                      : 'pricetag'
                  }
                  size={20}
                  color={accentColor}
                />
              </View>

              {/* Center Info */}
              <View style={styles.ticketCenterCol}>
                <View style={styles.ticketCodeRow}>
                  <Text style={styles.ticketCodeText} numberOfLines={1}>
                    {promo.code}
                  </Text>
                  <TouchableOpacity
                    style={[
                      styles.copyChip,
                      isCopied && {
                        backgroundColor: 'rgba(52, 211, 153, 0.16)',
                        borderColor: 'rgba(52, 211, 153, 0.4)',
                      },
                    ]}
                    onPress={() => handleCopyCode(promo)}
                    activeOpacity={0.7}
                    hitSlop={6}
                  >
                    <Ionicons
                      name={isCopied ? 'checkmark' : 'copy-outline'}
                      size={11}
                      color={isCopied ? '#34D399' : '#9CA3AF'}
                    />
                    <Text style={[styles.copyChipText, isCopied && { color: '#34D399' }]}>
                      {isCopied ? 'Copied' : 'Copy'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <Text style={styles.ticketBenefitText} numberOfLines={1}>
                  {benefit.detail}
                </Text>

                <View style={styles.ticketMetaRow}>
                  <View style={styles.ticketMetaChip}>
                    <Ionicons name="layers-outline" size={11} color="#9CA3AF" />
                    <Text style={styles.ticketMetaText}>
                      {promo.used_count}/{promo.max_uses} used
                    </Text>
                  </View>
                  {promo.expires_at ? (
                    <View style={styles.ticketMetaChip}>
                      <Ionicons name="time-outline" size={11} color="#9CA3AF" />
                      <Text style={styles.ticketMetaText}>
                        {formatExpiryLabel(promo.expires_at)}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>

              {/* Right Status Pill + Actions */}
              <View style={styles.ticketRightCol}>
                <View
                  style={[
                    styles.statusBadge,
                    { backgroundColor: `${statusColor}1A`, borderColor: `${statusColor}55` },
                  ]}
                >
                  <Text style={[styles.statusBadgeText, { color: statusColor }]}>
                    {isUsed ? 'REDEEMED' : 'ACTIVE'}
                  </Text>
                </View>

                <View style={styles.ticketActionsRow}>
                  <TouchableOpacity
                    style={styles.actionIconBtn}
                    onPress={() => handleOpenEditPromo(promo)}
                    activeOpacity={0.75}
                    hitSlop={6}
                  >
                    <Ionicons name="create-outline" size={14} color="#38BDF8" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.actionIconBtn,
                      {
                        borderColor: 'rgba(255, 69, 58, 0.35)',
                        backgroundColor: 'rgba(255, 69, 58, 0.12)',
                      },
                    ]}
                    onPress={() => handleDeletePromo(promo)}
                    activeOpacity={0.75}
                    hitSlop={6}
                  >
                    <Ionicons name="trash-outline" size={14} color="#FF453A" />
                  </TouchableOpacity>
                </View>
              </View>
            </View>

            {(promo.redeemed_by_device_id || promo.redeemed_at || isUsed) && (
              <View style={styles.redeemStrip}>
                <Ionicons name="person-circle-outline" size={14} color="#FFB800" />
                <Text style={styles.redeemText} numberOfLines={2}>
                  {promo.redeemed_by_device_id
                    ? `${promo.redeemed_by_email || 'Device'} (${promo.redeemed_by_device_id}) • ${formatDateTime(promo.redeemed_at)}`
                    : !promo.active
                    ? 'Disabled by admin'
                    : 'Fully redeemed'}
                </Text>
              </View>
            )}
          </Animated.View>
        );
      })}

      {/* Create Promo Modal */}
      <Modal
        visible={createModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setCreateModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setCreateModalVisible(false)} />
          <View style={styles.modalSheet}>
            <View style={styles.modalDragHandle} />
            <ScrollView
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.modalTopBarRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={[styles.generatorIconWrap, { backgroundColor: theme.iconBg, borderColor: theme.cardBorder }]}>
                    <Ionicons name="sparkles" size={18} color={theme.primary} />
                  </View>
                  <View>
                    <Text style={styles.modalTitle}>Create Promo Code</Text>
                    <Text style={styles.generatorSub}>Day passes or instant discounts</Text>
                  </View>
                </View>
                <TouchableOpacity style={styles.modalCloseBtn} onPress={() => setCreateModalVisible(false)}>
                  <Ionicons name="close" size={18} color="#FFFFFF" />
                </TouchableOpacity>
              </View>

              {/* Segmented Type Switcher */}
              <View style={styles.segmentedWrap}>
                {([
                  { key: 'days', label: 'Days Pass', icon: 'calendar-outline' },
                  { key: 'amount', label: 'Discount (₹ / %)', icon: 'pricetag-outline' },
                ] as const).map((t) => {
                  const active = newPromoType === t.key;
                  return (
                    <TouchableOpacity
                      key={t.key}
                      style={[
                        styles.segmentedBtn,
                        active && { backgroundColor: theme.iconBg, borderColor: theme.cardBorder },
                      ]}
                      onPress={() => {
                        triggerHaptic();
                        setNewPromoType(t.key);
                      }}
                      activeOpacity={0.8}
                    >
                      <Ionicons name={t.icon} size={15} color={active ? theme.primary : '#9CA3AF'} />
                      <Text style={[styles.segmentedText, active && { color: theme.primary }]}>
                        {t.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Code Input + Random */}
              <View style={styles.labelWithActionRow}>
                <Text style={styles.fieldLabel}>PROMO CODE</Text>
                <TouchableOpacity
                  style={[styles.randomPillBtn, { backgroundColor: theme.iconBg, borderColor: theme.cardBorder }]}
                  onPress={handleGenerateRandomCode}
                  activeOpacity={0.75}
                >
                  <Ionicons name="shuffle" size={13} color={theme.primary} />
                  <Text style={[styles.randomPillText, { color: theme.primary }]}>Random</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.darkInputWrap}>
                <Ionicons name="ticket-outline" size={17} color={theme.primary} />
                <TextInput
                  style={styles.codeInput}
                  placeholder="e.g. USE5DAYS or VIP15"
                  placeholderTextColor="#6B7280"
                  value={newPromoCode}
                  onChangeText={setNewPromoCode}
                  autoCapitalize="characters"
                  autoCorrect={false}
                />
                {newPromoCode.length > 0 && (
                  <TouchableOpacity onPress={() => setNewPromoCode('')} hitSlop={8}>
                    <Ionicons name="close-circle" size={17} color="#6B7280" />
                  </TouchableOpacity>
                )}
              </View>

              {/* Discount Mode & Presets (only for Discount type; Days Pass uses Custom Days textbox directly) */}
              {newPromoType === 'amount' && (
                <>
                  <Text style={[styles.fieldLabel, { marginTop: 14 }]}>DISCOUNT MODE & PRESETS</Text>
                  <View style={styles.modeRow}>
                    {([
                      { key: 'flat', label: 'Flat ₹ Off' },
                      { key: 'percent', label: 'Percent % Off' },
                    ] as const).map((m) => {
                      const active = newAmountMode === m.key;
                      return (
                        <TouchableOpacity
                          key={m.key}
                          style={[
                            styles.presetChip,
                            { flex: 1, alignItems: 'center' },
                            active && { backgroundColor: theme.iconBg, borderColor: theme.primary },
                          ]}
                          onPress={() => {
                            triggerHaptic();
                            setNewAmountMode(m.key);
                            setNewAmountValue(m.key === 'percent' ? '100' : '10');
                          }}
                        >
                          <Text style={[styles.presetChipText, active && { color: theme.primary }]}>
                            {m.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={[styles.presetScroll, { marginTop: 8 }]}
                  >
                    {(newAmountMode === 'percent' ? ['25', '50', '100'] : ['5', '8', '10', '15', '19']).map(
                      (v) => {
                        const active = newAmountValue === v;
                        return (
                          <TouchableOpacity
                            key={v}
                            style={[
                              styles.presetChip,
                              active && { backgroundColor: theme.iconBg, borderColor: theme.primary },
                            ]}
                            onPress={() => {
                              triggerHaptic();
                              setNewAmountValue(v);
                            }}
                          >
                            <Text style={[styles.presetChipText, active && { color: theme.primary }]}>
                              {newAmountMode === 'percent' ? `${v}%` : `₹${v}`}
                            </Text>
                          </TouchableOpacity>
                        );
                      }
                    )}
                  </ScrollView>
                </>
              )}

              {/* Value + Max Uses Row */}
              <View style={styles.twoColRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fieldLabel, { marginTop: 14 }]}>
                    {newPromoType === 'days'
                      ? 'CUSTOM DAYS'
                      : newAmountMode === 'percent'
                      ? 'PERCENT (%)'
                      : 'AMOUNT (₹)'}
                  </Text>
                  <View style={styles.darkInputWrap}>
                    <Ionicons
                      name={newPromoType === 'days' ? 'calendar-outline' : 'cash-outline'}
                      size={16}
                      color="#9CA3AF"
                    />
                    <TextInput
                      style={styles.numericInput}
                      value={newPromoType === 'days' ? newPromoDays : newAmountValue}
                      onChangeText={(txt) => {
                        const clean = txt.replace(/[^0-9]/g, '');
                        if (newPromoType === 'days') setNewPromoDays(clean);
                        else setNewAmountValue(clean);
                      }}
                      keyboardType="numeric"
                      placeholder={newPromoType === 'days' ? '5' : '0'}
                      placeholderTextColor="#6B7280"
                    />
                  </View>
                </View>

                <View style={{ width: 115 }}>
                  <Text style={[styles.fieldLabel, { marginTop: 14 }]}>MAX USES</Text>
                  <View style={styles.darkInputWrap}>
                    <Ionicons name="layers-outline" size={16} color="#9CA3AF" />
                    <TextInput
                      style={styles.numericInput}
                      value={newMaxUses}
                      onChangeText={(txt) => setNewMaxUses(txt.replace(/[^0-9]/g, ''))}
                      keyboardType="numeric"
                      placeholder="1"
                      placeholderTextColor="#6B7280"
                    />
                  </View>
                </View>
              </View>

              {promoActionMsg && !promoActionMsg.ok && (
                <View
                  style={[
                    styles.feedbackBanner,
                    {
                      backgroundColor: 'rgba(255, 69, 58, 0.12)',
                      borderColor: 'rgba(255, 69, 58, 0.35)',
                    },
                  ]}
                >
                  <Ionicons name="alert-circle" size={16} color="#FF453A" />
                  <Text style={[styles.feedbackText, { color: '#FF453A' }]}>
                    {promoActionMsg.text}
                  </Text>
                </View>
              )}

              {/* Generate CTA */}
              <TouchableOpacity
                style={[styles.generateCtaBtn, { backgroundColor: theme.primary, marginTop: 18 }]}
                onPress={handleCreatePromo}
                disabled={isCreatingPromo}
                activeOpacity={0.85}
              >
                {isCreatingPromo ? (
                  <ActivityIndicator size="small" color="#09090B" />
                ) : (
                  <>
                    <Ionicons name="add-circle" size={18} color="#09090B" />
                    <Text style={styles.generateCtaText}>Generate Promo Code</Text>
                  </>
                )}
              </TouchableOpacity>
            </ScrollView>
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
            <ScrollView
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.modalTopBarRow}>
                <Text style={styles.modalTitle}>Edit Promo Code</Text>
                <TouchableOpacity style={styles.modalCloseBtn} onPress={() => setEditingPromo(null)}>
                  <Ionicons name="close" size={18} color="#FFFFFF" />
                </TouchableOpacity>
              </View>

              <Text style={styles.fieldLabel}>PROMO CODE</Text>
              <View style={styles.darkInputWrap}>
                <Ionicons name="ticket-outline" size={16} color={theme.primary} />
                <TextInput
                  style={styles.codeInput}
                  value={editPromoCode}
                  onChangeText={setEditPromoCode}
                  autoCapitalize="characters"
                  placeholder="Code"
                  placeholderTextColor="#6B7280"
                />
              </View>

              <Text style={[styles.fieldLabel, { marginTop: 14 }]}>PROMO TYPE</Text>
              <View style={styles.segmentedWrap}>
                {([
                  { key: 'days', label: 'Days Pass' },
                  { key: 'amount', label: 'Discount (₹ / %)' },
                ] as const).map((t) => {
                  const active = editPromoType === t.key;
                  return (
                    <TouchableOpacity
                      key={t.key}
                      style={[
                        styles.segmentedBtn,
                        active && { backgroundColor: theme.iconBg, borderColor: theme.cardBorder },
                      ]}
                      onPress={() => setEditPromoType(t.key)}
                    >
                      <Text style={[styles.segmentedText, active && { color: theme.primary }]}>
                        {t.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {editPromoType === 'days' ? (
                <>
                  <Text style={[styles.fieldLabel, { marginTop: 12 }]}>ACCESS DURATION (DAYS)</Text>
                  <View style={styles.darkInputWrap}>
                    <Ionicons name="calendar-outline" size={16} color="#9CA3AF" />
                    <TextInput
                      style={styles.numericInput}
                      value={editPromoDays}
                      onChangeText={(txt) => setEditPromoDays(txt.replace(/[^0-9]/g, ''))}
                      keyboardType="numeric"
                      placeholder="Days (e.g. 5)"
                      placeholderTextColor="#6B7280"
                    />
                  </View>
                </>
              ) : (
                <>
                  <View style={[styles.modeRow, { marginTop: 12 }]}>
                    {([
                      { key: 'flat', label: 'Flat ₹ Off' },
                      { key: 'percent', label: 'Percent % Off' },
                    ] as const).map((m) => {
                      const active = editAmountMode === m.key;
                      return (
                        <TouchableOpacity
                          key={m.key}
                          style={[
                            styles.presetChip,
                            { flex: 1, alignItems: 'center' },
                            active && { backgroundColor: theme.iconBg, borderColor: theme.primary },
                          ]}
                          onPress={() => setEditAmountMode(m.key)}
                        >
                          <Text style={[styles.presetChipText, active && { color: theme.primary }]}>
                            {m.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <View style={[styles.darkInputWrap, { marginTop: 8 }]}>
                    <Ionicons name="cash-outline" size={16} color="#9CA3AF" />
                    <TextInput
                      style={styles.numericInput}
                      value={editAmountValue}
                      onChangeText={(txt) => setEditAmountValue(txt.replace(/[^0-9]/g, ''))}
                      keyboardType="numeric"
                      placeholder={editAmountMode === 'percent' ? 'Percent (0-100)' : 'Amount (₹)'}
                      placeholderTextColor="#6B7280"
                    />
                  </View>
                </>
              )}

              <View style={styles.editActiveRow}>
                <Text style={styles.editActiveLabel}>Active Status</Text>
                <TouchableOpacity
                  style={[
                    styles.presetChip,
                    editPromoActive
                      ? { backgroundColor: 'rgba(52, 211, 153, 0.16)', borderColor: '#34D399' }
                      : { backgroundColor: 'rgba(255, 69, 58, 0.16)', borderColor: '#FF453A' },
                  ]}
                  onPress={() => setEditPromoActive((v) => !v)}
                >
                  <Text
                    style={[
                      styles.presetChipText,
                      { color: editPromoActive ? '#34D399' : '#FF453A' },
                    ]}
                  >
                    {editPromoActive ? 'Active' : 'Disabled'}
                  </Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={[styles.generateCtaBtn, { backgroundColor: theme.primary, marginTop: 18 }]}
                onPress={handleSaveEditPromo}
                disabled={isSavingPromoEdit}
              >
                {isSavingPromoEdit ? (
                  <ActivityIndicator size="small" color="#09090B" />
                ) : (
                  <Text style={styles.generateCtaText}>Save Changes</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  statsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 10,
    marginBottom: 14,
  },
  statCol: {
    flex: 1,
    alignItems: 'center',
  },
  statIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  statValue: {
    fontSize: 16,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  statLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#9CA3AF',
    marginTop: 1,
  },
  statDivider: {
    width: 1,
    height: 36,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  generatorCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
    padding: 16,
    marginBottom: 14,
  },
  generatorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginBottom: 14,
  },
  generatorIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  generatorTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  generatorSub: {
    fontSize: 12,
    color: '#9CA3AF',
    marginTop: 1,
  },
  randomPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
  },
  randomPillText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  segmentedWrap: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: 'rgba(10, 10, 16, 0.85)',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    padding: 4,
    marginBottom: 14,
  },
  segmentedBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 38,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  segmentedText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#9CA3AF',
  },
  fieldLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#9CA3AF',
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  darkInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: 'rgba(10, 10, 16, 0.85)',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    height: 46,
    paddingHorizontal: 13,
  },
  codeInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  numericInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
  },
  presetScroll: {
    gap: 8,
    paddingRight: 8,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  presetChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 11,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  presetChipText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#D1D5DB',
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
  },
  generateCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 46,
    borderRadius: 14,
    marginTop: 14,
  },
  generateCtaText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#09090B',
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  feedbackText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  filterPill: {
    flex: 1,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#D1D5DB',
  },
  emptyBox: {
    paddingVertical: 38,
    alignItems: 'center',
    gap: 8,
  },
  emptyIconBox: {
    width: 56,
    height: 56,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  emptyText: {
    color: '#9CA3AF',
    fontSize: 13,
    textAlign: 'center',
  },
  createTriggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 15,
  },
  createTriggerBtnText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  labelWithActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  ticketCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.045)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
    padding: 16,
    marginBottom: 12,
  },
  ticketMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  ticketIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ticketCenterCol: {
    flex: 1,
  },
  ticketCodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  ticketCodeText: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.6,
    flexShrink: 1,
  },
  copyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  copyChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#9CA3AF',
  },
  ticketBenefitText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#D1D5DB',
    marginBottom: 6,
  },
  ticketMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  ticketMetaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  ticketMetaText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#9CA3AF',
  },
  ticketRightCol: {
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
  },
  statusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
  },
  statusBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  ticketActionsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  actionIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  redeemStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.07)',
  },
  redeemText: {
    flex: 1,
    fontSize: 11.5,
    color: '#FFB800',
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#12131C',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    maxHeight: '85%',
  },
  modalDragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 4,
  },
  modalScrollContent: {
    padding: 18,
    paddingBottom: 34,
  },
  modalTopBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  editActiveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
  },
  editActiveLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
