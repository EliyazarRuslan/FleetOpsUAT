/* eslint-disable @typescript-eslint/no-require-imports -- operational CommonJS script (not part of the Next.js bundle) */
/**
 * Plain-HTTP front door for FleetOps UAT.
 *
 *   http://fleetopsuat.goldbell.com.sg:4010  ──▶  Next standalone on 0.0.0.0:PORT
 *
 * Use this when users access the app over HTTP (no TLS termination at Node).
 * For HTTPS with a self-signed cert, use scripts/start-https.js instead.
 * For IIS/ARR TLS termination, use scripts/start-iis-backend.js on :4011.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT_DIR = path.join(__dirname, '..');
const ROOT_ENV = path.join(ROOT_DIR, '.env');
const STANDALONE_ENV = path.join(ROOT_DIR, '.next', 'standalone', '.env');

require('dotenv').config({ path: ROOT_ENV });
const PORT = parseInt(process.env.PORT || '4010', 10);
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

function log(msg) {
  console.log(`[http] ${msg}`);
}

function copyDir(source, target) {
  if (!fs.existsSync(source)) return;
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true });
}

function ensureStandaloneAssets() {
  copyDir(NEXT_STATIC_SOURCE, NEXT_STATIC_TARGET);
  copyDir(PUBLIC_SOURCE, PUBLIC_TARGET);
  if (fs.existsSync(ROOT_ENV)) {
    fs.copyFileSync(ROOT_ENV, STANDALONE_ENV);
    log('synced .env → .next/standalone/.env');
  }
}

function startNext() {
  if (!fs.existsSync(STANDALONE_SERVER)) {
    console.error('[http] .next/standalone/server.js not found. Run `npm run build` first.');
    process.exit(1);
  }

  log(`spawning Next standalone on 0.0.0.0:${PORT}`);
  const child = spawn(process.execPath, [STANDALONE_SERVER], {
    cwd: path.dirname(STANDALONE_SERVER),
    env: {
      ...process.env,
      PORT: String(PORT),
      HOSTNAME: '0.0.0.0',
      NODE_ENV: 'production',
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
      logStream.write(chunk);
      process.stdout.write(chunk);
    });
  };
  drain(child.stdout);
  drain(child.stderr);

  child.on('exit', (code, signal) => {
    console.error(`[http] Next process exited (code=${code} signal=${signal}).`);
    process.exit(code == null ? 1 : code);
  });

  log(`HTTP listening on http://0.0.0.0:${PORT}`);
  log(`Try  http://localhost:${PORT}  or  http://fleetopsuat.goldbell.com.sg:${PORT}`);

  return child;
}

function startAuxiliaryServer() {
  if (!fs.existsSync(TSX_CLI)) {
    console.warn('[http] tsx CLI not found; Socket.io + fleet cron will not start.');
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

  const logDir = path.join(__dirname, '..', 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  const logFile = path.join(logDir, 'socket-cron.log');
  const logStream = fs.createWriteStream(logFile, { flags: 'a' });
  log(`socket/cron logs → ${logFile}`);

  const drain = (stream) => {
    stream.on('data', (chunk) => {
      logStream.write(chunk);
      process.stdout.write(chunk);
    });
  };
  drain(child.stdout);
  drain(child.stderr);

  child.on('exit', (code, signal) => {
    console.error(
      `[http] Socket/cron process exited (code=${code} signal=${signal}). Realtime updates and scheduled imports are down.`,
    );
  });

  return child;
}

ensureStandaloneAssets();
const child = startNext();
const auxChild = startAuxiliaryServer();

const shutdown = () => {
  log('shutting down');
  child.kill();
  if (auxChild) auxChild.kill();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
