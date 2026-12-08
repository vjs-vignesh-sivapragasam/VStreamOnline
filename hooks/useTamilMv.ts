import { MagnetParser } from '@/utils/MagnetParser';
import { StorageKeys, storageService } from '@/utils/StorageService';
import { tmdbService } from '@/services/TmdbService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState, useCallback } from 'react';

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

// ─── Base URL & Constants ─────────────────────────────────────────────────────

export const DEFAULT_TAMILMV_BASE_URL = 'https://www.1tamilmv.fr';

export const KNOWN_TAMILMV_MIRRORS = [
  'https://www.1tamilmv.fr',
  'https://www.1tamilmv.ceo',
  'https://www.1tamilmv.solar',
  'https://www.1tamilmv.insure',
  'https://www.1tamilmv.run',
  'https://www.1tamilmv.io',
  'https://www.1tamilmv.to',
  'https://www.1tamilmv.click',
  'https://www.1tamilmv.cloud',
];

const STALE_OR_DEAD_DOMAINS = new Set([
  'https://www.1tamilmv.io',
  'https://1tamilmv.io',
  'https://www.1tamilmv.click',
  'https://1tamilmv.click',
  'https://www.1tamilmv.cloud',
  'https://1tamilmv.cloud',
  'https://www.1tamilmv.vip',
  'https://1tamilmv.vip',
  'https://www.1tamilmv.me',
  'https://1tamilmv.me',
  'https://www.1tamilmv.pro',
  'https://1tamilmv.pro',
  'https://www.1tamilmv.life',
  'https://1tamilmv.life',
  'https://www.1tamilmv.com',
  'https://1tamilmv.com',
  'https://www.1tamilmv.rocks',
  'https://1tamilmv.rocks',
  'https://www.1tamilmv.capital',
  'https://1tamilmv.capital',
  'https://www.1tamilmv.pm',
  'https://1tamilmv.pm',
  'https://www.1tamilmv.yt',
  'https://1tamilmv.yt',
  'https://www.1tamilmv.mx',
  'https://1tamilmv.mx',
  'https://www.1tamilmv.live',
  'https://1tamilmv.live',
  'https://www.1tamilmv.tf',
  'https://1tamilmv.tf',
  'https://www.1tamilmv.style',
  'https://1tamilmv.style',
  'https://www.1tamilmv.cards',
  'https://1tamilmv.cards',
  'https://www.1tamilmv.pizza',
  'https://1tamilmv.pizza',
  'https://www.1tamilmv.fi',
  'https://1tamilmv.fi',
]);

/**
 * Normalizes user-input or scraped TamilMV URLs:
 * 1. Automatically upgrades http:// to https:// (Indian ISPs intercept port 80 cleartext HTTP with High Court deny pages).
 * 2. Adds https:// if protocol is missing.
 * 3. Prepends www. for canonical 1tamilmv hostnames (e.g. 1tamilmv.io -> www.1tamilmv.io) to avoid SSL SNI issues.
 * 4. Trims trailing slashes.
 */
export function normalizeTamilMvUrl(inputUrl?: string | null): string {
  if (!inputUrl || !inputUrl.trim()) return DEFAULT_TAMILMV_BASE_URL;
  let clean = inputUrl.trim().replace(/\/+$/, '');

  // Add protocol if missing
  if (!/^https?:\/\//i.test(clean)) {
    clean = `https://${clean}`;
  }

  // Force upgrade http:// to https:// to bypass Indian ISP port 80 HTTP interception
  if (clean.toLowerCase().startsWith('http://')) {
    clean = 'https://' + clean.slice(7);
  }

  try {
    const parsed = new URL(clean);
    let host = parsed.hostname.toLowerCase();
    if (host.includes('tamilmv') && !host.startsWith('www.')) {
      host = `www.${host}`;
    }
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    return `${parsed.protocol}//${host}${path}`;
  } catch {
    return clean;
  }
}

/**
 * Checks whether an HTML response is an Indian ISP interception / High Court block page.
 */
export function isIspCourtBlock(html: string): boolean {
  if (!html || typeof html !== 'string') return false;
  const lower = html.toLowerCase();
  return (
    lower.includes('court.html') ||
    lower.includes('deny/court') ||
    lower.includes('49.44.18.34') ||
    lower.includes('department of telecom') ||
    lower.includes('high court') ||
    lower.includes('blocked as per instructions') ||
    lower.includes('prohibited under the directions') ||
    lower.includes('webadmin/deny') ||
    (lower.includes('<iframe') && lower.includes('/deny/'))
  );
}

function isUsableDomain(url?: string | null): boolean {
  if (!url || !url.trim()) return false;
  const clean = normalizeTamilMvUrl(url).toLowerCase();
  return !STALE_OR_DEAD_DOMAINS.has(clean);
}

type BaseUrlListener = (newUrl: string) => void;
const baseUrlListeners = new Set<BaseUrlListener>();

export function subscribeTamilMVBaseUrl(listener: BaseUrlListener): () => void {
  baseUrlListeners.add(listener);
  return () => {
    baseUrlListeners.delete(listener);
  };
}

function notifyBaseUrlChanged(newUrl: string): void {
  baseUrlListeners.forEach(listener => {
    try {
      listener(newUrl);
    } catch (err) {
      console.error('Error in base URL listener:', err);
    }
  });
}

// In-memory cache for fast synchronous access
let cachedTamilMVBaseUrl: string = DEFAULT_TAMILMV_BASE_URL;

// 1. Initial attempt from synchronous storage (if available)
try {
  const customUrl = storageService.getItem(StorageKeys.TAMILMV_BASE_URL_KEY);
  if (isUsableDomain(customUrl)) {
    cachedTamilMVBaseUrl = normalizeTamilMvUrl(customUrl);
  } else {
    cachedTamilMVBaseUrl = DEFAULT_TAMILMV_BASE_URL;
    try {
      storageService.setItem(StorageKeys.TAMILMV_BASE_URL_KEY, DEFAULT_TAMILMV_BASE_URL);
    } catch {}
  }
} catch (e) {
  console.warn('Failed to read TamilMV base URL from storageService', e);
}

// 2. Hydrate from AsyncStorage immediately so domain persists across app reloads/restarts
AsyncStorage.getItem(StorageKeys.TAMILMV_BASE_URL_KEY)
  .then(storedUrl => {
    if (isUsableDomain(storedUrl)) {
      const sanitized = normalizeTamilMvUrl(storedUrl);
      if (sanitized !== cachedTamilMVBaseUrl) {
        cachedTamilMVBaseUrl = sanitized;
        try {
          storageService.setItem(StorageKeys.TAMILMV_BASE_URL_KEY, sanitized);
        } catch {}
        notifyBaseUrlChanged(sanitized);
      }
    } else {
      cachedTamilMVBaseUrl = DEFAULT_TAMILMV_BASE_URL;
      try {
        storageService.setItem(StorageKeys.TAMILMV_BASE_URL_KEY, DEFAULT_TAMILMV_BASE_URL);
      } catch {}
      AsyncStorage.setItem(StorageKeys.TAMILMV_BASE_URL_KEY, DEFAULT_TAMILMV_BASE_URL).catch(() => {});
      notifyBaseUrlChanged(DEFAULT_TAMILMV_BASE_URL);
    }
  })
  .catch(err => {
    console.warn('[useTamilMv] Failed to load TamilMV domain from AsyncStorage:', err);
  });

export function getTamilMVBaseUrl(): string {
  if (cachedTamilMVBaseUrl && cachedTamilMVBaseUrl !== DEFAULT_TAMILMV_BASE_URL) {
    return normalizeTamilMvUrl(cachedTamilMVBaseUrl);
  }
  try {
    const customUrl = storageService.getItem(StorageKeys.TAMILMV_BASE_URL_KEY);
    if (customUrl && customUrl.trim()) {
      cachedTamilMVBaseUrl = normalizeTamilMvUrl(customUrl);
      return cachedTamilMVBaseUrl;
    }
  } catch (e) {
    console.warn('Failed to read TamilMV base URL from storage', e);
  }
  return cachedTamilMVBaseUrl || DEFAULT_TAMILMV_BASE_URL;
}

export async function getTamilMVBaseUrlAsync(): Promise<string> {
  try {
    const stored = await AsyncStorage.getItem(StorageKeys.TAMILMV_BASE_URL_KEY);
    if (stored && stored.trim()) {
      const sanitized = normalizeTamilMvUrl(stored);
      cachedTamilMVBaseUrl = sanitized;
      return sanitized;
    }
  } catch (e) {
    console.warn('[useTamilMv] Failed to read TamilMV base URL from AsyncStorage', e);
  }
  return getTamilMVBaseUrl();
}

export async function setTamilMVBaseUrl(
  url: string,
  clearCache: boolean = false,
  notify: boolean = true
): Promise<void> {
  const sanitized = normalizeTamilMvUrl(url);
  cachedTamilMVBaseUrl = sanitized;

  try {
    storageService.setItem(StorageKeys.TAMILMV_BASE_URL_KEY, sanitized);
  } catch (e) {
    console.warn('Failed to save TamilMV base URL to storageService', e);
  }

  try {
    await AsyncStorage.setItem(StorageKeys.TAMILMV_BASE_URL_KEY, sanitized);
  } catch (e) {
    console.warn('Failed to save TamilMV base URL to AsyncStorage', e);
  }

  if (clearCache) {
    clearAllRssCache();
  }
  if (notify) {
    notifyBaseUrlChanged(sanitized);
  }
}

export async function resetTamilMVBaseUrl(): Promise<void> {
  cachedTamilMVBaseUrl = DEFAULT_TAMILMV_BASE_URL;
  try {
    storageService.removeItem(StorageKeys.TAMILMV_BASE_URL_KEY);
  } catch { }
  try {
    await AsyncStorage.removeItem(StorageKeys.TAMILMV_BASE_URL_KEY);
  } catch { }
  clearAllRssCache();
  notifyBaseUrlChanged(DEFAULT_TAMILMV_BASE_URL);
}

export function clearAllRssCache(): void {
  (Object.keys(FORUM_IDS) as Language[]).forEach(lang => {
    (Object.keys(FORUM_IDS[lang] || {}) as Category[]).forEach(cat => {
      deleteCache(getCacheKey(lang, cat));
    });
  });
}

export function useTamilMVBaseUrl(): string {
  const [url, setUrl] = useState<string>(() => getTamilMVBaseUrl());
  useEffect(() => {
    getTamilMVBaseUrlAsync().then(u => {
      if (u) setUrl(u);
    });
    return subscribeTamilMVBaseUrl(newUrl => setUrl(newUrl));
  }, []);
  return url;
}

const tamilMVEnabledListeners = new Set<(enabled: boolean) => void>();

export function isTamilMVEnabled(): boolean {
  try {
    const stored = storageService.getBoolean(StorageKeys.TAMILMV_ENABLED_KEY);
    return stored !== false;
  } catch {
    return true;
  }
}

