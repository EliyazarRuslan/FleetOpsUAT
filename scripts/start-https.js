/* eslint-disable @typescript-eslint/no-require-imports -- operational CommonJS script (not part of the Next.js bundle) */
/**
 * HTTPS front door for FleetOps.
 *
 *  External        Internal
 *  ────────        ────────
 *  HTTPS :PORT ──▶ Next standalone server on 127.0.0.1:INTERNAL_PORT
 *
 *  Self-signed cert lives in certs/fleetops.{cert,key}.pem.
 *  Pass PORT / INTERNAL_PORT / CERT_PATH / KEY_PATH env vars to override.
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawn } = require('child_process');
const httpProxy = require('http-proxy');

const ROOT_DIR = path.join(__dirname, '..');
const ROOT_ENV = path.join(ROOT_DIR, '.env');
const STANDALONE_ENV = path.join(ROOT_DIR, '.next', 'standalone', '.env');

// Load project-root .env into this process so spawned standalone inherits
// runtime secrets (LTA_DATAMALL_KEY, DB_*, etc.) via ...process.env.
require('dotenv').config({ path: ROOT_ENV });

const PORT = parseInt(process.env.PORT || '4010', 10);
const INTERNAL_PORT = parseInt(process.env.INTERNAL_PORT || '4011', 10);
const CERT_PATH =
  process.env.TLS_CERT_PATH ||
  path.join(__dirname, '..', 'certs', 'fleetops.cert.pem');
const KEY_PATH =
  process.env.TLS_KEY_PATH ||
  path.join(__dirname, '..', 'certs', 'fleetops.key.pem');
const STANDALONE_SERVER = path.join(
  __dirname,
  '..',
  '.next',
  'standalone',
  'server.js',
);
const NEXT_STATIC_SOURCE = path.join(__dirname, '..', '.next', 'static');
const NEXT_STATIC_TARGET = path.join(__dirname, '..', '.next', 'standalone', '.next', 'static');
const PUBLIC_SOURCE = path.join(__dirname, '..', 'public');
const PUBLIC_TARGET = path.join(__dirname, '..', '.next', 'standalone', 'public');
const AUX_SERVER = path.join(__dirname, '..', 'server.ts');
const TSX_CLI = require.resolve('tsx/cli');
const SOCKET_PORT = parseInt(process.env.SOCKET_PORT || '3002', 10);

function log(msg) {
  console.log(`[https] ${msg}`);
}

function loadCert() {
  if (!fs.existsSync(CERT_PATH) || !fs.existsSync(KEY_PATH)) {
    console.error(
      '[https] Cert files not found. Run `node scripts/generate-cert.js` first.',
    );
    process.exit(1);
  }
  return {
    cert: fs.readFileSync(CERT_PATH),
    key: fs.readFileSync(KEY_PATH),
  };
}

function copyDir(source, target) {
  if (!fs.existsSync(source)) return;
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true });
}

/**
 * Keep runtime photo uploads across restarts. `copyDir(public → standalone)`
 * wipes standalone/public, which used to delete every mobile photo written
 * under cwd/public/uploads. Junction the persistent project store instead.
 */
