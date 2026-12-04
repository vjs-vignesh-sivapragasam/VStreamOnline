import AsyncStorage from '@react-native-async-storage/async-storage';
import { storageService } from '@/utils/StorageService';

export const SUBSCRIPTION_PRICE_INR = 19;
export const SUBSCRIPTION_PAYEE_NAME = 'S Vignesh';
export const SUBSCRIPTION_UPI_ID = 'vigneshsivapragasam28-1@okaxis';

// Fallback only until remote `app_subscription_config` row is fetched from Supabase
const DEFAULT_TRIAL_MINUTES = 180;
export const MONTHLY_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

const STORAGE_KEY = 'subscription:state_v1';
const REMOTE_CONFIG_KEY = 'subscription:remote_config_v1';
const USED_PROMOS_KEY = 'subscription:used_promos_v1';

export type SubscriptionStatus = 'trial' | 'active' | 'pending' | 'expired';

export interface RemoteSubscriptionConfig {
  trialDurationMinutes: number;
  monthlyPriceInr: number;
  upiId: string;
  payeeName: string;
  syncedAt: number;
}

export interface LocalSubscriptionState {
  deviceId: string;
  trialStartedAt: number;
  trialEndsAt: number;
  status: SubscriptionStatus;
  username?: string;
  email?: string;
  supabaseRowId?: string;
  promoCode?: string;
  baseAmountInr: number;
  discountAmountInr: number;
  finalAmountInr: number;
  transactionRef?: string;
  subscribedAt?: number;
  expiresAt?: number;
}

export interface PromoCodeValidation {
  valid: boolean;
  code: string;
  discountAmountInr: number;
  finalAmountInr: number;
  message: string;
}

const FALLBACK_PROMOS: Record<string, { discountPercent: number; discountAmountInr: number }> = {
  WELCOME5: { discountPercent: 0, discountAmountInr: 5 },
  MOVIE5: { discountPercent: 0, discountAmountInr: 5 },
  BINGE8: { discountPercent: 0, discountAmountInr: 8 },
  STREAM10: { discountPercent: 0, discountAmountInr: 10 },
  LAUNCH10: { discountPercent: 0, discountAmountInr: 10 },
  FESTIVE12: { discountPercent: 0, discountAmountInr: 12 },
  VIP15: { discountPercent: 0, discountAmountInr: 15 },
  CINE50: { discountPercent: 50, discountAmountInr: 0 },
  GOLD50: { discountPercent: 50, discountAmountInr: 0 },
  FIRST19: { discountPercent: 100, discountAmountInr: 0 },
  FREE100: { discountPercent: 100, discountAmountInr: 0 },
  TRYFREE: { discountPercent: 100, discountAmountInr: 0 },
};