export function setTamilMVEnabled(enabled: boolean): void {
  try {
    storageService.setBoolean(StorageKeys.TAMILMV_ENABLED_KEY, enabled);
  } catch {}
  tamilMVEnabledListeners.forEach(fn => {
    try { fn(enabled); } catch {}
  });
}

export function subscribeTamilMVEnabled(listener: (enabled: boolean) => void): () => void {
  tamilMVEnabledListeners.add(listener);
  return () => { tamilMVEnabledListeners.delete(listener); };
}

export function useTamilMVEnabled(): boolean {
  const [enabled, setEnabled] = useState<boolean>(() => isTamilMVEnabled());
  useEffect(() => {
    return subscribeTamilMVEnabled(setEnabled);
  }, []);
  return enabled;
}

// ─── Ping & Health Check ──────────────────────────────────────────────────────

export interface PingResult {
  success: boolean;
  latencyMs: number;
  httpStatus?: number;
  rssWorking: boolean;
  message: string;
  error?: string;
  isIspBlocked?: boolean;
}

export async function pingTamilMV(targetUrl?: string): Promise<PingResult> {
  const rawUrl = targetUrl || getTamilMVBaseUrl();
  const baseUrl = normalizeTamilMvUrl(rawUrl);

  if (!baseUrl) {
    return {
      success: false,
      latencyMs: 0,
      rssWorking: false,
      message: 'Base URL cannot be empty',
    };
  }

  try {
    const parsed = new URL(baseUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return {
        success: false,
        latencyMs: 0,
        rssWorking: false,
        message: 'URL must start with http:// or https://',
      };
    }
  } catch {
    return {
      success: false,
      latencyMs: 0,
      rssWorking: false,
      message: 'Invalid URL format',
    };
  }

  const startTime = Date.now();
  const testFeedUrl = `${baseUrl}/index.php?/forums/forum/11-web-hd-itunes-hd-bluray/all.xml`;

  let feedRes: Response | null = null;
  let feedText = '';
  let lastErr: any = null;

  // Try up to 2 attempts with backoff to handle transient ISP DPI TCP resets (ECONNRESET)
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6500);

    try {
      feedRes = await fetch(testFeedUrl, {
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept': 'application/rss+xml, application/xml, text/xml, */*',
          'Cache-Control': 'no-cache',
          'Range': 'bytes=0-8192', // Fast head/start check to avoid downloading entire 450KB feed
        },
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (feedRes) {
        feedText = await feedRes.text();
        break;
      }
    } catch (err: any) {
      clearTimeout(timeoutId);
      lastErr = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }

  const latencyMs = Date.now() - startTime;

  if (feedRes && (feedRes.ok || feedRes.status === 206)) {
    if (isIspCourtBlock(feedText)) {
      return {
        success: false,
        latencyMs,
        httpStatus: feedRes.status,
        rssWorking: false,
        isIspBlocked: true,
        message: 'ISP Blocked: Access intercepted by ISP (DoT / High Court order). Please select an active mirror (.solar, .fi) below.',
      };
    }

    const hasRss =
      feedText.includes('<rss') || feedText.includes('<channel') || feedText.includes('<feed');
    if (hasRss) {
      return {
        success: true,
        latencyMs,
        httpStatus: feedRes.status,
        rssWorking: true,
        message: `Connected (${latencyMs}ms) • RSS feed verified`,
      };
    }
  }

  if (feedRes && (feedRes.status === 403 || feedRes.status === 503)) {
    return {
      success: false,
      latencyMs,
      httpStatus: feedRes.status,
      rssWorking: false,
      message: `HTTP ${feedRes.status} • Cloudflare / bot protection active`,
    };
  }

  return await pingFallbackRoot(baseUrl, latencyMs, feedRes?.status, lastErr);
}

async function pingFallbackRoot(
  baseUrl: string,
  elapsedMs: number,
  feedStatus?: number,
  originalError?: any
): Promise<PingResult> {
  const rootStart = Date.now();
  let rootRes: Response | null = null;
  let rootText = '';
  let rootErr: any = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    const rootController = new AbortController();
    const rootTimeout = setTimeout(() => rootController.abort(), 5000);

    try {
      rootRes = await fetch(baseUrl, {
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        signal: rootController.signal,
      });

      clearTimeout(rootTimeout);

      if (rootRes) {
        rootText = await rootRes.text();
        break;
      }
    } catch (e: any) {
      clearTimeout(rootTimeout);
      rootErr = e;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }

  const totalLatency = elapsedMs + (Date.now() - rootStart);

  if (rootRes && (rootRes.ok || (rootRes.status >= 200 && rootRes.status < 400))) {
    if (isIspCourtBlock(rootText)) {
      return {
        success: false,
        latencyMs: totalLatency,
        httpStatus: rootRes.status,
        rssWorking: false,
        isIspBlocked: true,
        message: 'ISP Blocked: Access intercepted by ISP (DoT / High Court order). Please select an active mirror (.solar, .fi) below.',
      };
    }

    const isTamilMv =
      (rootText.includes('TamilMV') || rootText.includes('1TamilMV')) &&
      (rootText.includes('ipsLayout') ||
        rootText.includes('forum') ||
        rootText.includes('topic') ||
        rootText.includes('RECENTLY ADDED'));

    const isParked =
      rootText.includes('/lander') ||
      rootText.includes('domain is for sale') ||
      rootText.includes('GoDaddy') ||
      rootText.includes('parking');

    if (isTamilMv && !isParked) {
      return {
        success: true,
        latencyMs: totalLatency,
        httpStatus: rootRes.status,
        rssWorking: true,
        message: `Connected (${totalLatency}ms) • Web portal active`,
      };
    }

    return {
      success: true,
      latencyMs: totalLatency,
      httpStatus: rootRes.status,
      rssWorking: false,
      message: `Domain reachable (${totalLatency}ms), but content is invalid or parked.`,
    };
  }

  const errObj = originalError || rootErr;
  const isReset =
    errObj?.message?.includes('ECONNRESET') ||
    errObj?.cause?.code === 'ECONNRESET' ||
    errObj?.code === 'ECONNRESET';
  const isTimeout =
    errObj?.name === 'AbortError' ||
    errObj?.message?.toLowerCase().includes('timeout') ||
    errObj?.message?.toLowerCase().includes('aborted');

  let errorMsg = `Unreachable (${errObj?.message || 'Network error'})`;
  if (isReset) {
    errorMsg = 'Connection reset by ISP (DPI middlebox). Please select an alternative mirror (.solar, .fi) below.';
  } else if (isTimeout) {
    errorMsg = `Connection timed out (${totalLatency}ms). ISP may be throttling or blocking this domain.`;
  }

  return {
    success: false,
    latencyMs: totalLatency,
    rssWorking: false,
    isIspBlocked: isReset,
    message: errorMsg,
    error: errObj?.message,
  };
}

let isAutoDiscovering = false;

/**
 * Searches Google, Bing, DuckDuckGo in the background to harvest live TamilMV domains.
 */
export async function searchGoogleForTamilMVDomains(): Promise<string[]> {
  const found = new Set<string>();

  const searchUrls = [
    'https://www.google.com/search?q=TamilMV&hl=en',
    'https://www.google.com/search?q=1TamilMV+official+proxy&hl=en',
    'https://www.bing.com/search?q=1TamilMV+proxy+domain&setlang=en',
    'https://html.duckduckgo.com/html/?q=1TamilMV',
  ];

  await Promise.allSettled(
    searchUrls.map(async (url) => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 7000);
        const res = await fetch(url, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        const html = await res.text();

        // 1. Extract from redirect params (e.g. google url?q= or duckduckgo uddg=)
        const paramMatches = html.match(/(?:url\?q=|uddg=)(https?%3A%2F%2F[^&"'\s<>]+)/gi) || [];
        for (const m of paramMatches) {
          try {
            const raw = m.replace(/^(?:url\?q=|uddg=)/i, '');
            const decoded = decodeURIComponent(raw);
            const u = new URL(decoded);
            if (/tamilmv/i.test(u.hostname)) {
              found.add(normalizeTamilMvUrl(u.origin));
            }
          } catch {}
        }

        // 2. Direct domains in href or text
        const domainMatches = html.match(/https?:\/\/(?:www\.)?(?:[a-zA-Z0-9-]+\.)?1?tamilmv\.[a-z]{2,10}/gi) || [];
        for (const m of domainMatches) {
          try {
            const u = new URL(m);
            found.add(normalizeTamilMvUrl(u.origin));
          } catch {}
        }

        // 3. Naked domains mentioned in text
        const nakedMatches = html.match(/\b(?:www\.)?1?tamilmv\.[a-z]{2,10}\b/gi) || [];
        for (const m of nakedMatches) {
          const lower = m.toLowerCase();
          const host = lower.startsWith('www.') ? lower : `www.${lower}`;
          found.add(`https://${host}`);
        }
      } catch {
        // Silently continue to next search engine
      }
    })
  );

  return Array.from(found);
}

/**
 * Probes official proxy redirectors to capture dynamic 301/302 redirects to current domain.
 */
export async function probeRedirectTargets(): Promise<string[]> {
  const probes = [
    'https://www.1tamilmv.solar',
    'https://www.1tamilmv.cards',
    'https://www.1tamilmv.pizza',
    'https://www.1tamilmv.fi',
    'https://www.1tamilmv.live',
    'https://www.1tamilmv.art',
    'https://www.1tamilmv.cloud',
    'https://www.1tamilmv.me',
  ];

  const targets = new Set<string>();
  await Promise.allSettled(
    probes.map(async (url) => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);
        const res = await fetch(url, {
          method: 'GET',
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Connection': 'close',
          },
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (res.url) {
          try {
            const parsed = new URL(res.url);
            if (/tamilmv/i.test(parsed.hostname)) {
              targets.add(normalizeTamilMvUrl(parsed.origin));
            }
          } catch {}
        }
      } catch {}
    })
  );

  return Array.from(targets);
}

/**
 * Verifies that a domain is live, reachable, and contains real TamilMV forum/RSS content (not parked).
 */
export async function verifyTamilMVDomain(domainUrl: string): Promise<boolean> {
  const normalized = normalizeTamilMvUrl(domainUrl);

  // 1. Quick ping check
  try {
    const ping = await pingTamilMV(normalized);
    if (ping.success && ping.rssWorking && !ping.isIspBlocked) {
      return true;
    }
  } catch {}

  // 2. Direct forum page probe with retry
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      const testUrl = `${normalized}/index.php?/discover/`;

      const res = await fetch(testUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Connection': 'close',
        },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const html = await res.text();
        if (isIspCourtBlock(html)) return false;

        const isRealTamilMV =
          (html.includes('TamilMV') || html.includes('1TamilMV')) &&
          (html.includes('ipsLayout') || html.includes('forum') || html.includes('topic'));
        const isParked =
          html.includes('/lander') ||
          html.includes('domain is for sale') ||
          html.includes('GoDaddy') ||
          html.includes('parking');

        if (isRealTamilMV && !isParked) {
          return true;
        }
      }
    } catch {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 200));
      }
    }
  }

  return false;
}