function linkPersistentUploads() {
  const persistentUploads = path.join(PUBLIC_SOURCE, 'uploads');
  const standaloneUploads = path.join(PUBLIC_TARGET, 'uploads');
  fs.mkdirSync(persistentUploads, { recursive: true });
  try {
    fs.rmSync(standaloneUploads, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  try {
    fs.symlinkSync(persistentUploads, standaloneUploads, 'junction');
    log('linked public/uploads → standalone (persistent)');
  } catch (err) {
    fs.mkdirSync(standaloneUploads, { recursive: true });
    fs.cpSync(persistentUploads, standaloneUploads, { recursive: true });
    log(
      `uploads junction failed (${err && err.message ? err.message : err}); copied instead`,
    );
  }
}

function ensureStandaloneAssets() {
  copyDir(NEXT_STATIC_SOURCE, NEXT_STATIC_TARGET);
  copyDir(PUBLIC_SOURCE, PUBLIC_TARGET);
  linkPersistentUploads();
  const persistentStorage = path.join(ROOT_DIR, 'storage');
  const standaloneStorage = path.join(ROOT_DIR, '.next', 'standalone', 'storage');
  fs.mkdirSync(persistentStorage, { recursive: true });
  try {
    fs.rmSync(standaloneStorage, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  try {
    fs.symlinkSync(persistentStorage, standaloneStorage, 'junction');
    log('linked storage → standalone (persistent)');
  } catch (err) {
    fs.mkdirSync(standaloneStorage, { recursive: true });
    log(`storage junction failed (${err && err.message ? err.message : err}); mkdir only`);
  }
  if (fs.existsSync(ROOT_ENV)) {
    fs.copyFileSync(ROOT_ENV, STANDALONE_ENV);
    log('synced .env → .next/standalone/.env');
  }
}

function startNext() {
  log(`spawning Next standalone on 127.0.0.1:${INTERNAL_PORT}`);
  // IMPORTANT: do NOT use stdio:'inherit'. If the parent terminal stops draining
  // the inherited stdout, the OS pipe buffer fills and the child's console.*
  // calls become BLOCKING synchronous writes — freezing the Next.js event loop
  // so every request hangs. Instead we 'pipe' and continuously drain the child's
  // output into a log file (and mirror to our console), guaranteeing the child
  // can never block on a full pipe.
  const child = spawn(process.execPath, [STANDALONE_SERVER], {
    cwd: path.dirname(STANDALONE_SERVER),
    env: {
      ...process.env,
      PORT: String(INTERNAL_PORT),
      HOSTNAME: '127.0.0.1',
      NODE_ENV: 'production',
      FILE_STORAGE_ROOT: path.join(ROOT_DIR, 'storage'),
      UPLOADS_ROOT: path.join(PUBLIC_SOURCE, 'uploads'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const logDir = path.join(__dirname, '..', 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  const logFile = path.join(logDir, 'standalone.log');
  const logStream = fs.createWriteStream(logFile, { flags: 'a' });
  log(`standalone logs → ${logFile}`);

  const drain = (stream) => {
    stream.on('data', (chunk) => {
      // Persist to file (won't apply the pipe backpressure that freezes the child).
      logStream.write(chunk);
      // Best-effort mirror to our console; if our stdout is slow it only affects
      // the parent, never the already-drained child.
      process.stdout.write(chunk);
    });
  };
  drain(child.stdout);
  drain(child.stderr);

  child.on('exit', (code, signal) => {
    console.error(
      `[https] Next process exited (code=${code} signal=${signal}). Shutting down proxy.`,
    );
    process.exit(code == null ? 1 : code);
  });

  return child;
}

function drainToLog(child, label, logFileName) {
  const logDir = path.join(__dirname, '..', 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  const logFile = path.join(logDir, logFileName);
  const logStream = fs.createWriteStream(logFile, { flags: 'a' });
  log(`${label} logs → ${logFile}`);

  const drain = (stream) => {
    stream.on('data', (chunk) => {
      logStream.write(chunk);
      process.stdout.write(chunk);
    });
  };
  drain(child.stdout);
  drain(child.stderr);
}

function startAuxiliaryServer() {
  if (!fs.existsSync(TSX_CLI)) {
    console.warn('[https] tsx CLI not found; Socket.io + fleet cron will not start.');
    return null;
  }

  log('spawning Socket.io + fleet cron process');
  const child = spawn(process.execPath, [TSX_CLI, AUX_SERVER], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  drainToLog(child, 'socket/cron', 'socket-cron.log');

  child.on('exit', (code, signal) => {
    console.error(
      `[https] Socket/cron process exited (code=${code} signal=${signal}). Realtime updates and scheduled imports are down.`,
    );
  });

  return child;
}

function startProxy() {
  const tls = loadCert();
  const nextProxy = httpProxy.createProxyServer({
    target: {
      protocol: 'http:',
      host: '127.0.0.1',
      port: INTERNAL_PORT,
    },
    xfwd: true,
    changeOrigin: false,
    ws: true,
  });
  const socketProxy = httpProxy.createProxyServer({
    target: {
      protocol: 'http:',
      host: '127.0.0.1',
      port: SOCKET_PORT,
    },
    xfwd: true,
    changeOrigin: false,
    ws: true,
  });

  const setForwardedHttpsHeaders = (proxyReq, req) => {
    proxyReq.setHeader('x-forwarded-proto', 'https');
    proxyReq.setHeader('x-forwarded-host', req.headers.host || '');
    proxyReq.setHeader('x-forwarded-port', String(PORT));
  };
  nextProxy.on('proxyReq', setForwardedHttpsHeaders);
  socketProxy.on('proxyReq', setForwardedHttpsHeaders);

  const onProxyError = (err, req, res) => {
    console.error('[https] proxy error:', err.message);
    // For HTTP requests `res` is a ServerResponse; for WS upgrades it's a raw
    // Socket. Handle both so a failed upstream never leaves a dangling/crashing
    // connection.
    if (res && typeof res.writeHead === 'function') {
      if (!res.headersSent) {
        try {
          res.writeHead(502, { 'Content-Type': 'text/plain' });
          res.end('Upstream unavailable.');
        } catch {
          /* response already torn down */
        }
      }
    } else if (res && typeof res.destroy === 'function') {
      res.destroy(); // WS socket
    }
  };
  nextProxy.on('error', onProxyError);
  socketProxy.on('error', onProxyError);

  /** Serve runtime photos from disk; on miss, fall through to Next
   *  `/api/media/…` so SharePoint-backed uploads still open in-app. */
  const serveUploads = (req, res) => {
    const rawUrl = req.url || '';
    const q = rawUrl.indexOf('?');
    const pathname = decodeURIComponent(q === -1 ? rawUrl : rawUrl.slice(0, q));
    if (!pathname.startsWith('/uploads/')) return false;

    const rel = pathname.slice('/uploads/'.length);
    const segments = rel.split('/').filter(Boolean);
    if (
      segments.length === 0 ||
      segments.some((s) => s === '.' || s === '..' || s.includes('\0'))
    ) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('Bad path');
      return true;
    }

    const root = path.resolve(PUBLIC_SOURCE, 'uploads');
    const fullPath = path.resolve(root, ...segments);
    if (fullPath !== root && !fullPath.startsWith(root + path.sep)) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('Bad path');
      return true;
    }

    fs.readFile(fullPath, (err, data) => {
      if (err) {
        if (err.code === 'ENOENT') {
          // SharePoint-primary (or moved) file — let Next resolve via mapping.
          req.url = `/api/media/${segments.map(encodeURIComponent).join('/')}`;
          nextProxy.web(req, res);
          return;
        }
        console.error('[https] uploads serve failed:', err.message);
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Failed to serve file');
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      const mime =
        {
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.png': 'image/png',
          '.gif': 'image/gif',
          '.webp': 'image/webp',
          '.heic': 'image/heic',
          '.heif': 'image/heif',
          '.pdf': 'application/pdf',
        }[ext] || 'application/octet-stream';
      const headers = {
        'Content-Type': mime,
        'Content-Length': data.length,
        'Cache-Control': 'private, max-age=86400',
      };
      if (ext === '.pdf') {
        headers['Content-Disposition'] = 'inline';
      }
      res.writeHead(200, headers);
      res.end(data);
    });
    return true;
  };

  const server = https.createServer(tls, (req, res) => {
    if (serveUploads(req, res)) return;
    const isSocket = req.url && req.url.startsWith('/socket.io/');
    (isSocket ? socketProxy : nextProxy).web(req, res);
  });

  server.on('upgrade', (req, socket, head) => {
    // A WS client can drop mid-handshake; without this the socket 'error'
    // would be unhandled and crash the process.
    socket.on('error', (err) => console.error('[https] ws socket error:', err.message));
    const isSocket = req.url && req.url.startsWith('/socket.io/');
    (isSocket ? socketProxy : nextProxy).ws(req, socket, head);
  });

  // Malformed HTTP from a client (bad request line, etc). Respond + close,
  // never bubble up as an uncaught exception.
  server.on('clientError', (err, socket) => {
    if (socket.writable) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    } else {
      socket.destroy();
    }
  });

  // TLS handshake failures (cert/protocol mismatch, port scanners, raw probes).
  // Default Node behaviour can surface these as process-level errors — swallow
  // them so a bad TLS client can't take the front door down.
  // Throttle logs: unthrottled console.error on a flooded pipe freezes the
  // proxy event loop (same class of hang as Redis reconnect log storms).
  let lastTlsLogAt = 0;
  let tlsErrorsSuppressed = 0;
  server.on('tlsClientError', (err) => {
    const now = Date.now();
    if (now - lastTlsLogAt < 60_000) {
      tlsErrorsSuppressed += 1;
      return;
    }
    const suppressed =
      tlsErrorsSuppressed > 0 ? ` (+${tlsErrorsSuppressed} suppressed)` : '';
    tlsErrorsSuppressed = 0;
    lastTlsLogAt = now;
    console.error(`[https] tls client error${suppressed}:`, err.message);
  });

  server.listen(PORT, '0.0.0.0', () => {
    log(`HTTPS listening on https://0.0.0.0:${PORT}`);
    log(`Try  https://localhost:${PORT}  or  https://fleetopsuat.goldbell.com.sg:${PORT}`);
  });
}

function waitForUpstream(attempts = 50, intervalMs = 200) {
  return new Promise((resolve, reject) => {
    let tries = 0;
    const http = require('http');
    const tick = () => {
      const req = http.get(
        { host: '127.0.0.1', port: INTERNAL_PORT, path: '/', timeout: 500 },
        (res) => {
          res.resume();
          resolve();
        },
      );
      req.on('error', () => {
        if (++tries >= attempts) {
          reject(new Error(`Next did not become ready on 127.0.0.1:${INTERNAL_PORT}`));
          return;
        }
        setTimeout(tick, intervalMs);
      });
    };
    tick();
  });
}

(async () => {
  ensureStandaloneAssets();
  const child = startNext();
  const auxChild = startAuxiliaryServer();
  try {
    await waitForUpstream();
    log('upstream ready; starting HTTPS proxy');
    startProxy();
  } catch (err) {
    console.error('[https]', err.message);
    child.kill();
    process.exit(1);
  }

  const shutdown = () => {
    log('shutting down');
    child.kill();
    if (auxChild) auxChild.kill();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  // Last-resort guards: the HTTPS front door must stay up. A stray error from a
  // misbehaving connection should be logged, not silently kill the proxy (which
  // would take the whole site offline). The Next standalone child has its own
  // process; if IT dies, child.on('exit') handles shutdown intentionally.
  process.on('uncaughtException', (err) => {
    console.error('[https] uncaughtException (kept alive):', err && err.stack ? err.stack : err);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('[https] unhandledRejection (kept alive):', reason);
  });
})();
