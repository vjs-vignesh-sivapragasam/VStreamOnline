// wrapper.js
const path = require('path');
const fs = require('fs');
const os = require('os');

// 1. Intercept process.exit so embedded Node.js NEVER terminates the host app
process.exit = function (code) {
  console.warn('[NODEJS-MOBILE] Prevented process.exit(' + code + ') from terminating the host app!');
};

// 2. Catch all unhandled exceptions so Node doesn't trigger default process termination
process.on('uncaughtException', (err) => {
  console.error('[NODEJS-MOBILE-UNCAUGHT-EXCEPTION]', err && err.stack ? err.stack : err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[NODEJS-MOBILE-UNHANDLED-REJECTION]', reason);
});

// 3. Load rn-bridge first so we can resolve Android/iOS writable app data directory
let rnBridge = null;
try {
  rnBridge = require('rn-bridge');
  console.log('[NODEJS-MOBILE] rn-bridge initialized');
  try { rnBridge.channel.send('wrapper:rn-bridge-ok'); } catch {}
} catch (e) {
  // Ignored when running on desktop via `npm run server`
}

// 4. Configure safe writable paths (on Android process.cwd() is '/', which is read-only)
try {
  let baseDir = __dirname;
  if (rnBridge && rnBridge.app && typeof rnBridge.app.datadir === 'function') {
    const mobileDataDir = rnBridge.app.datadir();
    if (mobileDataDir) {
      baseDir = mobileDataDir;
    }
  } else if (process.cwd() && process.cwd() !== '/') {
    baseDir = process.cwd();
  }

  const appDataDir = path.join(baseDir, 'stremio-data');
  const tmpDir = path.join(baseDir, 'stremio-tmp');

  if (!fs.existsSync(appDataDir)) fs.mkdirSync(appDataDir, { recursive: true });
  if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

  process.env.APP_PATH = appDataDir;
  process.env.HOME = appDataDir;
  process.env.TMPDIR = tmpDir;
  // Disable SSDP casting multicast to prevent EADDRNOTAVAIL crashes on local networks
  process.env.CASTING_DISABLED = '1';
  os.tmpdir = () => tmpDir;
  os.homedir = () => appDataDir;
  const origNetworkInterfaces = os.networkInterfaces;
  os.networkInterfaces = function () {
    try {
      return origNetworkInterfaces.call(os);
    } catch (e) {
      return {};
    }
  };

  if (rnBridge) {
    try {
      process.chdir(appDataDir);
    } catch {}
  }
} catch (e) {
  console.warn('[NODEJS-MOBILE] Could not initialize writable directories:', e);
}

// 5. Free up port 11472 if occupied by a stale previous process on desktop/dev environment
try {
  if (!rnBridge) {
    const { execSync } = require('child_process');
    if (process.platform === 'win32') {
      const netstatOutput = execSync('netstat -ano -p tcp', {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      for (const line of netstatOutput.split('\n')) {
        if (line.includes(':11472') && line.includes('LISTENING')) {
          const parts = line.trim().split(/\s+/);
          const pid = parseInt(parts[parts.length - 1], 10);
          if (pid && pid !== process.pid) {
            console.log(`[wrapper] Port 11472 is in use by stale PID ${pid}. Freeing port...`);
            try {
              execSync(`taskkill /F /PID ${pid}`, { stdio: 'ignore' });
            } catch {}
          }
        }
      }
    } else {
      try {
        const pid = execSync('lsof -ti:11472', {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
        if (pid && parseInt(pid, 10) !== process.pid) {
          console.log(`[wrapper] Port 11472 is in use by stale PID ${pid}. Freeing port...`);
          execSync(`kill -9 ${pid}`, { stdio: 'ignore' });
        }
      } catch {}
    }
  }
} catch (err) {}

// 6. Lazy-load YouTube streaming engine on first /yt/* request so Stremio binds port 11470 immediately
let ytHandler = null;
function getYtHandler() {
  if (ytHandler) return ytHandler;
  try {
    const ytModule = require('./yt-engine.bundle.js');
    if (ytModule && ytModule.server) {
      ytHandler = ytModule.server.listeners('request')[0];
      console.log('[NODEJS-MOBILE] yt-engine loaded and ready');
    }
  } catch (e) {
    console.warn('[NODEJS-MOBILE] Could not start yt-engine:', e);
  }
  return ytHandler;
}

// 7. Route /yt/* requests directly through Stremio server (port 11470)
const http = require('http');
const originalCreateServer = http.createServer;
http.createServer = function (requestListener) {
  return originalCreateServer.call(this, (req, res) => {
    if (req.url && req.url.startsWith('/yt/')) {
      const handler = getYtHandler();
      if (handler) {
        return handler(req, res);
      }
      res.writeHead(503, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ error: 'YouTube engine initializing, please retry' }));
      return;
    }
    if (requestListener) {
      return requestListener(req, res);
    }
  });
};

// 7b. Shim Stremio's android_bridge linkedBinding so server.js does not crash inside nodejs-mobile on Android
if (typeof process._linkedBinding === 'function') {
  const origLinkedBinding = process._linkedBinding.bind(process);
  process._linkedBinding = function (name) {
    if (name === 'android_bridge') {
      return null;
    }
    return origLinkedBinding(name);
  };
}

// 8. Start Stremio streaming server safely
try {
  console.log('[NODEJS-MOBILE] Loading embedded server.js...');
  require('./server.js');
  console.log('[NODEJS-MOBILE] server.js initialized successfully');
  try { if (rnBridge && rnBridge.channel) rnBridge.channel.send('wrapper:server-loaded'); } catch {}
} catch (e) {
  console.warn('[NODEJS-MOBILE] Could not start server.js:', e);
  try { if (rnBridge && rnBridge.channel) rnBridge.channel.send('wrapper:server-err:' + (e && e.message ? e.message : String(e))); } catch {}
}