/**
 * Searches Google in the background, checks dynamic redirect targets, verifies availability,
 * and automatically updates & persists the base URL configuration.
 */
export async function autoDetectTamilMVDomain(
  onProgress?: (status: string) => void
): Promise<string | null> {
  onProgress?.('Checking fast verified mirrors...');

  // Helper: verify a list of domains in parallel batches of 4
  const findFirstWorkingInBatches = async (domains: string[]): Promise<string | null> => {
    for (let i = 0; i < domains.length; i += 4) {
      const batch = domains.slice(i, i + 4);
      onProgress?.(`Checking: ${batch.join(', ')}...`);
      const results = await Promise.all(
        batch.map(async (domain) => ({
          domain,
          ok: await verifyTamilMVDomain(domain).catch(() => false),
        }))
      );
      const hit = results.find((r) => r.ok);
      if (hit) return hit.domain;
    }
    return null;
  };

  // Step 1: Check known mirrors in parallel (fastest & most reliable)
  const workingMirror = await findFirstWorkingInBatches(KNOWN_TAMILMV_MIRRORS);
  if (workingMirror) {
    onProgress?.(`Configuring base URL with: ${workingMirror}`);
    console.log(`[TamilMV] Auto-detected active working mirror: ${workingMirror}`);
    await setTamilMVBaseUrl(workingMirror);
    return workingMirror;
  }

  onProgress?.('Searching Google & online sources for TamilMV domain...');

  // Step 2: Search online via Google, Bing, DuckDuckGo
  const googleCandidates = await searchGoogleForTamilMVDomains();

  onProgress?.('Checking dynamic mirror resolvers...');
  // Step 3: Probe dynamic redirect resolvers
  const redirectCandidates = await probeRedirectTargets();

  // Step 4: Combine remaining discovered candidates
  const candidatePool = Array.from(
    new Set([
      ...googleCandidates,
      ...redirectCandidates,
    ])
  ).filter((c) => !KNOWN_TAMILMV_MIRRORS.includes(c));

  onProgress?.(`Verifying ${candidatePool.length} domain candidates...`);

  // Step 5: Verify candidates in parallel batches
  const workingCandidate = await findFirstWorkingInBatches(candidatePool);
  if (workingCandidate) {
    onProgress?.(`Configuring base URL with: ${workingCandidate}`);
    console.log(`[TamilMV] Auto-detected active working domain: ${workingCandidate}. Updating configuration.`);
    await setTamilMVBaseUrl(workingCandidate);
    return workingCandidate;
  }

  return null;
}

/**
 * Automatically discovers a working domain and updates the base URL configuration.
 * Called automatically when base URL requests fail or during background checks.
 */
export async function autoDiscoverWorkingDomain(): Promise<string | null> {
  if (isAutoDiscovering) return null;
  isAutoDiscovering = true;
  try {
    return await autoDetectTamilMVDomain();
  } catch (e) {
    console.warn('[TamilMV] Error during domain auto-discovery:', e);
    return null;
  } finally {
    isAutoDiscovering = false;
  }
}

export type Language = 'tamil' | 'english' | 'hindi' | 'telugu' | 'malayalam' | 'kannada';
export type Category = 'predvd' | 'webhd' | 'hdrip' | 'dvd' | 'hdtv' | 'series' | 'multiaudio' | 'recentlyadded';

const FORUM_IDS: Record<Language, Partial<Record<Category, string>>> = {
  tamil: {
    predvd: '10-predvd-dvdscr-cam-tc',
    webhd: '11-web-hd-itunes-hd-bluray',
    multiaudio: '17-hollywood-movies-in-multi-audios',
    series: '19-web-series-tv-shows',
    hdrip: '12-hd-rips-dvd-rips-br-rips',
    dvd: '13-dvd9-dvd5',
    hdtv: '14-hdtv-sdtv-hdtv-rips',
  },
  english: {
    predvd: '46-predvd-dvdscr-cam-tc',
    webhd: '49-web-hd-itunes-hd-bluray',
    hdrip: '50-hd-rips-dvd-rips-br-rips',
  },
  hindi: {
    predvd: '57-predvd-dvdscr-cam-tc',
    webhd: '58-web-hd-itunes-hd-bluray',
    hdrip: '59-hd-rips-dvd-rips-br-rips',
    dvd: '60-dvd9-dvd5',
  },
  telugu: {
    predvd: '23-predvd-dvdscr-cam-tc',
    webhd: '24-web-hd-itunes-hd-bluray',
    hdrip: '25-hd-rips-dvd-rips-br-rips',
    dvd: '26-dvd9-dvd5',
  },
  malayalam: {
    predvd: '35-predvd-dvdscr-cam-tc',
    webhd: '36-web-hd-itunes-hd-bluray',
    hdrip: '37-hd-rips-dvd-rips-br-rips',
    dvd: '38-dvd9-dvd5',
  },
  kannada: {
    predvd: '68-predvd-dvdscr-cam-tc',
    webhd: '69-web-hd-itunes-hd-bluray',
    hdrip: '70-hd-rips-dvd-rips-br-rips',
    dvd: '71-dvd9-dvd5',
  },
};

const CATEGORY_LABELS: Record<Category, string> = {
  predvd: 'HQ PreDVD (HQ Clean)',
  webhd: 'Web HD',
  multiaudio: 'Hollywood Movies in Multi Audios',
  series: 'Web Series & TV Shows',
  hdrip: 'HD Rip',
  dvd: 'DVD9 / DVD5',
  hdtv: 'HD TV',
  recentlyadded: 'Recently Added',
};

const CATEGORY_TYPE: Record<Category, 'movie' | 'series'> = {
  predvd: 'movie',
  webhd: 'movie',
  hdrip: 'movie',
  dvd: 'movie',
  hdtv: 'movie',
  multiaudio: 'movie',
  series: 'series',
  recentlyadded: 'movie',
};

// ─── Types ────────────────────────────────────────────────────────────────────

export interface TorrentItem {
  name: string | null;
  year: string | null;
  language: string;
  groupid: string;
  guid: string;
  poster: string | null;
  title: string;
  magnetUrl: string;
  infoHash: string;
  publishDate: string;
}

export interface GroupedItem {
  name: string | null;
  year: string | null;
  items: TorrentItem[];
}

export interface CatalogSection {
  category: Category;
  label: string;
  type: 'movie' | 'series';
  groups: GroupedItem[];
}

interface CacheEntry {
  data: GroupedItem[];
  timestamp: number;
}

// ─── XML Parsing ──────────────────────────────────────────────────────────────

function getTagContent(xml: string, tagName: string): string {
  const regex = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = xml.match(regex);
  return match ? match[1].trim() : '';
}

function extractCDATA(content: string): string {
  const m = content.match(/<!\[CDATA\[([\s\S]*?)\]\]>/);
  return m ? m[1] : content;
}

