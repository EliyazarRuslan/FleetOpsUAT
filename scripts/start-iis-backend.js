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

function copyDir(source, target) {
  if (!fs.existsSync(source)) return;
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true });
}

function ensureStandaloneAssets() {
  copyDir(NEXT_STATIC_SOURCE, NEXT_STATIC_TARGET);
  copyDir(PUBLIC_SOURCE, PUBLIC_TARGET);
}

function startNext() {
  if (!fs.existsSync(STANDALONE_SERVER)) {
    console.error(
      '[iis-backend] .next/standalone/server.js not found. Run `npm run build` first.',
    );
    process.exit(1);
  }
  log(`spawning Next standalone on 127.0.0.1:${INTERNAL_PORT}`);
  const child = spawn(process.execPath, [STANDALONE_SERVER], {
    cwd: path.dirname(STANDALONE_SERVER),
    env: {
      ...process.env,
      PORT: String(INTERNAL_PORT),
      HOSTNAME: '127.0.0.1',
      NODE_ENV: 'production',
    },
    stdio: 'inherit',
  });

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
