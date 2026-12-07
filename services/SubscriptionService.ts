import { Platform } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { storageService } from '@/utils/StorageService';

export const SUBSCRIPTION_PRICE_INR = 19;
export const SUBSCRIPTION_PAYEE_NAME = 'S Vignesh';
export const SUBSCRIPTION_UPI_ID = 'vigneshsivapragasam28-1@okaxis';

// Fallback only until remote `appConfigurationDetails` row is fetched from Supabase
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
  deviceRegistered?: boolean;
  supabaseRowId?: string;
  promoCode?: string;
  promoBonusTrialMs?: number;
  baseAmountInr: number;
  discountAmountInr: number;
  finalAmountInr: number;
  transactionRef?: string;
  subscribedAt?: number;
  expiresAt?: number;
  isBlocked?: boolean;
}

export type PromoType = 'amount' | 'days';

export interface PromoCodeValidation {
  valid: boolean;
  code: string;
  promoType: PromoType;
  promoValue: number;
  extendDays: number;
  discountAmountInr: number;
  finalAmountInr: number;
  message: string;
}

const FALLBACK_PROMOS: Record<
  string,
  { promoType: PromoType; promoValue: number; discountPercent: number; discountAmountInr: number }
> = {
  USE5DAYS: { promoType: 'days', promoValue: 5, discountPercent: 0, discountAmountInr: 0 },
  WELCOME5: { promoType: 'amount', promoValue: 5, discountPercent: 0, discountAmountInr: 5 },
  MOVIE5: { promoType: 'amount', promoValue: 5, discountPercent: 0, discountAmountInr: 5 },
  BINGE8: { promoType: 'amount', promoValue: 8, discountPercent: 0, discountAmountInr: 8 },
  STREAM10: { promoType: 'amount', promoValue: 10, discountPercent: 0, discountAmountInr: 10 },
  LAUNCH10: { promoType: 'amount', promoValue: 10, discountPercent: 0, discountAmountInr: 10 },
  FESTIVE12: { promoType: 'amount', promoValue: 12, discountPercent: 0, discountAmountInr: 12 },
  VIP15: { promoType: 'amount', promoValue: 15, discountPercent: 0, discountAmountInr: 15 },
  CINE50: { promoType: 'amount', promoValue: 0, discountPercent: 50, discountAmountInr: 0 },
  GOLD50: { promoType: 'amount', promoValue: 0, discountPercent: 50, discountAmountInr: 0 },
  FIRST19: { promoType: 'amount', promoValue: 0, discountPercent: 100, discountAmountInr: 0 },
  FREE100: { promoType: 'amount', promoValue: 0, discountPercent: 100, discountAmountInr: 0 },
  TRYFREE: { promoType: 'amount', promoValue: 0, discountPercent: 100, discountAmountInr: 0 },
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
              parsedState.trialStartedAt + this.remoteConfig.trialDurationMinutes * 60 * 1000 + (parsedState.promoBonusTrialMs || 0);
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
            this.state.trialStartedAt + nextCfg.trialDurationMinutes * 60 * 1000 + (this.state.promoBonusTrialMs || 0);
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
      if (!Array.isArray(rows) || !rows[0]) return;

      const row = rows[0];
      const remoteBlocked = Boolean(row.is_blocked);
      const remoteSubscribed = Boolean(row.is_subscribed);
      const remoteTrialEnds = row.trial_ends_at ? new Date(row.trial_ends_at).getTime() : 0;
      const nextTrialEnds =
        !isNaN(remoteTrialEnds) && remoteTrialEnds > this.state.trialEndsAt
          ? remoteTrialEnds
          : this.state.trialEndsAt;

      const nowMs = Date.now();
      const shouldActivate = remoteSubscribed && !this.isSubscribedActive();
      const shouldDeactivate = !remoteSubscribed && this.state.status === 'active';

      if (
        remoteBlocked !== Boolean(this.state.isBlocked) ||
        nextTrialEnds !== this.state.trialEndsAt ||
        shouldActivate ||
        shouldDeactivate
      ) {
        this.saveState({
          ...this.state,
          isBlocked: remoteBlocked,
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
  private getAndroidDeviceMetadata(): {
    osVersion: string;
    deviceModel: string;
    appVersion: string;
  } {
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
    return { osVersion, deviceModel, appVersion };
  }

  /**
   * Returns whether first-time Android device registration has been completed.
   */
  public isDeviceRegistered(): boolean {
    if (Platform.OS !== 'android') return true;
    return Boolean(this.state.deviceRegistered || (this.state.username && this.state.email));
  }

  /**
   * First-time Android device registration (no payment required).
   * Saves username and email to Supabase `deviceDetails` and local state.
   */
  public async registerDeviceWithUser(
    username: string,
    email: string
  ): Promise<{ ok: boolean; error?: string }> {
    const cleanUsername = username.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanUsername || cleanUsername.length < 2) {
      return { ok: false, error: 'Please enter a valid username (at least 2 characters).' };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, error: 'Please enter a valid email address.' };
    }

    await this.ensureInitialized();
    const cfg = this.getSupabaseConfig();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const deviceId = this.state.deviceId;
    const { osVersion, deviceModel, appVersion } = this.getAndroidDeviceMetadata();

    if (cfg && Platform.OS === 'android') {
      try {
        const checkRes = await fetch(
          `${cfg.url}/rest/v1/deviceDetails?device_id=eq.${encodeURIComponent(deviceId)}&select=device_id,open_count,is_blocked,is_subscribed,trial_ends_at`,
          {
            headers: {
              apikey: cfg.anonKey,
              Authorization: `Bearer ${cfg.anonKey}`,
              Accept: 'application/json',
            },
          }
        );

        if (!checkRes.ok) {
          return { ok: false, error: `Server returned ${checkRes.status}. Please try again.` };
        }

        let existingRows = await checkRes.json();
        let targetDeviceId = deviceId;

        // If not found by device_id (e.g. after app reinstall / cleared data), match by email to update existing record
        if (!Array.isArray(existingRows) || existingRows.length === 0) {
          const emailCheckRes = await fetch(
            `${cfg.url}/rest/v1/deviceDetails?email=eq.${encodeURIComponent(cleanEmail)}&select=device_id,open_count,is_blocked,is_subscribed,trial_ends_at&limit=1`,
            {
              headers: {
                apikey: cfg.anonKey,
                Authorization: `Bearer ${cfg.anonKey}`,
                Accept: 'application/json',
              },
            }
          );
          if (emailCheckRes.ok) {
            const emailRows = await emailCheckRes.json();
            if (Array.isArray(emailRows) && emailRows.length > 0) {
              existingRows = emailRows;
              targetDeviceId = emailRows[0].device_id;
            }
          }
        }

        if (Array.isArray(existingRows) && existingRows.length > 0) {
          const matchedRow = existingRows[0];
          const remoteBlocked = Boolean(matchedRow.is_blocked);
          const remoteSubscribed = Boolean(matchedRow.is_subscribed);
          const remoteTrialEnds = matchedRow.trial_ends_at ? new Date(matchedRow.trial_ends_at).getTime() : 0;
          const nextTrialEnds =
            !isNaN(remoteTrialEnds) && remoteTrialEnds > 0 ? remoteTrialEnds : this.state.trialEndsAt;

          if (
            targetDeviceId !== this.state.deviceId ||
            remoteBlocked !== Boolean(this.state.isBlocked) ||
            nextTrialEnds !== this.state.trialEndsAt ||
            (remoteSubscribed && !this.isSubscribedActive())
          ) {
            this.saveState({
              ...this.state,
              deviceId: targetDeviceId,
              isBlocked: remoteBlocked,
              trialEndsAt: nextTrialEnds,
              ...(remoteSubscribed
                ? {
                    status: 'active' as SubscriptionStatus,
                    subscribedAt: this.state.subscribedAt || nowMs,
                    expiresAt: this.state.expiresAt || nowMs + MONTHLY_DURATION_MS,
                  }
                : {}),
            });
          }

          const patchRes = await fetch(
            `${cfg.url}/rest/v1/deviceDetails?device_id=eq.${encodeURIComponent(targetDeviceId)}`,
            {
              method: 'PATCH',
              headers: {
                apikey: cfg.anonKey,
                Authorization: `Bearer ${cfg.anonKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                username: cleanUsername,
                email: cleanEmail,
                os_version: osVersion,
                device_model: deviceModel,
                app_version: appVersion,
                last_opened_at: nowIso,
              }),
            }
          );
          if (!patchRes.ok) {
            return { ok: false, error: `Registration failed (${patchRes.status}). Please try again.` };
          }
        } else {
          const freshTrialStart = this.isSubscribedActive() ? this.state.trialStartedAt : nowMs;
          const freshTrialEnd = this.isSubscribedActive()
            ? this.state.trialEndsAt
            : nowMs + this.remoteConfig.trialDurationMinutes * 60 * 1000;

          if (!this.isSubscribedActive()) {
            this.saveState({
              ...this.state,
              status: 'trial',
              trialStartedAt: freshTrialStart,
              trialEndsAt: freshTrialEnd,
            });
          }

          const postRes = await fetch(`${cfg.url}/rest/v1/deviceDetails`, {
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
              username: cleanUsername,
              email: cleanEmail,
              is_subscribed: false,
              trial_started_at: new Date(freshTrialStart).toISOString(),
              trial_ends_at: new Date(freshTrialEnd).toISOString(),
              first_opened_at: nowIso,
              last_opened_at: nowIso,
              open_count: 1,
            }),
          });
          if (!postRes.ok) {
            return { ok: false, error: `Registration failed (${postRes.status}). Please try again.` };
          }
        }
      } catch (e: any) {
        console.warn('[SubscriptionService] registerDeviceWithUser failed:', e);
        return {
          ok: false,
          error: 'Could not connect to server. Please check your internet connection and try again.',
        };
      }
    }

    const nextState: LocalSubscriptionState = {
      ...this.state,
      username: cleanUsername,
      email: cleanEmail,
      deviceRegistered: true,
    };
    this.saveState(nextState);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(nextState)).catch(() => {});

    return { ok: true };
  }

  public async registerOrTouchDeviceLaunch(): Promise<void> {
    if (Platform.OS !== 'android') return;

    const nowMs = Date.now();
    if (nowMs - this.lastDeviceTouchAt < 5000) return;
    this.lastDeviceTouchAt = nowMs;

    await this.ensureInitialized();
    // Do not silently register the device before the user completes the registration wizard
    if (!this.isDeviceRegistered()) return;

    const cfg = this.getSupabaseConfig();
    if (!cfg) return;

    const deviceId = this.state.deviceId;
    const nowIso = new Date(nowMs).toISOString();
    const { osVersion, deviceModel, appVersion } = this.getAndroidDeviceMetadata();

    try {
      const checkRes = await fetch(
        `${cfg.url}/rest/v1/deviceDetails?device_id=eq.${encodeURIComponent(deviceId)}&select=device_id,open_count,is_blocked,is_subscribed,trial_ends_at`,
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
        const remoteSubscribed = Boolean(row.is_subscribed);
        const remoteTrialEnds = row.trial_ends_at ? new Date(row.trial_ends_at).getTime() : 0;
        const nextTrialEnds =
          !isNaN(remoteTrialEnds) && remoteTrialEnds > this.state.trialEndsAt
            ? remoteTrialEnds
            : this.state.trialEndsAt;
        const shouldActivate = remoteSubscribed && !this.isSubscribedActive();

        if (
          remoteBlocked !== Boolean(this.state.isBlocked) ||
          nextTrialEnds !== this.state.trialEndsAt ||
          shouldActivate
        ) {
          this.saveState({
            ...this.state,
            isBlocked: remoteBlocked,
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
              trial_ends_at: new Date(this.state.trialEndsAt).toISOString(),
            }),
          }
        );
      } else {
        // Device row was cleared from Supabase: reset local registration so the wizard shows again
        const resetState: LocalSubscriptionState = {
          ...this.state,
          deviceRegistered: false,
          username: undefined,
          email: undefined,
        };
        this.saveState(resetState);
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(resetState)).catch(() => {});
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
            parsed.trialStartedAt + this.remoteConfig.trialDurationMinutes * 60 * 1000 + (parsed.promoBonusTrialMs || 0);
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

  public isBlocked(): boolean {
    if (Platform.OS === 'ios') return false;
    return Boolean(this.state.isBlocked);
  }

  public hasAccess(): boolean {
    if (this.state.isBlocked) return false;
    return this.isSubscribedActive() || this.isTrialActive();
  }

  public getTrialRemainingMs(): number {
    return Math.max(0, this.state.trialEndsAt - Date.now());
  }

  private formatRemainingDuration(ms: number): string {
    const totalMinutes = Math.ceil(ms / 60000);
    const days = Math.floor(totalMinutes / (60 * 24));
    const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
    const mins = totalMinutes % 60;
    return `${days}d ${hours}h ${mins}m`;
  }

  public getSubscriptionRemainingLabel(): string {
    if (this.isSubscribedActive() && this.state.expiresAt) {
      const ms = Math.max(0, this.state.expiresAt - Date.now());
      return `${this.formatRemainingDuration(ms)} left`;
    }
    const trialMs = this.getTrialRemainingMs();
    if (trialMs <= 0) return `Expired • ₹${this.remoteConfig.monthlyPriceInr}/mo`;
    return `Trial: ${this.formatRemainingDuration(trialMs)} left`;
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

    const fail = (message: string, c = code): PromoCodeValidation => ({
      valid: false,
      code: c,
      promoType: 'amount',
      promoValue: 0,
      extendDays: 0,
      discountAmountInr: 0,
      finalAmountInr: basePrice,
      message,
    });

    if (!code) {
      return fail('Enter a promo code.', '');
    }

    if (this.getLocallyUsedPromos().includes(code)) {
      return fail('This promo code has already been used.');
    }

    const computeAmount = (discountPercent: number, discountFlat: number): PromoCodeValidation => {
      const pctDiscount = (basePrice * Math.max(0, Math.min(100, discountPercent))) / 100;
      const discount = Math.min(basePrice, Math.max(pctDiscount, discountFlat));
      const finalAmt = Math.max(0, Number((basePrice - discount).toFixed(2)));
      return {
        valid: true,
        code,
        promoType: 'amount',
        promoValue: Number(discount.toFixed(2)),
        extendDays: 0,
        discountAmountInr: Number(discount.toFixed(2)),
        finalAmountInr: finalAmt,
        message:
          finalAmt === 0
            ? `Promo ${code} applied! 100% off — instant activation.`
            : `Promo ${code} applied! ₹${discount.toFixed(0)} off (Pay ₹${finalAmt}).`,
      };
    };

    const computeDays = (daysRaw: number): PromoCodeValidation => {
      const days = Math.max(1, Math.floor(daysRaw));
      return {
        valid: true,
        code,
        promoType: 'days',
        promoValue: days,
        extendDays: days,
        discountAmountInr: 0,
        finalAmountInr: basePrice,
        message: `Promo ${code} applied! +${days} day${days > 1 ? 's' : ''} free trial unlocked.`,
      };
    };

    const cfg = this.getSupabaseConfig();
    if (cfg) {
      try {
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
            return fail('Invalid promo code.');
          }
          const row = rows[0];
          if (
            !row.active ||
            (row.max_uses != null && Number(row.used_count || 0) >= Number(row.max_uses)) ||
            row.redeemed_by_device_id
          ) {
            return fail('This promo code has already been redeemed on another device.');
          }
          if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
            return fail('This promo code has expired.');
          }

          const rowType = String(row.promo_type || 'amount').trim().toLowerCase();
          const rowVal = Number(row.promo_value ?? 0);

          if (rowType === 'days') {
            return computeDays(rowVal);
          }

          const flatDiscount = rowVal > 0 ? rowVal : Number(row.discount_amount_inr || 0);
          return computeAmount(Number(row.discount_percent || 0), flatDiscount);
        }
      } catch (e) {
        console.warn('[SubscriptionService] Supabase promo lookup failed, checking fallback:', e);
      }
    }

    const fb = FALLBACK_PROMOS[code];
    if (fb) {
      if (fb.promoType === 'days') {
        return computeDays(fb.promoValue);
      }
      return computeAmount(fb.discountPercent, fb.discountAmountInr);
    }

    return fail('Invalid or expired promo code.');
  }

  /**
   * Apply a 'days' promo code to extend the device's free trial by N days.
   */
  public async applyDaysPromoCode(
    rawCode: string,
    days: number
  ): Promise<{ ok: boolean; newTrialEndsAt: number; message: string }> {
    const code = rawCode.trim().toUpperCase();
    const cleanDays = Math.max(1, Math.floor(days));
    const bonusMs = cleanDays * 24 * 60 * 60 * 1000;

    await this.ensureInitialized();

    const baseEnd = Math.max(Date.now(), this.state.trialEndsAt);
    const newTrialEndsAt = baseEnd + bonusMs;
    const nextBonusMs = Math.max(
      (this.state.promoBonusTrialMs || 0) + bonusMs,
      newTrialEndsAt - (this.state.trialStartedAt + this.remoteConfig.trialDurationMinutes * 60 * 1000)
    );

    const nextState: LocalSubscriptionState = {
      ...this.state,
      status: this.isSubscribedActive() ? this.state.status : 'trial',
      trialEndsAt: newTrialEndsAt,
      promoBonusTrialMs: nextBonusMs,
      promoCode: code,
    };
    this.saveState(nextState);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(nextState)).catch(() => {});

    await this.markPromoRedeemedGlobally(code, this.state.email || '');

    const cfg = this.getSupabaseConfig();
    if (cfg && Platform.OS === 'android') {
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
              trial_ends_at: new Date(newTrialEndsAt).toISOString(),
              last_opened_at: new Date().toISOString(),
            }),
          }
        );
      } catch {}
    }

    return {
      ok: true,
      newTrialEndsAt,
      message: `Extended your free trial by ${cleanDays} day${cleanDays > 1 ? 's' : ''}!`,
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
  promoBonusTrialMs?: number;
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
  promoBonusTrialMs?: number;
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