function decodeHtml(html: string): string {
  if (!html) return html;
  const entities: Record<string, string> = {
    '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'",
    '&#x2F;': '/', '&#x3D;': '=', '&#39;': "'",
  };
  let decoded = html;
  for (const [entity, char] of Object.entries(entities)) {
    decoded = decoded.replace(new RegExp(entity, 'g'), char);
  }
  decoded = decoded.replace(/&#(\d+);/g, (_m, dec: string) => String.fromCharCode(parseInt(dec, 10)));
  decoded = decoded.replace(/&#x([0-9A-Fa-f]+);/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  return decoded;
}

function extractPoster(description: string): string | null {
  const m = description.match(/<img [^>]*src="([^"]+)"/i);
  return m ? decodeHtml(m[1]) : null;
}

const INVALID_RELEASE_REGEX = /\s(cam|unknown|telesync|dvdsrc|dvdscr|predvdrip|prehd|pre-hdrip|hdts|hdtv|camrip)\s/i;
const LOW_QUALITY_REGEX = /(480p|720p|360p|240p)/i;
const TITLE_YEAR_REGEX = /^([^(]+)\s*\((\d{4})\)/;

function isValidQuality(displayName: string, category: Category): boolean {
  if (!displayName || !displayName.trim()) return false;
  // Allow all resolutions (4K, 1080p, 720p, 480p, HDTV, etc.) without discarding lower or variant qualities
  return true;
}

function extractTitleYear(title: string): { name: string; year: string | null } {
  if (!title || !title.trim()) {
    return { name: 'Unknown Title', year: null };
  }
  // Strip domain prefix e.g. "www.1TamilMV.solar - " or "1TamilMV.capital - "
  const cleaned = title
    .replace(/^(?:https?:\/\/)?(?:www\.)?[^\s-]+\.[a-z]{2,10}\s*[-_:]\s*/i, '')
    .replace(/^www\.[^-]+-\s*/i, '')
    .trim();

  const match = cleaned.match(TITLE_YEAR_REGEX);
  if (match) {
    return { name: match[1].trim(), year: match[2] };
  }
  const squareMatch = cleaned.match(/^([^[]+?)\s*\[(\d{4})\]/);
  if (squareMatch) {
    return { name: squareMatch[1].trim(), year: squareMatch[2] };
  }
  const fallback = cleanTopicTitle(cleaned);
  return {
    name: fallback.name || cleaned.split(/\s*[-–]\s*/)[0].trim() || cleaned,
    year: fallback.year || null,
  };
}

function parseRSSFeed(xmlString: string, language: Language, category: Category): GroupedItem[] {
  const itemMatches = [...xmlString.matchAll(/<item>([\s\S]*?)<\/item>/gi)];
  const grouped: Record<string, GroupedItem> = {};

  for (const match of itemMatches) {
    const itemContent = match[1];
    const description = extractCDATA(getTagContent(itemContent, 'description'));
    const pubDate = getTagContent(itemContent, 'pubDate');
    const guid = getTagContent(itemContent, 'guid');
    const link = extractCDATA(getTagContent(itemContent, 'link')) || guid;
    const poster = extractPoster(description);

    const magnetLinks = MagnetParser.extractMagnetLinks(description);
    if (magnetLinks.length === 0) {
      // If no direct magnet links found in description (e.g. DVD9 / DVD5 posts),
      // create a topic item so it displays on the Home Screen and loads topic magnets upon selection
      const rawTitle = extractCDATA(getTagContent(itemContent, 'title'))
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim();

      if (rawTitle && rawTitle.length >= 3) {
        const { name, year } = cleanTopicTitle(rawTitle);
        const key = `${(name || rawTitle).toLowerCase()}|||${year || ''}`;

        if (!grouped[key]) {
          grouped[key] = { name: name || rawTitle, year, items: [] };
        }

        const topicUrl = link || guid;
        if (!grouped[key].items.some((i) => i.guid === topicUrl)) {
          grouped[key].items.push({
            name: name || rawTitle,
            year,
            language,
            groupid: topicUrl,
            guid: topicUrl,
            poster,
            title: rawTitle,
            magnetUrl: '',
            infoHash: '',
            publishDate: pubDate || new Date().toUTCString(),
          });
        }
      }
      continue;
    }

    magnetLinks.forEach((magnetLink, i) => {
      const displayName = MagnetParser.extractDisplayName(magnetLink);
      if (!displayName || !isValidQuality(displayName, category)) return;

      const { name, year } = extractTitleYear(displayName);
      const key = `${name}|||${year}`;

      if (!grouped[key]) {
        grouped[key] = { name, year, items: [] };
      }

      let infoHash = '';
      try {
        const url = new URL(magnetLink);
        infoHash = url.searchParams.get('xt')?.replace('urn:btih:', '') ?? '';
      } catch { }

      grouped[key].items.push({
        name,
        year,
        language,
        groupid: link || guid,
        guid: `${guid}-magnet-${i}`,
        poster,
        title: displayName,
        magnetUrl: magnetLink,
        infoHash,
        publishDate: pubDate || new Date().toUTCString(),
      });
    });
  }

  return Object.values(grouped).sort((a, b) => {
    const aDate = a.items[0]?.publishDate ?? '';
    const bDate = b.items[0]?.publishDate ?? '';
    return new Date(bDate).getTime() - new Date(aDate).getTime();
  });
}

// ─── Fetch + Cache ────────────────────────────────────────────────────────────

function getRssUrl(language: Language, category: Category, customBaseUrl?: string): string | null {
  const forumId = FORUM_IDS[language]?.[category];
  if (!forumId) return null;
  const baseUrl = customBaseUrl || getTamilMVBaseUrl();
  return `${baseUrl}/index.php?/forums/forum/${forumId}/all.xml`;
}

function getCacheKey(language: Language, category: Category): string {
  return `rss:${language}:${category}`;
}

function readCache(key: string, allowStale: boolean = true): GroupedItem[] | null {
  try {
    const raw = storageService.getItem(key);
    if (!raw) return null;
    const entry: CacheEntry = JSON.parse(raw);
    if (!entry.data || entry.data.length === 0) return null;
    if (!allowStale && Date.now() - entry.timestamp > CACHE_TTL_MS) return null;
    return entry.data;
  } catch {
    return null;
  }
}

async function readCacheAsync(key: string, allowStale: boolean = true): Promise<GroupedItem[] | null> {
  const sync = readCache(key, allowStale);
  if (sync) return sync;
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    const entry: CacheEntry = JSON.parse(raw);
    if (!entry.data || entry.data.length === 0) return null;
    if (!allowStale && Date.now() - entry.timestamp > CACHE_TTL_MS) return null;
    try { storageService.setItem(key, raw); } catch {}
    return entry.data;
  } catch {
    return null;
  }
}

// In-flight request deduplication map
const inFlightFeeds = new Map<string, Promise<GroupedItem[]>>();

function writeCache(key: string, data: GroupedItem[]): void {
  if (!data || data.length === 0) return;
  try {
    const entry: CacheEntry = { data, timestamp: Date.now() };
    storageService.setItem(key, JSON.stringify(entry));
  } catch (e) {
    console.warn('Cache write failed', e);
  }
}

function deleteCache(key: string): void {
  try {
    storageService.removeItem(key);
  } catch { }
}

async function fetchAndParse(language: Language, category: Category): Promise<GroupedItem[]> {
  const cacheKey = getCacheKey(language, category);
  const cached = readCache(cacheKey);
  if (cached) return cached;

  // Deduplicate concurrent requests (e.g. from PosterCarousel + HomeScreen)
  if (inFlightFeeds.has(cacheKey)) {
    return inFlightFeeds.get(cacheKey)!;
  }

  const promise = (async () => {
    const forumId = FORUM_IDS[language]?.[category];
    if (!forumId) return [];

    const currentBase = normalizeTamilMvUrl(getTamilMVBaseUrl());
    const rawMirrors = [
      currentBase,
      ...KNOWN_TAMILMV_MIRRORS.map(normalizeTamilMvUrl),
    ];
    const mirrorsToTry = Array.from(new Set(rawMirrors));

    let lastError: any = null;

    for (const mirror of mirrorsToTry) {
      const rssUrl = `${mirror}/index.php?/forums/forum/${forumId}/all.xml`;

      let response: Response | null = null;
      let xml = '';

      for (let attempt = 0; attempt < 2; attempt++) {
        const timeoutMs = attempt === 0 ? 4000 : 5000;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        try {
          response = await fetch(rssUrl, {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
              'Accept': 'application/rss+xml, application/xml, text/xml, */*',
              'Cache-Control': 'no-cache',
            },
            signal: controller.signal,
          });

          clearTimeout(timeoutId);

          if (response.ok) {
            const text = await response.text();
            if (isIspCourtBlock(text)) {
              response = null;
              break; // ISP intercepted port, skip to next mirror
            }
            xml = text;
            break;
          }
        } catch (e: any) {
          clearTimeout(timeoutId);
          lastError = e;
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 150));
          }
        }
      }

      if (response && response.ok && xml) {
        let groups = parseRSSFeed(xml, language, category);

        // If RSS returns 0 items, fallback to fast HTML parsing of forum page 1
        if (groups.length === 0) {
          const htmlUrl = `${mirror}/index.php?/forums/forum/${forumId}/`;
          try {
            const htmlRes = await fetch(htmlUrl, {
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              },
              signal: AbortSignal.timeout(4500),
            });
            if (htmlRes.ok) {
              const html = await htmlRes.text();
              if (!isIspCourtBlock(html)) {
                const parsed = parseCategoryPageHtml(html, mirror, language, category);
                if (parsed.items.length > 0) {
                  groups = parsed.items;
                }
              }
            }
          } catch {}
        }

        if (groups.length > 0) {
          if (mirror !== currentBase) {
            console.log(`[TamilMV] Active domain failed. Auto-switched to working mirror: ${mirror}`);
            setTamilMVBaseUrl(mirror, false, false).catch(() => {});
          }
          writeCache(cacheKey, groups);
          return groups;
        }
      }
    }

    // If all known mirrors fail, attempt online auto-discovery as last resort
    try {
      const discovered = await autoDiscoverWorkingDomain();
      if (discovered && !mirrorsToTry.includes(discovered)) {
        const retryUrl = `${discovered}/index.php?/forums/forum/${forumId}/all.xml`;
        const retryRes = await fetch(retryUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'application/rss+xml, application/xml, text/xml, */*',
            'Cache-Control': 'no-cache',
          },
          signal: AbortSignal.timeout(5000),
        });
        if (retryRes.ok) {
          const xml = await retryRes.text();
          if (!isIspCourtBlock(xml)) {
            const groups = parseRSSFeed(xml, language, category);
            if (groups.length > 0) {
              writeCache(cacheKey, groups);
              return groups;
            }
          }
        }
      }
    } catch {}

    if (lastError) throw lastError;
    return [];
  })();

  inFlightFeeds.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    inFlightFeeds.delete(cacheKey);
  }
}

// ─── Hook: single category ────────────────────────────────────────────────────