function generateDeviceId(): string {
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

class SubscriptionService {
  private state: LocalSubscriptionState;
  private remoteConfig: RemoteSubscriptionConfig;
  private listeners = new Set<() => void>();
  private initPromise: Promise<void> | null = null;
  private hydrated = false;

  constructor() {
    this.remoteConfig = this.loadRemoteConfig();
    this.state = this.loadOrInitStateSync();
    this.ensureInitialized()
      .then(() => this.syncRemoteConfig())
      .catch(() => {});
  }

  private getSupabaseConfig(): { url: string; anonKey: string } | null {
    const url = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').trim().replace(/\/$/, '');
    const anonKey = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '').trim();
    if (!url || !anonKey) return null;
    return { url, anonKey };
  }

  private loadRemoteConfig(): RemoteSubscriptionConfig {
    try {
      const raw = storageService.getItem(REMOTE_CONFIG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as RemoteSubscriptionConfig;
        if (parsed && typeof parsed.trialDurationMinutes === 'number') {
          return parsed;
        }
      }
    } catch {}
    return {
      trialDurationMinutes: DEFAULT_TRIAL_MINUTES,
      monthlyPriceInr: SUBSCRIPTION_PRICE_INR,
      upiId: SUBSCRIPTION_UPI_ID,
      payeeName: SUBSCRIPTION_PAYEE_NAME,
      syncedAt: 0,
    };
  }

  private saveRemoteConfig(cfg: RemoteSubscriptionConfig) {
    this.remoteConfig = cfg;
    try {
      storageService.setItem(REMOTE_CONFIG_KEY, JSON.stringify(cfg));
    } catch {}
  }

  /**
   * Hydrate persisted subscription state from AsyncStorage before overwriting trialStartedAt.
   */
  public async ensureInitialized(): Promise<void> {
    if (this.hydrated) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        const [rawCfg, rawState] = await Promise.all([
          AsyncStorage.getItem(REMOTE_CONFIG_KEY).catch(() => null),
          AsyncStorage.getItem(STORAGE_KEY).catch(() => null),
        ]);

        if (rawCfg) {
          const parsedCfg = JSON.parse(rawCfg) as RemoteSubscriptionConfig;
          if (parsedCfg && typeof parsedCfg.trialDurationMinutes === 'number') {
            this.remoteConfig = parsedCfg;
          }
        }

        if (rawState) {
          const parsedState = JSON.parse(rawState) as LocalSubscriptionState;
          if (parsedState && parsedState.trialStartedAt) {
            const trialEndsAt =
              parsedState.trialStartedAt + this.remoteConfig.trialDurationMinutes * 60 * 1000;
            this.state = { ...parsedState, trialEndsAt };
            this.notify();
          }
        } else {
          // Persist initial state once AsyncStorage confirms none exists
          await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(this.state)).catch(() => {});
        }
      } catch {}
      this.hydrated = true;
    })();

    return this.initPromise;
  }

  /**
   * Fetch trial duration, monthly price, and UPI details from Supabase `app_subscription_config`.
   */
  public async syncRemoteConfig(): Promise<RemoteSubscriptionConfig> {
    await this.ensureInitialized();
    const cfg = this.getSupabaseConfig();
    if (!cfg) return this.remoteConfig;

    try {
      const endpoint = `${cfg.url}/rest/v1/app_subscription_config?config_key=eq.default&limit=1&select=*`;
      const res = await fetch(endpoint, {
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`,
          Accept: 'application/json',
        },
      });
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows) && rows[0]) {
          const row = rows[0];
          const nextCfg: RemoteSubscriptionConfig = {
            trialDurationMinutes: Math.max(0, Number(row.trial_duration_minutes ?? DEFAULT_TRIAL_MINUTES)),
            monthlyPriceInr: Math.max(0, Number(row.monthly_price_inr ?? SUBSCRIPTION_PRICE_INR)),
            upiId: (row.upi_id || SUBSCRIPTION_UPI_ID).trim(),
            payeeName: (row.payee_name || SUBSCRIPTION_PAYEE_NAME).trim(),
            syncedAt: Date.now(),
          };
          this.saveRemoteConfig(nextCfg);

          const computedTrialEndsAt =
            this.state.trialStartedAt + nextCfg.trialDurationMinutes * 60 * 1000;
          if (
            computedTrialEndsAt !== this.state.trialEndsAt ||
            nextCfg.monthlyPriceInr !== this.state.baseAmountInr
          ) {
            this.saveState({
              ...this.state,
              trialEndsAt: computedTrialEndsAt,
              baseAmountInr: nextCfg.monthlyPriceInr,
            });
          } else {
            this.notify();
          }
        }
      }
    } catch (e) {
      console.warn('[SubscriptionService] Failed to sync remote config:', e);
    }

    return this.remoteConfig;
  }

  public getRemoteConfig(): RemoteSubscriptionConfig {
    return this.remoteConfig;
  }

  private loadOrInitStateSync(): LocalSubscriptionState {
    try {
      const raw = storageService.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as LocalSubscriptionState;
        if (parsed && parsed.trialStartedAt) {
          const trialEndsAt =
            parsed.trialStartedAt + this.remoteConfig.trialDurationMinutes * 60 * 1000;
          return { ...parsed, trialEndsAt };
        }
      }
    } catch {}

    const now = Date.now();
    return {
      deviceId: generateDeviceId(),
      trialStartedAt: now,
      trialEndsAt: now + this.remoteConfig.trialDurationMinutes * 60 * 1000,
      status: 'trial',
      baseAmountInr: this.remoteConfig.monthlyPriceInr,
      discountAmountInr: 0,
      finalAmountInr: this.remoteConfig.monthlyPriceInr,
    };
  }

  private saveState(next: LocalSubscriptionState) {
    this.state = next;
    try {
      storageService.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {}
    this.notify();
  }

  private notify() {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getState(): LocalSubscriptionState {
    return this.state;
  }

  public isSubscribedActive(): boolean {
    return (
      this.state.status === 'active' &&
      Boolean(this.state.expiresAt && this.state.expiresAt > Date.now())
    );
  }

  public isTrialActive(): boolean {
    if (this.isSubscribedActive()) return false;
    return Date.now() < this.state.trialEndsAt;
  }

  public hasAccess(): boolean {
    return this.isSubscribedActive() || this.isTrialActive();
  }

  public getTrialRemainingMs(): number {
    return Math.max(0, this.state.trialEndsAt - Date.now());
  }

  public getTrialRemainingLabel(): string {
    if (this.isSubscribedActive()) return 'Active';
    const ms = this.getTrialRemainingMs();
    if (ms <= 0) return `Expired • ₹${this.remoteConfig.monthlyPriceInr}/mo`;
    const totalMinutes = Math.ceil(ms / 60000);
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    if (hours > 0) return `Trial: ${hours}h ${mins}m left`;
    return `Trial: ${mins}m left`;
  }

  private getLocallyUsedPromos(): string[] {
    try {
      const raw = storageService.getItem(USED_PROMOS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  }

  private markPromoUsedLocally(code: string) {
    const upper = code.trim().toUpperCase();
    const list = this.getLocallyUsedPromos();
    if (!list.includes(upper)) {
      list.push(upper);
      try {
        storageService.setItem(USED_PROMOS_KEY, JSON.stringify(list));
      } catch {}
    }
  }

  /**
   * Validate a promo code and ensure it has NOT already been redeemed on any device.
   */
  public async validatePromoCode(rawCode: string): Promise<PromoCodeValidation> {
    const code = rawCode.trim().toUpperCase();
    const basePrice = this.remoteConfig.monthlyPriceInr;

    if (!code) {
      return {
        valid: false,
        code: '',
        discountAmountInr: 0,
        finalAmountInr: basePrice,
        message: 'Enter a promo code.',
      };
    }

    if (this.getLocallyUsedPromos().includes(code)) {
      return {
        valid: false,
        code,
        discountAmountInr: 0,
        finalAmountInr: basePrice,
        message: 'This promo code has already been used.',
      };
    }

    const compute = (discountPercent: number, discountFlat: number): PromoCodeValidation => {
      const pctDiscount = (basePrice * Math.max(0, Math.min(100, discountPercent))) / 100;
      const discount = Math.min(basePrice, Math.max(pctDiscount, discountFlat));
      const finalAmt = Math.max(0, Number((basePrice - discount).toFixed(2)));
      return {
        valid: true,
        code,
        discountAmountInr: Number(discount.toFixed(2)),
        finalAmountInr: finalAmt,
        message:
          finalAmt === 0
            ? `Promo ${code} applied! 100% off — instant activation.`
            : `Promo ${code} applied! ₹${discount.toFixed(0)} off (Pay ₹${finalAmt}).`,
      };
    };

    const cfg = this.getSupabaseConfig();
    if (cfg) {
      try {
        // 1. Check global redemptions table first (prevents reuse across any device)
        const redemptionRes = await fetch(
          `${cfg.url}/rest/v1/subscription_promo_redemptions?promo_code=eq.${encodeURIComponent(code)}&limit=1&select=id`,
          {
            headers: {
              apikey: cfg.anonKey,
              Authorization: `Bearer ${cfg.anonKey}`,
              Accept: 'application/json',
            },
          }
        );
        if (redemptionRes.ok) {
          const redeemedRows = await redemptionRes.json();
          if (Array.isArray(redeemedRows) && redeemedRows.length > 0) {
            return {
              valid: false,
              code,
              discountAmountInr: 0,
              finalAmountInr: basePrice,
              message: 'This promo code has already been redeemed on another device.',
            };
          }
        }

        // 2. Fetch promo definition
        const promoRes = await fetch(
          `${cfg.url}/rest/v1/subscription_promo_codes?code=eq.${encodeURIComponent(code)}&select=*`,
          {
            headers: {
              apikey: cfg.anonKey,
              Authorization: `Bearer ${cfg.anonKey}`,
              Accept: 'application/json',
            },
          }
        );
        if (promoRes.ok) {
          const rows = await promoRes.json();
          if (!Array.isArray(rows) || rows.length === 0) {
            return {
              valid: false,
              code,
              discountAmountInr: 0,
              finalAmountInr: basePrice,
              message: 'Invalid promo code.',
            };
          }
          const row = rows[0];
          if (!row.active || (row.max_uses != null && row.used_count >= row.max_uses)) {
            return {
              valid: false,
              code,
              discountAmountInr: 0,
              finalAmountInr: basePrice,
              message: 'This promo code has already been redeemed.',
            };
          }
          if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
            return {
              valid: false,
              code,
              discountAmountInr: 0,
              finalAmountInr: basePrice,
              message: 'This promo code has expired.',
            };
          }
          return compute(Number(row.discount_percent || 0), Number(row.discount_amount_inr || 0));
        }
      } catch (e) {
        console.warn('[SubscriptionService] Supabase promo lookup failed, checking fallback:', e);
      }
    }

    const fb = FALLBACK_PROMOS[code];
    if (fb) {
      return compute(fb.discountPercent, fb.discountAmountInr);
    }

    return {
      valid: false,
      code,
      discountAmountInr: 0,
      finalAmountInr: basePrice,
      message: 'Invalid or expired promo code.',
    };
  }

  /**
   * Record single-use promo code redemption globally so no other device can reuse it.
   */
  private async markPromoRedeemedGlobally(promoCode: string, email: string): Promise<void> {
    const code = promoCode.trim().toUpperCase();
    if (!code) return;
    this.markPromoUsedLocally(code);

    const cfg = this.getSupabaseConfig();
    if (!cfg) return;

    try {
      await fetch(`${cfg.url}/rest/v1/subscription_promo_redemptions`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          promo_code: code,
          device_id: this.state.deviceId,
          email: email.trim().toLowerCase(),
        }),
      });

      await fetch(
        `${cfg.url}/rest/v1/subscription_promo_codes?code=eq.${encodeURIComponent(code)}`,
        {
          method: 'PATCH',
          headers: {
            apikey: cfg.anonKey,
            Authorization: `Bearer ${cfg.anonKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            used_count: 1,
            active: false,
          }),
        }
      );
    } catch (e) {
      console.warn('[SubscriptionService] Failed to mark promo redeemed in Supabase:', e);
    }
  }

  public async createSubscriptionAttempt(params: {
    username: string;
    email: string;
    promoCode?: string;
    discountAmountInr: number;
    finalAmountInr: number;
  }): Promise<{ rowId?: string; syncedToSupabase: boolean }> {
    const now = Date.now();
    const isFree = params.finalAmountInr <= 0;
    const status: SubscriptionStatus = isFree ? 'active' : 'pending';
    const expiresAt = isFree ? now + MONTHLY_DURATION_MS : undefined;
    const basePrice = this.remoteConfig.monthlyPriceInr;

    let rowId = this.state.supabaseRowId;
    let syncedToSupabase = false;

    const cfg = this.getSupabaseConfig();
    if (cfg) {
      try {
        const payload = {
          username: params.username.trim(),
          email: params.email.trim().toLowerCase(),
          device_id: this.state.deviceId,
          plan_name: 'Monthly Plan',
          base_amount_inr: basePrice,
          discount_amount_inr: params.discountAmountInr,
          final_amount_inr: params.finalAmountInr,
          promo_code: params.promoCode ? params.promoCode.trim().toUpperCase() : null,
          upi_id: this.remoteConfig.upiId,
          payment_method: 'gpay',
          status,
          trial_started_at: new Date(this.state.trialStartedAt).toISOString(),
          trial_ends_at: new Date(this.state.trialEndsAt).toISOString(),
          subscribed_at: isFree ? new Date(now).toISOString() : null,
          expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
        };

        const res = await fetch(`${cfg.url}/rest/v1/subscriptions`, {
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
          const rows = await res.json();
          if (Array.isArray(rows) && rows[0]?.id) {
            rowId = rows[0].id;
            syncedToSupabase = true;
          }
        }
      } catch (e) {
        console.warn('[SubscriptionService] Failed to create Supabase subscription row:', e);
      }
    }

    if (isFree && params.promoCode) {
      await this.markPromoRedeemedGlobally(params.promoCode, params.email);
    }

    this.saveState({
      ...this.state,
      username: params.username.trim(),
      email: params.email.trim().toLowerCase(),
      promoCode: params.promoCode ? params.promoCode.trim().toUpperCase() : undefined,
      baseAmountInr: basePrice,
      discountAmountInr: params.discountAmountInr,
      finalAmountInr: params.finalAmountInr,
      supabaseRowId: rowId,
      status: isFree ? 'active' : this.state.status,
      subscribedAt: isFree ? now : this.state.subscribedAt,
      expiresAt: isFree ? expiresAt : this.state.expiresAt,
    });

    return { rowId, syncedToSupabase };
  }

  public async activateSubscription(params: {
    username: string;
    email: string;
    transactionRef?: string;
    promoCode?: string;
    discountAmountInr: number;
    finalAmountInr: number;
  }): Promise<{ syncedToSupabase: boolean }> {
    const now = Date.now();
    const expiresAt = now + MONTHLY_DURATION_MS;
    const basePrice = this.remoteConfig.monthlyPriceInr;
    let syncedToSupabase = false;
    let rowId = this.state.supabaseRowId;

    const cfg = this.getSupabaseConfig();
    if (cfg) {
      try {
        if (rowId) {
          const res = await fetch(
            `${cfg.url}/rest/v1/subscriptions?id=eq.${encodeURIComponent(rowId)}`,
            {
              method: 'PATCH',
              headers: {
                apikey: cfg.anonKey,
                Authorization: `Bearer ${cfg.anonKey}`,
                'Content-Type': 'application/json',
                Prefer: 'return=representation',
              },
              body: JSON.stringify({
                status: 'active',
                transaction_ref: params.transactionRef?.trim() || null,
                subscribed_at: new Date(now).toISOString(),
                expires_at: new Date(expiresAt).toISOString(),
              }),
            }
          );
          if (res.ok) syncedToSupabase = true;
        } else {
          const res = await fetch(`${cfg.url}/rest/v1/subscriptions`, {
            method: 'POST',
            headers: {
              apikey: cfg.anonKey,
              Authorization: `Bearer ${cfg.anonKey}`,
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            },
            body: JSON.stringify({
              username: params.username.trim(),
              email: params.email.trim().toLowerCase(),
              device_id: this.state.deviceId,
              plan_name: 'Monthly Plan',
              base_amount_inr: basePrice,
              discount_amount_inr: params.discountAmountInr,
              final_amount_inr: params.finalAmountInr,
              promo_code: params.promoCode ? params.promoCode.trim().toUpperCase() : null,
              upi_id: this.remoteConfig.upiId,
              payment_method: 'gpay',
              transaction_ref: params.transactionRef?.trim() || null,
              status: 'active',
              trial_started_at: new Date(this.state.trialStartedAt).toISOString(),
              trial_ends_at: new Date(this.state.trialEndsAt).toISOString(),
              subscribed_at: new Date(now).toISOString(),
              expires_at: new Date(expiresAt).toISOString(),
            }),
          });
          if (res.ok) {
            const rows = await res.json();
            if (Array.isArray(rows) && rows[0]?.id) {
              rowId = rows[0].id;
            }
            syncedToSupabase = true;
          }
        }
      } catch (e) {
        console.warn('[SubscriptionService] Failed to activate Supabase subscription:', e);
      }
    }

    if (params.promoCode) {
      await this.markPromoRedeemedGlobally(params.promoCode, params.email);
    }

    this.saveState({
      ...this.state,
      username: params.username.trim(),
      email: params.email.trim().toLowerCase(),
      promoCode: params.promoCode ? params.promoCode.trim().toUpperCase() : undefined,
      baseAmountInr: basePrice,
      discountAmountInr: params.discountAmountInr,
      finalAmountInr: params.finalAmountInr,
      transactionRef: params.transactionRef?.trim() || undefined,
      supabaseRowId: rowId,
      status: 'active',
      subscribedAt: now,
      expiresAt,
    });

    return { syncedToSupabase };
  }

  public async restoreByEmail(email: string): Promise<{ found: boolean; message: string }> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return { found: false, message: 'Enter your email ID.' };

    const cfg = this.getSupabaseConfig();
    if (!cfg) {
      return {
        found: false,
        message: 'Supabase is not configured yet (EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY).',
      };
    }

    try {
      const endpoint = `${cfg.url}/rest/v1/subscriptions?email=eq.${encodeURIComponent(normalized)}&status=eq.active&order=expires_at.desc&limit=1`;
      const res = await fetch(endpoint, {
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`,
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        return { found: false, message: 'Could not reach subscription server.' };
      }
      const rows = await res.json();
      if (!Array.isArray(rows) || rows.length === 0) {
        return { found: false, message: 'No active subscription found for this email.' };
      }

      const row = rows[0];
      const expiresAt = row.expires_at ? new Date(row.expires_at).getTime() : 0;
      if (expiresAt <= Date.now()) {
        return { found: false, message: 'Your previous subscription has expired.' };
      }

      this.saveState({
        ...this.state,
        username: row.username || this.state.username,
        email: normalized,
        supabaseRowId: row.id,
        promoCode: row.promo_code || undefined,
        baseAmountInr: Number(row.base_amount_inr || this.remoteConfig.monthlyPriceInr),
        discountAmountInr: Number(row.discount_amount_inr || 0),
        finalAmountInr: Number(row.final_amount_inr || this.remoteConfig.monthlyPriceInr),
        transactionRef: row.transaction_ref || undefined,
        status: 'active',
        subscribedAt: row.subscribed_at ? new Date(row.subscribed_at).getTime() : Date.now(),
        expiresAt,
      });

      return { found: true, message: 'Active subscription restored!' };
    } catch {
      return { found: false, message: 'Network error while checking subscription.' };
    }
  }
}

export const subscriptionService = new SubscriptionService();
