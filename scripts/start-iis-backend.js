/* eslint-disable @typescript-eslint/no-require-imports -- operational CommonJS script (not part of the Next.js bundle) */
/**
 * Backend launcher for running FleetOps BEHIND IIS (ARR reverse proxy).
 *
 *   IIS (HTTPS :443, fleetops.goldbell.com.sg) ──HTTP──▶ this process :4011
 *
 * IIS terminates TLS with the IT-issued cert, so this process serves plain
 * HTTP on 127.0.0.1 only (never exposed directly). Use scripts/start-https.js
 * instead if you want the Node process to own TLS with the self-signed cert.
 *
 * Override the port with INTERNAL_PORT (must match iis/web.config, default 4011).
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const INTERNAL_PORT = parseInt(process.env.INTERNAL_PORT || '4011', 10);
const ROOT_DIR = path.join(__dirname, '..');
const ROOT_ENV = path.join(ROOT_DIR, '.env');
const ROOT_ENV_LOCAL = path.join(ROOT_DIR, '.env.local');
const STANDALONE_ENV = path.join(ROOT_DIR, '.next', 'standalone', '.env');
const STANDALONE_ENV_LOCAL = path.join(ROOT_DIR, '.next', 'standalone', '.env.local');
const STANDALONE_SERVER = path.join(
  __dirname,
  '..',
  '.next',
  'standalone',
  'server.js',
);
const NEXT_STATIC_SOURCE = path.join(__dirname, '..', '.next', 'static');
const NEXT_STATIC_TARGET = path.join(
  __dirname,
  '..',
  '.next',
  'standalone',
  '.next',
  'static',
);
const PUBLIC_SOURCE = path.join(__dirname, '..', 'public');
const PUBLIC_TARGET = path.join(
  __dirname,
  '..',
  '.next',
  'standalone',
  'public',
);

function log(msg) {
  console.log(`[iis-backend] ${msg}`);
}

/**
 * Fill empty process.env keys from an env file without expanding `$VARS`.
 * Values are never logged. Call with `.env.local` first so it has Next's
 * documented precedence over `.env`.
 */
function applyEnvFile(target, envFile) {
  if (!fs.existsSync(envFile)) return;
  const text = fs.readFileSync(envFile, 'utf8');
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!String(target[key] ?? '').trim()) {
      target[key] = val;
    }
  }
}

function copyDir(source, target) {
  if (!fs.existsSync(source)) return;
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true });
}

/**
 * `copyDir(public → standalone)` wipes standalone/public. Junction the
 * persistent repo stores so rebuilds do not delete uploaded photos.
 */
function linkPersistent(source, target, label) {
  fs.mkdirSync(source, { recursive: true });
  try {
    fs.rmSync(target, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  try {
    fs.symlinkSync(source, target, 'junction');
    log(`linked ${label} → standalone (persistent)`);
  } catch (err) {
    fs.mkdirSync(target, { recursive: true });
    fs.cpSync(source, target, { recursive: true });
    log(
      `${label} junction failed (${err && err.message ? err.message : err}); copied instead`,
    );
  }
}

function ensureStandaloneAssets() {
  copyDir(NEXT_STATIC_SOURCE, NEXT_STATIC_TARGET);
  copyDir(PUBLIC_SOURCE, PUBLIC_TARGET);
  linkPersistent(
    path.join(PUBLIC_SOURCE, 'uploads'),
    path.join(PUBLIC_TARGET, 'uploads'),
    'public/uploads',
  );
  linkPersistent(
    path.join(ROOT_DIR, 'storage'),
    path.join(ROOT_DIR, '.next', 'standalone', 'storage'),
    'storage',
  );
  if (fs.existsSync(ROOT_ENV)) {
    fs.copyFileSync(ROOT_ENV, STANDALONE_ENV);
    log('synced .env → .next/standalone/.env');
  }
  if (fs.existsSync(ROOT_ENV_LOCAL)) {
    fs.copyFileSync(ROOT_ENV_LOCAL, STANDALONE_ENV_LOCAL);
    log('synced .env.local → .next/standalone/.env.local');
  }
}

function startNext() {
  if (!fs.existsSync(STANDALONE_SERVER)) {
    console.error(
      '[iis-backend] .next/standalone/server.js not found. Run `npm run build` first.',
    );
    process.exit(1);
  }
  log(`spawning Next standalone on 127.0.0.1:${INTERNAL_PORT}`);
  // IMPORTANT: do NOT use stdio:'inherit'. A full stdout pipe freezes Next.js
  // (same fix as scripts/start-https.js).
  const childEnv = {
    ...process.env,
    PORT: String(INTERNAL_PORT),
    HOSTNAME: '127.0.0.1',
    NODE_ENV: 'production',
    FILE_STORAGE_ROOT: path.join(ROOT_DIR, 'storage'),
    UPLOADS_ROOT: path.join(PUBLIC_SOURCE, 'uploads'),
  };
  applyEnvFile(childEnv, ROOT_ENV_LOCAL);
  applyEnvFile(childEnv, ROOT_ENV);
  const openaiSet = Boolean(String(childEnv.OPENAI_API_KEY ?? '').trim());
  const anthropicSet = Boolean(String(childEnv.ANTHROPIC_API_KEY ?? '').trim());
  log(`LLM keys: openai=${openaiSet ? 'set' : 'missing'} anthropic=${anthropicSet ? 'set' : 'missing'}`);
  const child = spawn(process.execPath, [STANDALONE_SERVER], {
    cwd: path.dirname(STANDALONE_SERVER),
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const logDir = path.join(ROOT_DIR, 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  const logFile = path.join(logDir, 'iis-backend.log');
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
    console.error(
      `[iis-backend] Next process exited (code=${code} signal=${signal}).`,
    );
    process.exit(code == null ? 1 : code);
  });

  return child;
}

ensureStandaloneAssets();
startNext();