interface UseTamilMVResult {
  groups: GroupedItem[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

export function useTamilMV(language: Language, category: Category): UseTamilMVResult {
  const cacheKey = getCacheKey(language, category);
  const [groups, setGroups] = useState<GroupedItem[]>(() => readCache(cacheKey) || []);
  const [loading, setLoading] = useState(() => groups.length === 0);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => {
    deleteCache(cacheKey);
    setTick((t) => t + 1);
  }, [cacheKey]);

  useEffect(() => {
    return subscribeTamilMVBaseUrl(() => {
      setTick((t) => t + 1);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;

    // Check memory cache first
    const cached = readCache(cacheKey);
    if (cached && cached.length > 0) {
      setGroups(cached);
      setLoading(false);
    } else {
      setLoading(true);
      readCacheAsync(cacheKey).then((asyncData) => {
        if (!cancelled && asyncData && asyncData.length > 0) {
          setGroups(asyncData);
          setLoading(false);
        }
      });
    }

    setError(null);

    fetchAndParse(language, category)
      .then((data) => {
        if (!cancelled) setGroups(data);
      })
      .catch((e: any) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [language, category, tick]);

  return { groups, loading, error, refresh };
}

// ─── Hook: all categories for a language (home screen) ───────────────────────

interface UseTamilMVCatalogResult {
  sections: CatalogSection[];
  loading: boolean;
  errors: string[];
  refresh: () => void;
}

function getSyncCachedSections(lang: Language, cats: Category[]): CatalogSection[] {
  const sections: CatalogSection[] = [];
  for (const cat of cats) {
    const cached = readCache(getCacheKey(lang, cat));
    if (cached && cached.length > 0) {
      sections.push({
        category: cat,
        label: CATEGORY_LABELS[cat],
        type: CATEGORY_TYPE[cat],
        groups: cached,
      });
    }
  }
  return sections;
}

export function useTamilMVCatalog(language: Language): UseTamilMVCatalogResult {
  const tamilmvEnabled = useTamilMVEnabled();
  const availableCategories = Object.keys(FORUM_IDS[language]) as Category[];

  // 1. Instant sync initialization from memory cache
  const [sections, setSections] = useState<CatalogSection[]>(() =>
    tamilmvEnabled ? getSyncCachedSections(language, availableCategories) : []
  );
  const [loading, setLoading] = useState<boolean>(() => tamilmvEnabled && sections.length === 0);
  const [errors, setErrors] = useState<string[]>([]);
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => {
    availableCategories.forEach((cat) => deleteCache(getCacheKey(language, cat)));
    setTick((t) => t + 1);
  }, [language]);

  useEffect(() => {
    return subscribeTamilMVBaseUrl(() => {
      setTick((t) => t + 1);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (!tamilmvEnabled) {
      setSections([]);
      setErrors([]);
      setLoading(false);
      return;
    }

    // Fast check: if sync cache has sections for this language, show them immediately
    const syncSections = getSyncCachedSections(language, availableCategories);
    if (syncSections.length > 0) {
      setSections(syncSections);
      setLoading(false);
    } else {
      setLoading(true);
      // Fast async check from AsyncStorage (resolves in ~10ms for cold app starts)
      const cacheKeys = availableCategories.map((c) => getCacheKey(language, c));
      AsyncStorage.multiGet(cacheKeys).then((pairs) => {
        if (cancelled) return;
        const asyncSections: CatalogSection[] = [];
        for (const [key, raw] of pairs) {
          if (!raw) continue;
          try {
            const entry: CacheEntry = JSON.parse(raw);
            if (entry?.data && entry.data.length > 0) {
              const cat = key.split(':')[2] as Category;
              try { storageService.setItem(key, raw); } catch {}
              asyncSections.push({
                category: cat,
                label: CATEGORY_LABELS[cat],
                type: CATEGORY_TYPE[cat],
                groups: entry.data,
              });
            }
          } catch {}
        }
        if (asyncSections.length > 0) {
          const ordered = availableCategories
            .map((cat) => asyncSections.find((s) => s.category === cat))
            .filter((s): s is CatalogSection => Boolean(s));
          if (ordered.length > 0) {
            setSections(ordered);
            setLoading(false);
          }
        }
      });
    }

    setErrors([]);

    // Progressive Map to hold sections as each category finishes loading
    const resolvedMap = new Map<Category, CatalogSection>();
    syncSections.forEach((s) => resolvedMap.set(s.category, s));

    const errs: string[] = [];

    // Prioritize primary/popular categories first
    const PRIORITY_ORDER: Category[] = ['predvd', 'webhd', 'series', 'multiaudio', 'hdrip', 'dvd', 'hdtv'];
    const sortedCategories = [...availableCategories].sort((a, b) => {
      const idxA = PRIORITY_ORDER.indexOf(a);
      const idxB = PRIORITY_ORDER.indexOf(b);
      return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
    });

    // Progressive fetch: update UI as soon as any category arrives
    const fetchPromises = sortedCategories.map(async (category) => {
      try {
        const groups = await fetchAndParse(language, category);
        if (cancelled) return;
        if (groups && groups.length > 0) {
          resolvedMap.set(category, {
            category,
            label: CATEGORY_LABELS[category],
            type: CATEGORY_TYPE[category],
            groups,
          });

          // Order according to availableCategories definition
          const ordered = availableCategories
            .map((cat) => resolvedMap.get(cat))
            .filter((s): s is CatalogSection => Boolean(s));

          setSections(ordered);
          setLoading(false); // As soon as first section loads, stop blocking spinner!
        }
      } catch (e: any) {
        errs.push(`${category}: ${e.message}`);
      }
    });

    Promise.allSettled(fetchPromises).then(() => {
      if (cancelled) return;
      setLoading(false);
      setErrors(errs);
    });

    return () => {
      cancelled = true;
    };
  }, [language, tick, tamilmvEnabled]);

  return { sections, loading, errors, refresh };
}

// ─── Re-export helpers for consumers ─────────────────────────────────────────

export { FORUM_IDS, CATEGORY_LABELS, CATEGORY_TYPE };

// ─── Website Search & Topic Magnets Scraper ──────────────────────────────────

const FORUM_LANGUAGES: Record<string, Language> = {
  '10': 'tamil', '11': 'tamil', '12': 'tamil', '13': 'tamil', '14': 'tamil', '17': 'tamil', '19': 'tamil',
  '46': 'english', '49': 'english', '50': 'english',
  '57': 'hindi', '58': 'hindi', '59': 'hindi', '60': 'hindi',
  '23': 'telugu', '24': 'telugu', '25': 'telugu', '26': 'telugu',
  '35': 'malayalam', '36': 'malayalam', '37': 'malayalam', '38': 'malayalam',
  '68': 'kannada', '69': 'kannada', '70': 'kannada', '71': 'kannada',
};

export function detectLanguageFromTitle(title: string, forumId?: string | null): Language {
  if (forumId && FORUM_LANGUAGES[forumId]) {
    return FORUM_LANGUAGES[forumId];
  }
  const lower = title.toLowerCase();
  if (lower.includes('tamil') || lower.includes('தமிழ்')) return 'tamil';
  if (lower.includes('telugu') || lower.includes('తెలుగు')) return 'telugu';
  if (lower.includes('hindi') || lower.includes('हिन्दी')) return 'hindi';
  if (lower.includes('malayalam') || lower.includes('മലയാളം')) return 'malayalam';
  if (lower.includes('kannada') || lower.includes('ಕನ್ನಡ')) return 'kannada';
  if (lower.includes('english') || lower.includes('eng')) return 'english';
  return 'tamil';
}

export function cleanTopicTitle(title: string): { name: string; year: string | null } {
  let cleaned = title.replace(/^(?:https?:\/\/)?(?:www\.)?[\w\.-]+\.(?:com|org|net|cz|win|pm|re|to|yt|wf|ws|me|solar|mx|cards|pizza|fi|live|style|rocks|capital)\s*[-_:]\s*/i, '');
  cleaned = cleaned.replace(/^(?:https?:\/\/)?(?:www\.)?(?:1tamilmv|tamilmv)[\w\.-]*\s*[-_:]\s*/i, '');
  cleaned = cleaned.replace(/^\[?\b(?:1tamilmv|tamilmv)\b\]?\s*[-_:]?\s*/i, '');
  cleaned = cleaned.replace(/^[\s\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]+/u, '').trim();

  const match = cleaned.match(/^([^(]+?)\s*\((\d{4})\)/);
  if (match) {
    return { name: match[1].trim(), year: match[2] };
  }
  const beforeRes = cleaned.split(/\s*[-–]\s*(?:4K|2160p|1080p|720p|TRUE|WEB|HDRip|DVDRip|DVD9|DVD5|DVD|HDTV|PreDVD)/i)[0];
  return { name: beforeRes.trim(), year: null };
}

export async function fetchTamilMVTopicMagnets(topicUrl: string): Promise<{ poster: string | null; items: TorrentItem[] }> {
  const currentBase = normalizeTamilMvUrl(getTamilMVBaseUrl());
  const mirrorsToTry = [
    currentBase,
    ...KNOWN_TAMILMV_MIRRORS.map(normalizeTamilMvUrl).filter((m) => m !== currentBase),
  ];

  let lastError: any = null;

  for (const mirror of mirrorsToTry) {
    let finalTopicUrl = topicUrl;
    try {
      const parsedTopic = new URL(topicUrl);
      const parsedMirror = new URL(mirror);
      finalTopicUrl = `${parsedMirror.origin}${parsedTopic.pathname}${parsedTopic.search}`;
    } catch {
      if (topicUrl.startsWith('/')) {
        finalTopicUrl = `${mirror}${topicUrl}`;
      } else {
        const numMatch = topicUrl.match(/\b(\d{4,8})\b/);
        if (numMatch) {
          finalTopicUrl = `${mirror}/index.php?/forums/topic/${numMatch[1]}-view/`;
        }
      }
    }

    let res: Response | null = null;
    let html = '';

    for (let attempt = 0; attempt < 3; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);

      try {
        res = await fetch(finalTopicUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          },
          signal: controller.signal,
        });
        clearTimeout(timeout);

        if (res.ok) {
          html = await res.text();
          if (isIspCourtBlock(html)) {
            res = null;
            break;
          }
          break;
        }
      } catch (err) {
        clearTimeout(timeout);
        lastError = err;
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 300 * Math.pow(2, attempt)));
        }
      }
    }

    if (!res || !res.ok || !html || isIspCourtBlock(html)) continue;

    const rawMagnets = html.match(/magnet:\?[^\s"'<>]+/gi) || [];
    if (rawMagnets.length === 0) continue;
    const magnets = rawMagnets.map(m => m.replace(/&amp;/g, '&'));
    const uniqueMagnets = Array.from(new Set(magnets));

    let poster: string | null = null;
    const ipsImgs = [...html.matchAll(/<img[^>]*class=['"][^'"]*ipsImage[^'"]*['"][^>]*src=['"]([^'"]+)['"]/gi)];
    if (ipsImgs.length > 0) {
      poster = ipsImgs[0][1];
    } else {
      const allImgs = [...html.matchAll(/<img[^>]*src=['"]([^'"]+)['"]/gi)].map(m => m[1]);
      const candidate = allImgs.find(s =>
        !s.includes('avatar') &&
        !s.includes('theme') &&
        !s.includes('emoticons') &&
        !s.includes('reactions') &&
        !s.includes('svg')
      );
      if (candidate) poster = candidate;
    }

    const items: TorrentItem[] = uniqueMagnets.map((magnetUrl, i) => {
      const dnMatch = magnetUrl.match(/dn=([^&]+)/);
      let displayName = '';
      if (dnMatch) {
        try {
          displayName = decodeURIComponent(dnMatch[1].replace(/\+/g, ' '));
        } catch {
          displayName = dnMatch[1].replace(/\+/g, ' ');
        }
      }

      // If dn was not in magnet URL, search HTML for preceding attachment link or text
      if (!displayName || displayName.startsWith('Variant')) {
        const magIdx = html.indexOf(magnetUrl);
        if (magIdx > 0) {
          const prevChunk = html.slice(Math.max(0, magIdx - 400), magIdx);
          const attachMatch = prevChunk.match(/attachment\.php[^>]*>([^<]+(?:mkv|mp4|avi|torrent))/i)
            || prevChunk.match(/<strong[^>]*>([\s\S]*?)<\/strong>/i)
            || prevChunk.match(/<b[^>]*>([\s\S]*?)<\/b>/i);
          if (attachMatch) {
            displayName = attachMatch[1].replace(/<[^>]+>/g, '').replace(/\.torrent$/i, '').trim();
          }
        }
      }

      if (!displayName) {
        displayName = `Variant ${i + 1}`;
      }

      const xtMatch = magnetUrl.match(/urn:btih:([a-zA-Z0-9]+)/i);
      const infoHash = xtMatch ? xtMatch[1] : '';

      return {
        guid: `${topicUrl}-magnet-${i}-${infoHash}`,
        groupid: topicUrl,
        name: displayName,
        title: displayName,
        year: null,
        language: 'tamil',
        poster,
        magnetUrl,
        infoHash,
        publishDate: new Date().toISOString(),
      };
    });

    return { poster, items };
  }

  throw lastError || new Error('Failed to fetch topic magnets from all mirrors');
}

async function fetchSearchHtml(searchQuery: string, baseUrl: string): Promise<{ html: string; successfulBase: string }> {
  const searchPath = `/index.php?/search/&q=${encodeURIComponent(searchQuery)}&type=forums_topic&search_and_or=or&sortby=relevancy`;
  const currentBase = normalizeTamilMvUrl(baseUrl);
  const mirrorsToTry = [
    currentBase,
    ...KNOWN_TAMILMV_MIRRORS.map(normalizeTamilMvUrl).filter((m) => m !== currentBase),
  ];

  for (const mirror of mirrorsToTry) {
    const targetUrl = `${mirror}${searchPath}`;
    let res: Response | null = null;
    let text = '';

    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);

      try {
        res = await fetch(targetUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Connection': 'close',
          },
          signal: controller.signal,
        });
        clearTimeout(timeout);

        if (res.ok) {
          text = await res.text();
          if (!isIspCourtBlock(text)) {
            break;
          }
          res = null;
        }
      } catch {
        clearTimeout(timeout);
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 200));
        }
      }
    }

    if (res && res.ok && text && !isIspCourtBlock(text)) {
      return { html: text, successfulBase: mirror };
    }
  }

  return { html: '', successfulBase: currentBase };
}

