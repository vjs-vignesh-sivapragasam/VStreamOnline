import { Platform } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { storageService } from '@/utils/StorageService';

export const SUBSCRIPTION_PRICE_INR = 19;
export const SUBSCRIPTION_PAYEE_NAME = 'S Vignesh';
export const SUBSCRIPTION_UPI_ID = 'vigneshsivapragasam28-1@okaxis';

// Fallback only until remote `appConfigurationDetails` row is fetched from Supabase (30 days)
const DEFAULT_TRIAL_MINUTES = 30 * 24 * 60;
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
  isBlocked?: boolean;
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
  promoType?: 'amount' | 'days';
  grantDays?: number;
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

const ANDROID_MARKETING_NAMES: Record<string, string> = {
  // OPPO Reno & popular models
  CPH2251: 'OPPO Reno6 5G',
  CPH2247: 'OPPO Reno6 Pro 5G',
  CPH2249: 'OPPO Reno6 Pro+ 5G',
  CPH2235: 'OPPO Reno6',
  CPH2371: 'OPPO Reno7 5G',
  CPH2363: 'OPPO Reno7',
  CPH2359: 'OPPO Reno8 5G',
  CPH2457: 'OPPO Reno10 5G',
  CPH2599: 'OPPO Reno11 5G',
  CPH2625: 'OPPO Reno12 5G',
  CPH2127: 'OPPO A53',
  CPH2269: 'OPPO A16',
  CPH2385: 'OPPO A77',
  CPH2477: 'OPPO A78 5G',
  // Vivo / iQOO
  V2027: 'vivo Y20',
  V2050: 'vivo V21 5G',
  V2111: 'vivo Y21',
  V2145: 'vivo V23 5G',
  V2203: 'vivo V25 5G',
  V2230: 'vivo V27 5G',
  V2250: 'vivo V29 5G',
  V2309: 'vivo V30 5G',
  // OnePlus
  DN2101: 'OnePlus Nord 2 5G',
  CPH2409: 'OnePlus Nord CE 2 Lite',
  CPH2467: 'OnePlus Nord CE 3 Lite',
  CPH2449: 'OnePlus 11 5G',
  CPH2573: 'OnePlus 12 5G',
  // Samsung
  'SM-S918B': 'Samsung Galaxy S23 Ultra',
  'SM-S928B': 'Samsung Galaxy S24 Ultra',
  'SM-A546E': 'Samsung Galaxy A54 5G',
  'SM-A556E': 'Samsung Galaxy A55 5G',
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
  private lastDeviceTouchAt = 0;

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
    AsyncStorage.setItem(REMOTE_CONFIG_KEY, JSON.stringify(cfg)).catch(() => {});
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
   * Fetch trial duration, monthly price, and UPI details from Supabase `appConfigurationDetails`.
   */
  public async syncRemoteConfig(): Promise<RemoteSubscriptionConfig> {
    await this.ensureInitialized();
    const cfg = this.getSupabaseConfig();
    if (!cfg) return this.remoteConfig;

    try {
      const endpoint = `${cfg.url}/rest/v1/appConfigurationDetails?config_key=eq.default&limit=1&select=*`;
      const res = await fetch(endpoint, {
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`,
          Accept: 'application/json',
          'Cache-Control': 'no-cache',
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


  /**
   * Lightweight periodic check against Supabase `deviceDetails` to sync
   * admin block/unblock, subscription status, and trial extensions within ~30s.
   */
  public async syncDeviceStatus(): Promise<void> {
    if (Platform.OS !== 'android') return;
    await this.ensureInitialized();
    const cfg = this.getSupabaseConfig();
    if (!cfg || !this.state.deviceId) return;

    try {
      const endpoint = `${cfg.url}/rest/v1/deviceDetails?device_id=eq.${encodeURIComponent(
        this.state.deviceId
      )}&select=is_blocked,is_subscribed,trial_ends_at&limit=1`;
      const res = await fetch(endpoint, {
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`,
          Accept: 'application/json',
          'Cache-Control': 'no-cache',
        },
      });
      if (!res.ok) return;
      const rows = await res.json();
      if (!Array.isArray(rows) || !rows[0]) {
        // Device was deleted from Supabase (e.g. by admin) -> re-register fresh
        await this.registerOrTouchDeviceLaunch(true);
        return;
      }

      const row = rows[0];
      const remoteBlocked = Boolean(row.is_blocked);
      const remoteSubscribed = Boolean(row.is_subscribed);
      const remoteTrialStarted = row.trial_started_at ? new Date(row.trial_started_at).getTime() : 0;
      const remoteTrialEnds = row.trial_ends_at ? new Date(row.trial_ends_at).getTime() : 0;
      const nextTrialStarted =
        !isNaN(remoteTrialStarted) && remoteTrialStarted > 0
          ? remoteTrialStarted
          : this.state.trialStartedAt;
      const nextTrialEnds =
        !isNaN(remoteTrialEnds) && remoteTrialEnds > 0
          ? remoteTrialEnds
          : this.state.trialEndsAt;

      const nowMs = Date.now();
      const shouldActivate = remoteSubscribed && !this.isSubscribedActive();
      const shouldDeactivate = !remoteSubscribed && this.state.status === 'active';

      if (
        remoteBlocked !== Boolean(this.state.isBlocked) ||
        nextTrialStarted !== this.state.trialStartedAt ||
        nextTrialEnds !== this.state.trialEndsAt ||
        shouldActivate ||
        shouldDeactivate
      ) {
        this.saveState({
          ...this.state,
          isBlocked: remoteBlocked,
          trialStartedAt: nextTrialStarted,
          trialEndsAt: nextTrialEnds,
          ...(shouldActivate
            ? {
                status: 'active' as SubscriptionStatus,
                subscribedAt: this.state.subscribedAt || nowMs,
                expiresAt: this.state.expiresAt || nowMs + MONTHLY_DURATION_MS,
              }
            : shouldDeactivate
            ? {
                status: (nowMs < nextTrialEnds ? 'trial' : 'expired') as SubscriptionStatus,
                expiresAt: undefined,
              }
            : {}),
        });
      }
    } catch (e) {
      console.warn('[SubscriptionService] syncDeviceStatus failed:', e);
    }
  }

  /**
   * Android: On first launch, registers device in Supabase `deviceDetails` without username/email/subscription.
   * On every subsequent launch / reopen, updates `last_opened_at` and increments `open_count`.
   */
  public async registerOrTouchDeviceLaunch(force = false): Promise<void> {
    if (Platform.OS !== 'android') return;

    const nowMs = Date.now();
    if (!force && nowMs - this.lastDeviceTouchAt < 5000) return;
    this.lastDeviceTouchAt = nowMs;

    await this.ensureInitialized();
    const cfg = this.getSupabaseConfig();
    if (!cfg) return;

    const deviceId = this.state.deviceId;
    const nowIso = new Date(nowMs).toISOString();
    const androidConsts = (Platform.constants || {}) as Record<string, any>;
    const brand = String(androidConsts.Brand || androidConsts.Manufacturer || '').trim();
    const model = String(androidConsts.Model || '').trim();
    const release = androidConsts.Release ? String(androidConsts.Release).trim() : '';
    const osVersion = release
      ? `Android ${release} (API ${Platform.Version ?? ''})`
      : String(Platform.Version ?? '');
    const modelKey = model.toUpperCase();
    const marketingName = ANDROID_MARKETING_NAMES[modelKey];
    const friendlyDeviceName =
      Constants.deviceName &&
      Constants.deviceName !== model &&
      !/^android/i.test(Constants.deviceName)
        ? Constants.deviceName.trim()
        : '';

    let deviceModel = '';
    if (marketingName) {
      deviceModel = `${marketingName} (${model})`;
    } else if (friendlyDeviceName && model) {
      deviceModel = `${friendlyDeviceName} (${model})`;
    } else if (brand && model) {
      deviceModel = model.toLowerCase().startsWith(brand.toLowerCase())
        ? model
        : `${brand} ${model}`;
    } else {
      deviceModel = model || brand || Constants.deviceName || 'Android Device';
    }
    const appVersion = Constants.expoConfig?.version || '1.0.0';

    try {
      const checkRes = await fetch(
        `${cfg.url}/rest/v1/deviceDetails?device_id=eq.${encodeURIComponent(deviceId)}&select=*`,
        {
          headers: {
            apikey: cfg.anonKey,
            Authorization: `Bearer ${cfg.anonKey}`,
            Accept: 'application/json',
          },
        }
      );

      if (!checkRes.ok) return;
      const existingRows = await checkRes.json();

      if (Array.isArray(existingRows) && existingRows.length > 0) {
        const row = existingRows[0];
        const remoteBlocked = Boolean(row.is_blocked);
        const remoteTrialStarted = row.trial_started_at ? new Date(row.trial_started_at).getTime() : 0;
        const remoteTrialEnds = row.trial_ends_at ? new Date(row.trial_ends_at).getTime() : 0;
        const nextTrialStarted =
          !isNaN(remoteTrialStarted) && remoteTrialStarted > 0
            ? remoteTrialStarted
            : this.state.trialStartedAt;
        const nextTrialEnds =
          !isNaN(remoteTrialEnds) && remoteTrialEnds > 0
            ? remoteTrialEnds
            : this.state.trialEndsAt;
        const remoteSubscribed = Boolean(row.is_subscribed);
        const shouldActivate = remoteSubscribed && !this.isSubscribedActive();

        if (
          remoteBlocked !== Boolean(this.state.isBlocked) ||
          nextTrialStarted !== this.state.trialStartedAt ||
          nextTrialEnds !== this.state.trialEndsAt ||
          shouldActivate
        ) {
          this.saveState({
            ...this.state,
            isBlocked: remoteBlocked,
            trialStartedAt: nextTrialStarted,
            trialEndsAt: nextTrialEnds,
            ...(shouldActivate
              ? {
                  status: 'active' as SubscriptionStatus,
                  subscribedAt: this.state.subscribedAt || nowMs,
                  expiresAt: this.state.expiresAt || nowMs + MONTHLY_DURATION_MS,
                }
              : {}),
          });
        }
        const nextCount = Number(row.open_count || 1) + 1;
        await fetch(
          `${cfg.url}/rest/v1/deviceDetails?device_id=eq.${encodeURIComponent(deviceId)}`,
          {
            method: 'PATCH',
            headers: {
              apikey: cfg.anonKey,
              Authorization: `Bearer ${cfg.anonKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              last_opened_at: nowIso,
              open_count: nextCount,
              os_version: osVersion,
              device_model: deviceModel,
              app_version: appVersion,
            }),
          }
        );
      } else {
        // Device is not registered in Supabase (new device or deleted by admin):
        // Sync latest remote config first so trialDurationMinutes is accurate (e.g. 30 days)
        await this.syncRemoteConfig();
        const freshNowMs = Date.now();
        const freshNowIso = new Date(freshNowMs).toISOString();
        const freshTrialStart = freshNowMs;
        const freshTrialEnd = freshNowMs + this.remoteConfig.trialDurationMinutes * 60 * 1000;

        this.saveState({
          deviceId,
          trialStartedAt: freshTrialStart,
          trialEndsAt: freshTrialEnd,
          status: 'trial',
          isBlocked: false,
          baseAmountInr: this.remoteConfig.monthlyPriceInr,
          discountAmountInr: 0,
          finalAmountInr: this.remoteConfig.monthlyPriceInr,
        });

        await fetch(`${cfg.url}/rest/v1/deviceDetails`, {
          method: 'POST',
          headers: {
            apikey: cfg.anonKey,
            Authorization: `Bearer ${cfg.anonKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            device_id: deviceId,
            platform: 'android',
            os_version: osVersion,
            device_model: deviceModel,
            app_version: appVersion,
            trial_started_at: freshNowIso,
            trial_ends_at: new Date(freshTrialEnd).toISOString(),
            first_opened_at: freshNowIso,
            last_opened_at: freshNowIso,
            open_count: 1,
          }),
        });
      }
    } catch (e) {
      console.warn('[SubscriptionService] registerOrTouchDeviceLaunch failed:', e);
    }
  }

  private async syncDeviceSubscriptionFields(username: string, email: string): Promise<void> {
    if (Platform.OS !== 'android') return;
    const cfg = this.getSupabaseConfig();
    if (!cfg) return;
    try {
      await fetch(
        `${cfg.url}/rest/v1/deviceDetails?device_id=eq.${encodeURIComponent(this.state.deviceId)}`,
        {
          method: 'PATCH',
          headers: {
            apikey: cfg.anonKey,
            Authorization: `Bearer ${cfg.anonKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            username: username.trim(),
            email: email.trim().toLowerCase(),
            is_subscribed: true,
            last_opened_at: new Date().toISOString(),
          }),
        }
      );
    } catch {}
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
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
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

  public isBlocked(): boolean {
    if (Platform.OS === 'ios') return false;
    return Boolean(this.state.isBlocked);
  }

  public hasAccess(): boolean {
    if (Platform.OS === 'ios') return true;
    if (this.state.isBlocked) return false;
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
            ? `Promo ${code} applied! 100% off ? instant activation.`
            : `Promo ${code} applied! ?${discount.toFixed(0)} off (Pay ?${finalAmt}).`,
      };
    };

    const cfg = this.getSupabaseConfig();
    if (cfg) {
      try {
        // 1. Check promoCodeDetails table
        const promoRes = await fetch(
          `${cfg.url}/rest/v1/promoCodeDetails?code=eq.${encodeURIComponent(code)}&select=*`,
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
          if (
            !row.active ||
            (row.max_uses != null && Number(row.used_count || 0) >= Number(row.max_uses)) ||
            row.redeemed_by_device_id
          ) {
            return {
              valid: false,
              code,
              discountAmountInr: 0,
              finalAmountInr: basePrice,
              message: 'This promo code has already been redeemed on another device.',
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
          if (row.promo_type === 'days' && Number(row.promo_value || 0) > 0) {
            const days = Math.max(1, Math.round(Number(row.promo_value)));
            return {
              valid: true,
              code,
              promoType: 'days',
              grantDays: days,
              discountAmountInr: basePrice,
              finalAmountInr: 0,
              message: `Promo ${code} applied! ${days} day${days === 1 ? '' : 's'} free access.`,
            };
          }
          const flatDiscount = Number(row.discount_amount_inr || 0) > 0 ? Number(row.discount_amount_inr) : Number(row.promo_value || 0);
          return compute(Number(row.discount_percent || 0), flatDiscount);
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
   * Mark single-use promo code as redeemed in promoCodeDetails table.
   */
  private async markPromoRedeemedGlobally(promoCode: string, email: string): Promise<void> {
    const code = promoCode.trim().toUpperCase();
    if (!code) return;
    this.markPromoUsedLocally(code);

    const cfg = this.getSupabaseConfig();
    if (!cfg) return;

    try {
      await fetch(
        `${cfg.url}/rest/v1/promoCodeDetails?code=eq.${encodeURIComponent(code)}`,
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
            redeemed_by_device_id: this.state.deviceId,
            redeemed_by_email: email.trim().toLowerCase(),
            redeemed_at: new Date().toISOString(),
          }),
        }
      );
    } catch (e) {
      console.warn('[SubscriptionService] Failed to mark promo redeemed in promoCodeDetails:', e);
    }
  }

  public async createSubscriptionAttempt(params: {
    username: string;
    email: string;
    promoCode?: string;
    discountAmountInr: number;
    finalAmountInr: number;
    grantDays?: number;
  }): Promise<{ rowId?: string; syncedToSupabase: boolean }> {
    const now = Date.now();
    const isFree = params.finalAmountInr <= 0;
    const status: SubscriptionStatus = isFree ? 'active' : 'pending';
    const durationMs = params.grantDays && params.grantDays > 0 ? params.grantDays * 24 * 60 * 60 * 1000 : MONTHLY_DURATION_MS;
    const expiresAt = isFree ? now + durationMs : undefined;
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
          plan_name: params.grantDays && params.grantDays > 0 ? `Promo Pass (${params.grantDays} Days)` : 'Monthly Plan',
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

        const res = await fetch(`${cfg.url}/rest/v1/subscriptionDetails`, {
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

    if (isFree) {
      if (params.promoCode) {
        await this.markPromoRedeemedGlobally(params.promoCode, params.email);
      }
      await this.syncDeviceSubscriptionFields(params.username, params.email);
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
    grantDays?: number;
  }): Promise<{ syncedToSupabase: boolean }> {
    const now = Date.now();
    const durationMs = params.grantDays && params.grantDays > 0 ? params.grantDays * 24 * 60 * 60 * 1000 : MONTHLY_DURATION_MS;
    const expiresAt = now + durationMs;
    const basePrice = this.remoteConfig.monthlyPriceInr;
    let syncedToSupabase = false;
    let rowId = this.state.supabaseRowId;

    const cfg = this.getSupabaseConfig();
    if (cfg) {
      try {
        if (rowId) {
          const res = await fetch(
            `${cfg.url}/rest/v1/subscriptionDetails?id=eq.${encodeURIComponent(rowId)}`,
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
          const res = await fetch(`${cfg.url}/rest/v1/subscriptionDetails`, {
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
              plan_name: params.grantDays && params.grantDays > 0 ? `Promo Pass (${params.grantDays} Days)` : 'Monthly Plan',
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
    await this.syncDeviceSubscriptionFields(params.username, params.email);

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
      const endpoint = `${cfg.url}/rest/v1/subscriptionDetails?email=eq.${encodeURIComponent(normalized)}&status=eq.active&order=expires_at.desc&limit=1`;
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
