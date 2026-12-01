import { Paths, Directory, File } from 'expo-file-system';
import { AppState, AppStateStatus, NativeModules, Platform } from 'react-native';
import { getDevHostIp } from '@/clients/stremio';

let isServerStarted = false;
let lastServerDiag = 'not-initialized';
let isLifecycleListenerAttached = false;

/**
 * Pings the embedded or network Stremio server to check if it is responsive.
 */
export async function pingEmbeddedServer(timeoutMs: number = 2000): Promise<boolean> {
  const checkUrl = async (url: string) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const res = await fetch(`${url}/stats.json`, {
            signal: controller.signal,
            headers: { Accept: '*/*' },
          });
          if (res.ok || res.status < 500) {
            return true;
          }
        } finally {
          clearTimeout(timer);
        }
      } catch {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 400));
        }
      }
    }
    return false;
  };

  const isLocalOk = await checkUrl('http://127.0.0.1:11470');
  if (isLocalOk) return true;

  const devIp = getDevHostIp();
  if (devIp) {
    return await checkUrl(`http://${devIp}:11470`);
  }
  return false;
}

/**
 * Safely starts the embedded Node.js Stremio streaming server if running
 * in an environment with native nodejs-mobile compiled in (e.g. custom dev build or release APK/IPA).
 * In Expo Go, native nodejs-mobile is absent, so this warns gracefully instead of crashing.
 */
export function startEmbeddedNodeServer(): boolean {
  console.log('[StremioServerManager] 1. startEmbeddedNodeServer called, isServerStarted:', isServerStarted);
  setupServerLifecycleListener();

  if (isServerStarted) {
    console.log('[StremioServerManager] Server already started flag is true');
    return true;
  }

  try {
    const { RNNodeJsMobile } = NativeModules;
    console.log('[StremioServerManager] 2. NativeModules.RNNodeJsMobile exists:', !!RNNodeJsMobile);
    if (!RNNodeJsMobile) {
      lastServerDiag = 'RNNodeJsMobile missing from APK';
      console.warn(
        '[StremioServerManager] Native nodejs-mobile is not compiled in the current environment (e.g. Expo Go). ' +
        'Run "npm run server" in a terminal on your computer or build a native dev client (npx expo run:android / run:ios).'
      );
      return false;
    }

    console.log('[StremioServerManager] 3. Requiring nodejs-mobile-react-native module...');
    const nodejs = require('nodejs-mobile-react-native');
    try {
      if (nodejs?.channel?.addListener) {
        nodejs.channel.addListener('message', (msg: any) => {
          lastServerDiag = String(msg);
        });
      }
    } catch {}
    console.log('[StremioServerManager] 4. Calling nodejs.start("wrapper.js")...');
    nodejs.start('wrapper.js');
    isServerStarted = true;
    lastServerDiag = 'nodejs.start(wrapper.js) called';
    console.log('[StremioServerManager] 5. Embedded Stremio server started successfully on 127.0.0.1:11470');
    return true;
  } catch (err: any) {
    console.error('[StremioServerManager] ❌ ERROR starting embedded node server:', err?.message || err, err?.stack);
    return false;
  }
}

/**
 * Verifies if the embedded server is responding, and starts it if not already started.
 */
export async function ensureEmbeddedServerRunning(maxWaitMs: number = 8000): Promise<boolean> {
  startEmbeddedNodeServer();
  const startTime = Date.now();
  while (Date.now() - startTime < maxWaitMs) {
    if (await pingEmbeddedServer(1200)) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 600));
  }
  return false;
}

/**
 * Listens for app state transitions (lock/unlock, background/foreground).
 * Automatically ensures the embedded server is ready when resuming to active.
 */
export function setupServerLifecycleListener(): void {
  if (isLifecycleListenerAttached) return;
  isLifecycleListenerAttached = true;

  let previousState = AppState.currentState;
  AppState.addEventListener('change', async (nextState: AppStateStatus) => {
    if (
      (previousState === 'background' || previousState === 'inactive') &&
      nextState === 'active'
    ) {
      console.log('[StremioServerManager] App resumed to active, ensuring embedded server...');
      ensureEmbeddedServerRunning();
    }
    previousState = nextState;
  });
}

export function getEmbeddedServerDiagnostic(): string {
  try {
    const { RNNodeJsMobile } = NativeModules;
    if (RNNodeJsMobile && typeof RNNodeJsMobile.getNativeError === 'function') {
      const nativeErr = RNNodeJsMobile.getNativeError();
      if (nativeErr) return `native: ${nativeErr}`;
    }
  } catch {}
  try {
    const hasProjDir = new Directory(Paths.document, 'nodejs-project').exists;
    const hasWrapper = new File(Paths.document, 'nodejs-project', 'wrapper.js').exists;
    const hasServer = new File(Paths.document, 'nodejs-project', 'server.js').exists;
    const hasDataDir = new Directory(Paths.document, 'stremio-data').exists;
    return `${lastServerDiag} | proj:${hasProjDir} wrap:${hasWrapper} srv:${hasServer} data:${hasDataDir}`;
  } catch (e: any) {
    return `${lastServerDiag} | fsErr:${e?.message || e}`;
  }
}