function parseTamilMVSearchHtml(html: string, successfulBase: string, language: Language | 'all'): GroupedItem[] {
  const streamItemRegex = /<li[^>]*class=['"][^'"]*ipsStreamItem[^'"]*['"][\s\S]*?<\/li>/gi;
  const items = [...html.matchAll(streamItemRegex)];
  const grouped: Record<string, GroupedItem> = {};

  for (const item of items) {
    const str = item[0];

    const topicMatch = str.match(/<span[^>]*class=['"][^'"]*ipsType_break[^'"]*['"][^>]*>\s*<a\s+[^>]*href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/i)
      || str.match(/<a\s+[^>]*href=['"]([^'"]*\/forums\/topic\/(\d+)-[^'"]*)['"][^>]*>([\s\S]*?)<\/a>/i);
    if (!topicMatch) continue;

    const rawTitle = (topicMatch[2] || topicMatch[3] || '').replace(/<[^>]+>/g, '').trim();
    let topicUrl = (topicMatch[1] || '').replace(/&amp;/g, '&');
    if (topicUrl.startsWith('//')) topicUrl = 'https:' + topicUrl;
    else if (topicUrl.startsWith('/')) topicUrl = `${successfulBase}${topicUrl}`;

    const forumMatch = str.match(/\/forums\/forum\/(\d+)-/i);
    const forumId = forumMatch ? forumMatch[1] : null;

    const itemLang = detectLanguageFromTitle(rawTitle, forumId);

    // Filter by language if a specific language is requested
    if (language !== 'all' && itemLang !== language) {
      if (!rawTitle.toLowerCase().includes(language.toLowerCase())) {
        continue;
      }
    }

    const isSeries = /series|season|episode|s\d{2}|e\d{2}/i.test(rawTitle) || forumId === '19';
    const type: 'movie' | 'series' = isSeries ? 'series' : 'movie';

    const dateMatch = str.match(/<time[^>]*datetime=['"]([^'"]+)['"]/i);
    const date = dateMatch ? dateMatch[1] : new Date().toISOString();

    let poster: string | null = null;
    const imgMatches = [...str.matchAll(/<img[^>]*src=['"]([^'"]+)['"]/gi)].map(m => m[1]);
    const candidate = imgMatches.find(s =>
      !s.includes('avatar') &&
      !s.includes('emoticons') &&
      !s.includes('reactions') &&
      !s.includes('theme') &&
      !s.includes('svg')
    );
    if (candidate) poster = candidate;

    const { name, year } = cleanTopicTitle(rawTitle);
    const key = `${name.toLowerCase()}|||${year || ''}`;

    const torrentItem: TorrentItem = {
      guid: topicUrl,
      groupid: topicUrl,
      name,
      year,
      language: itemLang,
      poster,
      title: rawTitle,
      magnetUrl: '', // fetched on-demand
      infoHash: '',
      publishDate: date,
    };

    if (!grouped[key]) {
      grouped[key] = {
        name,
        year,
        items: [torrentItem],
      };
      (grouped[key] as any).type = type;
    } else {
      grouped[key].items.push(torrentItem);
      if (!grouped[key].items[0].poster && poster) {
        grouped[key].items[0].poster = poster;
      }
    }
  }

  return Object.values(grouped);
}

export async function searchTamilMV(
  query: string,
  language: Language | 'all' = 'all',
  customBaseUrl?: string
): Promise<GroupedItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const baseUrl = customBaseUrl || getTamilMVBaseUrl();

  // Strip generic filler words like "movie", "movies", "film", "padam"
  const cleanQ = trimmed.replace(/\b(movies?|films?|padam|cinema)\b/gi, '').trim() || trimmed;

  // 1. Primary search
  const { html, successfulBase } = await fetchSearchHtml(trimmed, baseUrl);
  let results = parseTamilMVSearchHtml(html, successfulBase, language);

  // 2. If no results and cleanQ is different from trimmed, try cleanQ
  if (results.length === 0 && cleanQ !== trimmed) {
    const { html: fallbackHtml, successfulBase: fallbackBase } = await fetchSearchHtml(cleanQ, baseUrl);
    results = parseTamilMVSearchHtml(fallbackHtml, fallbackBase, language);
  }

  // 3. If short query (<= 3 chars) returns 0 results, try with wildcard *
  if (results.length === 0 && cleanQ.length <= 3 && !cleanQ.includes('*')) {
    const { html: wcHtml, successfulBase: wcBase } = await fetchSearchHtml(`${cleanQ}*`, baseUrl);
    results = parseTamilMVSearchHtml(wcHtml, wcBase, language);
  }

  // 4. If still no results, use TMDB to find matching Indian movie titles (e.g. "Hi" -> "Hi Nanna")
  if (results.length === 0) {
    try {
      const tmdbKey = 'a07e22bc18f5cb106bfe4cc1f83ad8ed';
      const tmdbRes = await fetch(
        `https://api.themoviedb.org/3/search/movie?api_key=${tmdbKey}&query=${encodeURIComponent(cleanQ)}&include_adult=false`
      );
      if (tmdbRes.ok) {
        const tmdbData = await tmdbRes.json();
        const suggestions = (tmdbData.results || [])
          .filter((m: any) => ['te', 'ta', 'hi', 'ml', 'kn', 'en'].includes(m.original_language))
          .slice(0, 3)
          .map((m: any) => m.title);

        for (const sugTitle of suggestions) {
          if (sugTitle.toLowerCase() !== cleanQ.toLowerCase()) {
            const { html: sugHtml, successfulBase: sugBase } = await fetchSearchHtml(sugTitle, baseUrl);
            const sugResults = parseTamilMVSearchHtml(sugHtml, sugBase, language);
            if (sugResults.length > 0) {
              return sugResults;
            }
          }
        }
      }
    } catch {}
  }

  return results;
}

// ─── 1TamilMV Homepage "Recently Added" & "Top Releases" Scraper ─────────────

function parseHomepageLines(
  sectionHtml: string,
  successfulBase: string,
  posterLookup: Map<string, string>
): GroupedItem[] {
  const rawLines = sectionHtml.split(/<br\s*\/?>/i);
  const grouped: Record<string, GroupedItem> = {};

  for (const line of rawLines) {
    const linkMatch = line.match(/href="([^"]*\/forums\/topic\/(\d+)-[^"]*)"/i);
    if (!linkMatch) continue;

    let topicUrl = linkMatch[1].replace(/&amp;/g, '&');
    if (topicUrl.startsWith('//')) topicUrl = 'https:' + topicUrl;
    else if (topicUrl.startsWith('/')) topicUrl = `${successfulBase}${topicUrl}`;

    const cleanText = line
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/\b(TOP RELEASES THIS WEEK|RECENTLY ADDED)\b/gi, '')
      .replace(/\[\s*W\s*\]/gi, '')
      .trim();

    if (!cleanText || cleanText.length < 5) continue;

    const { name, year } = cleanTopicTitle(cleanText);
    const lang = detectLanguageFromTitle(cleanText);
    const isSeries = /series|season|episode|s\d{2}|e\d{2}|ep\s*\(/i.test(cleanText);

    const key = `${name.toLowerCase()}|||${year || ''}`;
    const poster = posterLookup.get(name.toLowerCase().trim()) || null;

    const torrentItem: TorrentItem = {
      guid: topicUrl,
      groupid: topicUrl,
      name,
      year,
      language: lang,
      poster,
      title: cleanText,
      magnetUrl: '',
      infoHash: '',
      publishDate: new Date().toISOString(),
    };

    if (!grouped[key]) {
      grouped[key] = {
        name,
        year,
        items: [torrentItem],
      };
      (grouped[key] as any).type = isSeries ? 'series' : 'movie';
    } else {
      if (!grouped[key].items.some((i) => i.guid === topicUrl)) {
        grouped[key].items.push(torrentItem);
      }
    }
  }

  return Object.values(grouped);
}

export interface TamilMVHomepageData {
  topReleases: GroupedItem[];
  recentlyAdded: GroupedItem[];
}

let inFlightHomepageData: Promise<TamilMVHomepageData> | null = null;

function getCachedHomepageDataSync(allowStale: boolean = true): TamilMVHomepageData | null {
  try {
    const raw = storageService.getItem('tamilmv:homepage_data_v2');
    if (raw) {
      const entry: { data: TamilMVHomepageData; timestamp: number } = JSON.parse(raw);
      if (entry?.data && (entry.data.recentlyAdded?.length || entry.data.topReleases?.length)) {
        if (allowStale || Date.now() - entry.timestamp < 15 * 60 * 1000) {
          return entry.data;
        }
      }
    }
  } catch {}
  return null;
}

export async function fetchTamilMVHomepageData(
  forceRefresh: boolean = false,
  customBaseUrl?: string
): Promise<TamilMVHomepageData> {
  const baseUrl = customBaseUrl || getTamilMVBaseUrl();
  const cacheKey = 'tamilmv:homepage_data_v2';

  if (!forceRefresh) {
    const sync = getCachedHomepageDataSync();
    if (sync) return sync;

    try {
      const raw = await AsyncStorage.getItem(cacheKey);
      if (raw) {
        const entry: { data: TamilMVHomepageData; timestamp: number } = JSON.parse(raw);
        if (Date.now() - entry.timestamp < 15 * 60 * 1000) {
          try { storageService.setItem(cacheKey, raw); } catch {}
          return entry.data;
        }
      }
    } catch {}

    if (inFlightHomepageData) {
      return inFlightHomepageData;
    }
  }

  const promise = (async () => {
    const currentBase = normalizeTamilMvUrl(baseUrl);
    const mirrorsToTry = Array.from(new Set([
      currentBase,
      ...KNOWN_TAMILMV_MIRRORS.map(normalizeTamilMvUrl),
    ]));
    let html = '';
    let successfulBase = currentBase;

    for (const mirror of mirrorsToTry) {
      let res: Response | null = null;
      let text = '';

      for (let attempt = 0; attempt < 2; attempt++) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 4000);
        try {
          res = await fetch(mirror, {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
              'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              'Connection': 'close',
            },
            signal: controller.signal,
          });
          clearTimeout(timeout);
          if (res.ok) {
            text = await res.text();
            if (!isIspCourtBlock(text)) {
              break;
            }
            res = null;
          }
        } catch {
          clearTimeout(timeout);
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 150));
          }
        }
      }

      if (res && res.ok && text && !isIspCourtBlock(text)) {
        html = text;
        successfulBase = mirror;
        break;
      }
    }

    if (!html) {
      try {
        const raw = storageService.getItem(cacheKey);
        if (raw) return JSON.parse(raw).data;
      } catch {}
      try {
        const raw = await AsyncStorage.getItem(cacheKey);
        if (raw) return JSON.parse(raw).data;
      } catch {}
      return { topReleases: [], recentlyAdded: [] };
    }

    const recIdx = html.indexOf('RECENTLY ADDED');
    const topIdx = html.indexOf('TOP RELEASES THIS WEEK');

    if (recIdx === -1 && topIdx === -1) {
      return { topReleases: [], recentlyAdded: [] };
    }

    const endIdx =
      html.indexOf('id="elForumRow_', recIdx !== -1 ? recIdx : topIdx) !== -1
        ? html.indexOf('id="elForumRow_', recIdx !== -1 ? recIdx : topIdx)
        : html.indexOf('ipsLayout_sidebar', recIdx !== -1 ? recIdx : topIdx) !== -1
          ? html.indexOf('ipsLayout_sidebar', recIdx !== -1 ? recIdx : topIdx)
          : (recIdx !== -1 ? recIdx : topIdx) + 80000;

    // Build local poster lookup from cached RSS
    const posterLookup = new Map<string, string>();
    try {
      const langs: Language[] = ['tamil', 'telugu', 'hindi', 'malayalam', 'kannada', 'english'];
      const cats: Category[] = ['predvd', 'webhd', 'multiaudio', 'hdrip', 'dvd', 'hdtv', 'series'];
      for (const l of langs) {
        for (const c of cats) {
          const raw = storageService.getItem(getCacheKey(l, c));
          if (raw) {
            const entry: CacheEntry = JSON.parse(raw);
            (entry.data || []).forEach((g) => {
              if (g.name) {
                const p = g.items.find((i) => i.poster)?.poster;
                if (p) posterLookup.set(g.name.toLowerCase().trim(), p);
              }
            });
          }
        }
      }
    } catch {}

    let topReleases: GroupedItem[] = [];
    let recentlyAdded: GroupedItem[] = [];

    if (topIdx !== -1 && recIdx !== -1 && topIdx < recIdx) {
      const topHtml = html.substring(topIdx, recIdx);
      const recHtml = html.substring(recIdx, endIdx);
      topReleases = parseHomepageLines(topHtml, successfulBase, posterLookup);
      recentlyAdded = parseHomepageLines(recHtml, successfulBase, posterLookup);
    } else if (recIdx !== -1) {
      const recHtml = html.substring(recIdx, endIdx);
      recentlyAdded = parseHomepageLines(recHtml, successfulBase, posterLookup);
    } else if (topIdx !== -1) {
      const topHtml = html.substring(topIdx, endIdx);
      topReleases = parseHomepageLines(topHtml, successfulBase, posterLookup);
    }

    // Save to cache immediately so UI gets data without waiting for TMDB
    const result: TamilMVHomepageData = { topReleases, recentlyAdded };
    try {
      storageService.setItem(cacheKey, JSON.stringify({ data: result, timestamp: Date.now() }));
      storageService.setItem(
        'tamilmv:recently_added',
        JSON.stringify({ data: recentlyAdded, timestamp: Date.now() })
      );
    } catch {}

    // Non-blocking background TMDB poster enrichment
    Promise.all(
      topReleases.map(async (group) => {
        const item = group.items[0];
        if (item && !item.poster) {
          try {
            const poster = await tmdbService.getMoviePoster(
              item.name || '',
              item.year || undefined,
              (group as any).type
            );
            if (poster) {
              item.poster = poster;
            }
          } catch {}
        }
      })
    ).then(() => {
      try {
        storageService.setItem(cacheKey, JSON.stringify({ data: { topReleases, recentlyAdded }, timestamp: Date.now() }));
      } catch {}
    }).catch(() => {});

    return result;
  })();

  inFlightHomepageData = promise;
  try {
    return await promise;
  } finally {
    inFlightHomepageData = null;
  }
}

export async function fetchTamilMVTopReleases(
  forceRefresh: boolean = false,
  customBaseUrl?: string
): Promise<GroupedItem[]> {
  const data = await fetchTamilMVHomepageData(forceRefresh, customBaseUrl);
  return data.topReleases;
}

export async function fetchTamilMVRecentlyAdded(
  forceRefresh: boolean = false,
  customBaseUrl?: string
): Promise<GroupedItem[]> {
  const data = await fetchTamilMVHomepageData(forceRefresh, customBaseUrl);
  return data.recentlyAdded;
}

export function useTamilMVTopReleases(language?: Language) {
  const tamilmvEnabled = useTamilMVEnabled();
  const [groups, setGroups] = useState<GroupedItem[]>(() => {
    if (!isTamilMVEnabled()) return [];
    const cached = getCachedHomepageDataSync(true);
    if (cached?.topReleases?.length) {
      if (language && language !== 'tamil') {
        const filtered = cached.topReleases.filter(
          (g) => (g.items[0]?.language || detectLanguageFromTitle(g.name || '')).toLowerCase() === language.toLowerCase()
        );
        return filtered.length > 0 ? filtered : cached.topReleases;
      }
      return cached.topReleases;
    }
    return [];
  });
  const [loading, setLoading] = useState<boolean>(() => groups.length === 0);

  const load = useCallback(
    async (forceRefresh = false) => {
      if (!tamilmvEnabled) {
        setGroups([]);
        setLoading(false);
        return;
      }
      if (groups.length === 0) setLoading(true);
      try {
        const items = await fetchTamilMVTopReleases(forceRefresh);
        const filtered =
          language && language !== 'tamil'
            ? items.filter(
                (g) => (g.items[0]?.language || '').toLowerCase() === language.toLowerCase()
              )
            : items;
        setGroups(filtered.length > 0 ? filtered : items);
      } catch {
        // Keep existing on error
      } finally {
        setLoading(false);
      }
    },
    [language, groups.length, tamilmvEnabled]
  );

  useEffect(() => {
    if (!tamilmvEnabled) {
      setGroups([]);
      setLoading(false);
      return;
    }
    if (groups.length === 0) {
      AsyncStorage.getItem('tamilmv:homepage_data_v2').then((raw) => {
        if (!raw) return;
        try {
          const entry = JSON.parse(raw);
          if (entry?.data?.topReleases?.length) {
            const items = entry.data.topReleases;
            const filtered =
              language && language !== 'tamil'
                ? items.filter(
                    (g: any) => (g.items[0]?.language || '').toLowerCase() === language.toLowerCase()
                  )
                : items;
            setGroups(filtered.length > 0 ? filtered : items);
            setLoading(false);
          }
        } catch {}
      });
    }
    load(false);
  }, [load, tamilmvEnabled]);

  return { groups, loading, refresh: () => load(true) };
}

export function useTamilMVRecentlyAdded(language?: Language) {
  const tamilmvEnabled = useTamilMVEnabled();
  const [groups, setGroups] = useState<GroupedItem[]>(() => {
    if (!isTamilMVEnabled()) return [];
    const cached = getCachedHomepageDataSync(true);
    if (cached?.recentlyAdded?.length) {
      if (language && language !== 'tamil') {
        const filtered = cached.recentlyAdded.filter(
          (g) => (g.items[0]?.language || detectLanguageFromTitle(g.name || '')).toLowerCase() === language.toLowerCase()
        );
        return filtered.length > 0 ? filtered : cached.recentlyAdded;
      }
      return cached.recentlyAdded;
    }
    return [];
  });
  const [loading, setLoading] = useState<boolean>(() => groups.length === 0);

  const load = useCallback(
    async (forceRefresh = false) => {
      if (!tamilmvEnabled) {
        setGroups([]);
        setLoading(false);
        return;
      }
      if (groups.length === 0) setLoading(true);
      try {
        const items = await fetchTamilMVRecentlyAdded(forceRefresh);
        const filtered =
          language && language !== 'tamil'
            ? items.filter(
                (g) => (g.items[0]?.language || '').toLowerCase() === language.toLowerCase()
              )
            : items;
        setGroups(filtered.length > 0 ? filtered : items);
      } catch {
        // Keep existing on error
      } finally {
        setLoading(false);
      }
    },
    [language, groups.length, tamilmvEnabled]
  );

  useEffect(() => {
    if (!tamilmvEnabled) {
      setGroups([]);
      setLoading(false);
      return;
    }
    if (groups.length === 0) {
      AsyncStorage.getItem('tamilmv:homepage_data_v2').then((raw) => {
        if (!raw) return;
        try {
          const entry = JSON.parse(raw);
          if (entry?.data?.recentlyAdded?.length) {
            const items = entry.data.recentlyAdded;
            const filtered =
              language && language !== 'tamil'
                ? items.filter(
                    (g: any) => (g.items[0]?.language || '').toLowerCase() === language.toLowerCase()
                  )
                : items;
            setGroups(filtered.length > 0 ? filtered : items);
            setLoading(false);
          }
        } catch {}
      });
    }
    load(false);
  }, [load, tamilmvEnabled]);

  return { groups, loading, refresh: () => load(true) };
}

// ─── Fetch All Movies (Recently Added + All Major Catalog Feeds) ─────────────

export async function fetchAllTamilMVMovies(
  forceRefresh: boolean = false,
  customBaseUrl?: string
): Promise<GroupedItem[]> {
  const recentItems = await fetchTamilMVRecentlyAdded(forceRefresh, customBaseUrl);
  const movieMap = new Map<string, GroupedItem>();

  for (const item of recentItems) {
    const key = `${(item.name || '').toLowerCase().trim()}|||${item.year || ''}`;
    movieMap.set(key, item);
  }

  // Also load movies from catalog feeds across languages
  const langs: Language[] = ['tamil', 'telugu', 'hindi', 'malayalam', 'kannada', 'english'];
  const cats: Category[] = ['webhd', 'predvd'];

  const feedPromises = [];
  for (const lang of langs) {
    for (const cat of cats) {
      feedPromises.push(
        fetchAndParse(lang, cat).catch(() => [] as GroupedItem[])
      );
    }
  }

  try {
    const allFeeds = await Promise.all(feedPromises);
    for (const feed of allFeeds) {
      for (const group of feed) {
        const key = `${(group.name || '').toLowerCase().trim()}|||${group.year || ''}`;
        if (!movieMap.has(key)) {
          movieMap.set(key, group);
        } else {
          const existing = movieMap.get(key)!;
          for (const it of group.items) {
            if (!existing.items.some((i) => i.guid === it.guid)) {
              existing.items.push(it);
            }
          }
        }
      }
    }
  } catch {}

  return Array.from(movieMap.values());
}

// ─── Utility: Clean Movie/Series Title ───────────────────────────────────────

export function cleanMovieTitle(title: string): string {
  if (!title) return '';
  return title
    .replace(/^(?:https?:\/\/)?(?:www\.)?[\w\.-]+\.(?:com|org|net|cz|win|pm|re|to|yt|wf|ws|me|solar|mx|cards|pizza|fi|live|style)\s*[-_:]\s*/gi, '')
    .replace(/^(?:https?:\/\/)?(?:www\.)?(?:1tamilmv|tamilmv)[\w\.-]*\s*[-_:]\s*/gi, '')
    .replace(/^\[?\b(?:1tamilmv|tamilmv)\b\]?\s*[-_:]?\s*/gi, '')
    .replace(/\b(?:1tamilmv|tamilmv)\b/gi, '')
    .replace(/^[\s\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\-_–]+/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ─── Dynamic Pagination for All Categories ───────────────────────────────────

export interface CategoryPageResult {
  items: GroupedItem[];
  totalPages: number;
  currentPage: number;
}

export function parseCategoryPageHtml(
  html: string,
  baseUrl: string,
  language: Language = 'tamil',
  category: Category = 'webhd'
): { items: GroupedItem[]; totalPages: number } {
  let totalPages = 1;
  const pageMatch = html.match(/data-pages=["'](\d+)["']/i) ||
                    html.match(/data-ipsPagination-pages=["'](\d+)["']/i) ||
                    html.match(/Page\s+\d+\s+of\s+(\d+)/i) ||
                    html.match(/rel=["']last["'][^>]*data-page=["'](\d+)["']/i);
  if (pageMatch) {
    totalPages = parseInt(pageMatch[1], 10);
  }

  const rowRegex = /<li[^>]*class=["'][^"']*ipsDataItem[^"']*["'][^>]*data-rowID=["'](\d+)["'][\s\S]*?<\/li>/gi;
  const rows = [...html.matchAll(rowRegex)];
  const grouped: Record<string, GroupedItem> = {};
  const forumSlug = FORUM_IDS[language]?.[category] || '';
  const forumId = forumSlug.split('-')[0] || '';
  const itemType = CATEGORY_TYPE[category] || 'movie';

  for (const row of rows) {
    const rowHtml = row[0];
    const linkMatch = rowHtml.match(/<h4[^>]*class=["'][^"']*ipsDataItem_title[^"']*["'][\s\S]*?<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;

    let topicUrl = linkMatch[1].replace(/&amp;/g, '&').trim();
    if (topicUrl.startsWith('//')) topicUrl = 'https:' + topicUrl;
    else if (topicUrl.startsWith('/')) topicUrl = `${baseUrl}${topicUrl}`;

    const rawTitle = linkMatch[2].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    if (!rawTitle || rawTitle.length < 4) continue;

    const { name, year } = cleanTopicTitle(rawTitle);
    const lang = detectLanguageFromTitle(rawTitle, forumId) || language;
    const key = `${name.toLowerCase()}|||${year || ''}`;

    const torrentItem: TorrentItem = {
      guid: topicUrl,
      groupid: topicUrl,
      name,
      year,
      language: lang,
      poster: null,
      title: rawTitle,
      magnetUrl: '',
      infoHash: '',
      publishDate: new Date().toISOString(),
    };

    if (!grouped[key]) {
      grouped[key] = {
        name,
        year,
        items: [torrentItem],
      };
      (grouped[key] as any).type = itemType;
    } else {
      if (!grouped[key].items.some((i) => i.guid === topicUrl)) {
        grouped[key].items.push(torrentItem);
      }
    }
  }

  return {
    items: Object.values(grouped),
    totalPages,
  };
}

export async function fetchTamilMVCategoryPage(
  language: Language = 'tamil',
  category: Category = 'webhd',
  page: number = 1,
  forceRefresh: boolean = false,
  customBaseUrl?: string
): Promise<CategoryPageResult> {
  if (category === 'recentlyadded') {
    const allRecent = await fetchTamilMVRecentlyAdded(forceRefresh, customBaseUrl);
    const filtered = (language && language !== 'tamil')
      ? allRecent.filter((g) => {
          const l = g.items[0]?.language;
          return l && l.toLowerCase() === language.toLowerCase();
        })
      : allRecent;
    const finalItems = filtered.length > 0 ? filtered : allRecent;

    const pageSize = 20;
    const totalPages = Math.max(1, Math.ceil(finalItems.length / pageSize));
    const start = (page - 1) * pageSize;
    const pagedItems = finalItems.slice(start, start + pageSize);

    return {
      items: pagedItems,
      totalPages,
      currentPage: page,
    };
  }

  const forumSlug = FORUM_IDS[language]?.[category];
  if (!forumSlug) {
    throw new Error(`Category "${category}" is not configured for language "${language}"`);
  }

  const baseUrl = customBaseUrl || getTamilMVBaseUrl();
  const cacheKey = `tamilmv:${language}:${category}:page:${page}`;

  if (!forceRefresh) {
    try {
      const raw = storageService.getItem(cacheKey);
      if (raw) {
        const entry = JSON.parse(raw);
        if (Date.now() - entry.timestamp < 10 * 60 * 1000) {
          return entry.data;
        }
      }
    } catch {}
  }

  const currentBase = normalizeTamilMvUrl(baseUrl);
  const mirrorsToTry = [
    currentBase,
    ...KNOWN_TAMILMV_MIRRORS.map(normalizeTamilMvUrl).filter((m) => m !== currentBase),
  ];

  for (const mirror of mirrorsToTry) {
    try {
      if (page === 1) {
        // Page 1: Load XML feed & detect total pages from HTML
        const xmlUrl = `${mirror}/index.php?/forums/forum/${forumSlug}/all.xml`;
        const htmlUrl = `${mirror}/index.php?/forums/forum/${forumSlug}/`;

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 16000);

        const [xmlRes, htmlRes] = await Promise.all([
          fetch(xmlUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
              'Accept': 'application/rss+xml, application/xml, text/xml, */*',
            },
            signal: controller.signal,
          }).catch(() => null),
          fetch(htmlUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
              'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            },
            signal: controller.signal,
          }).catch(() => null),
        ]);

        clearTimeout(timeout);

        let totalPages = 1;
        if (htmlRes && htmlRes.ok) {
          const html = await htmlRes.text();
          const pageMatch = html.match(/data-pages=["'](\d+)["']/i) ||
                            html.match(/data-ipsPagination-pages=["'](\d+)["']/i) ||
                            html.match(/Page\s+\d+\s+of\s+(\d+)/i) ||
                            html.match(/rel=["']last["'][^>]*data-page=["'](\d+)["']/i);
          if (pageMatch) totalPages = parseInt(pageMatch[1], 10);
        }

        // If totalPages is still 1, retry fetching html from another mirror
        if (totalPages <= 1) {
          for (const m2 of mirrorsToTry.slice(0, 3)) {
            if (m2 === mirror) continue;
            try {
              const r2 = await fetch(`${m2}/index.php?/forums/forum/${forumSlug}/`, {
                headers: { 'User-Agent': 'Mozilla/5.0' },
              });
              if (r2.ok) {
                const h2 = await r2.text();
                const pm2 = h2.match(/data-pages=["'](\d+)["']/i) ||
                            h2.match(/data-ipsPagination-pages=["'](\d+)["']/i) ||
                            h2.match(/Page\s+\d+\s+of\s+(\d+)/i) ||
                            h2.match(/rel=["']last["'][^>]*data-page=["'](\d+)["']/i);
                if (pm2) {
                  totalPages = parseInt(pm2[1], 10);
                  break;
                }
              }
            } catch {}
          }
        }

        let items: GroupedItem[] = [];
        if (xmlRes && xmlRes.ok) {
          const xml = await xmlRes.text();
          items = parseRSSFeed(xml, language, category);
        }

        // If XML returned 0 items, fallback to parsing HTML
        if (items.length === 0 && htmlRes && htmlRes.ok) {
          const html = await htmlRes.text();
          const parsed = parseCategoryPageHtml(html, mirror, language, category);
          items = parsed.items;
          if (parsed.totalPages > 1) totalPages = parsed.totalPages;
        }

        if (items.length > 0) {
          const result: CategoryPageResult = {
            items,
            totalPages: Math.max(totalPages, 1),
            currentPage: 1,
          };

          try {
            storageService.setItem(cacheKey, JSON.stringify({ data: result, timestamp: Date.now() }));
          } catch {}

          return result;
        }
      } else {
        // Page > 1 from forum pagination HTML
        const htmlUrl = `${mirror}/index.php?/forums/forum/${forumSlug}/page/${page}/`;

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 16000);

        const res = await fetch(htmlUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          },
          signal: controller.signal,
        });

        clearTimeout(timeout);

        if (res.ok) {
          const html = await res.text();
          let { items, totalPages } = parseCategoryPageHtml(html, mirror, language, category);

          if (totalPages <= 1) {
            try {
              const rawP1 = storageService.getItem(`tamilmv:${language}:${category}:page:1`);
              if (rawP1) {
                const p1 = JSON.parse(rawP1);
                if (p1?.data?.totalPages > 1) totalPages = p1.data.totalPages;
              }
            } catch {}
          }

          if (items.length > 0) {
            const result: CategoryPageResult = {
              items,
              totalPages: Math.max(totalPages, 1),
              currentPage: page,
            };

            try {
              storageService.setItem(cacheKey, JSON.stringify({ data: result, timestamp: Date.now() }));
            } catch {}

            return result;
          }
        }
      }
    } catch {}
  }

  // Fallback to cache if available
  try {
    const raw = storageService.getItem(cacheKey);
    if (raw) return JSON.parse(raw).data;
  } catch {}

  throw new Error(`Failed to load ${category} page ${page}. Please check your connection or mirror.`);
}

export interface UseTamilMVPaginatedResult {
  items: GroupedItem[];
  currentPage: number;
  totalPages: number;
  loading: boolean;
  error: string | null;
  goToPage: (page: number) => void;
  refresh: () => void;
}

export function useTamilMVPaginated(
  language: Language = 'tamil',
  category: Category = 'webhd',
  initialPage: number = 1
): UseTamilMVPaginatedResult {
  const [currentPage, setCurrentPage] = useState<number>(initialPage);
  const [items, setItems] = useState<GroupedItem[]>([]);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadPage = useCallback(
    async (page: number, forceRefresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchTamilMVCategoryPage(language, category, page, forceRefresh);
        setItems(res.items);
        setTotalPages((prev) => (res.totalPages > 1 ? res.totalPages : prev));
        setCurrentPage(res.currentPage);
      } catch (err: any) {
        setError(err?.message || `Failed to load page ${page}`);
      } finally {
        setLoading(false);
      }
    },
    [language, category]
  );

  useEffect(() => {
    loadPage(currentPage, false);
  }, [currentPage, loadPage]);

  const goToPage = useCallback((page: number) => {
    setCurrentPage(page);
  }, []);

  const refresh = useCallback(() => {
    loadPage(currentPage, true);
  }, [currentPage, loadPage]);

  return {
    items,
    currentPage,
    totalPages,
    loading,
    error,
    goToPage,
    refresh,
  };
}

// ─── Backward-compatible wrappers for Web Series ───────────────────────────

export type WebSeriesPageResult = CategoryPageResult;
export type UseWebSeriesPaginatedResult = UseTamilMVPaginatedResult;

export const parseWebSeriesPageHtml = (html: string, baseUrl: string) =>
  parseCategoryPageHtml(html, baseUrl, 'tamil', 'series');

export const fetchWebSeriesPage = (
  page: number = 1,
  forceRefresh: boolean = false,
  customBaseUrl?: string
) => fetchTamilMVCategoryPage('tamil', 'series', page, forceRefresh, customBaseUrl);

export const useWebSeriesPaginated = (initialPage: number = 1) =>
  useTamilMVPaginated('tamil', 'series', initialPage);

export function getPaginationItems(currentPage: number, totalPages: number): (number | '...')[] {
  if (totalPages <= 1) return [1];
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  if (currentPage <= 4) {
    return [1, 2, 3, 4, 5, '...', totalPages];
  }

  if (currentPage >= totalPages - 3) {
    return [
      1,
      '...',
      totalPages - 4,
      totalPages - 3,
      totalPages - 2,
      totalPages - 1,
      totalPages,
    ];
  }

  return [
    1,
    '...',
    currentPage - 1,
    currentPage,
    currentPage + 1,
    '...',
    totalPages,
  ];
}

