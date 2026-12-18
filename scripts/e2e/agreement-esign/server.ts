/**
 * Production build + `next start` with the feature flags on — the service
 * worker and offline queue only run in a production build (see
 * ServiceWorkerRegister.tsx). The server runs detached; its pid and log live
 * in the kit dir / proof logs. `stop` kills the whole process group.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parse as parseEnv } from 'dotenv';
import { BASE_URL, KIT_DIR, PORT, PROOF_DIR, RUN_ENV, SERVER_LOG, ensureDirs } from './env';

const PID_FILE = path.join(KIT_DIR, 'server.pid');
const BUILD_STAMP = path.join(KIT_DIR, 'build-flags.json');

const SECRET_FILE = path.join(KIT_DIR, 'mobile-jwt-secret');

/**
 * A production start refuses to run without a separate mobile JWT secret
 * (src/lib/jwt-secrets.ts). `.env.local` is a dev file without one, so the kit
 * makes a random local-only secret per checkout (mode 600, git-ignored).
 */
function mobileSecret(): string {
  if (!fs.existsSync(SECRET_FILE)) fs.writeFileSync(SECRET_FILE, randomBytes(48).toString('base64url'), { mode: 0o600 });
  return fs.readFileSync(SECRET_FILE, 'utf8').trim();
}

/** `.env.local` values for the standalone server, which reads no env files of its own here. */
function localEnv(): Record<string, string> {
  const file = path.join(process.cwd(), '.env.local');
  return fs.existsSync(file) ? parseEnv(fs.readFileSync(file)) : {};
}

function env(): NodeJS.ProcessEnv {
  return { ...process.env, ...localEnv(), ...RUN_ENV, MOBILE_JWT_SECRET: mobileSecret(), NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' };
}

/** `next build --webpack` with NEXT_PUBLIC_* baked in; logs to proof/…/logs/build.log. */
export function build(): void {
  ensureDirs();
  const log = path.join(PROOF_DIR, 'logs', 'build.log');
  const res = spawnSync('npx', ['next', 'build', '--webpack'], { env: env(), encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  fs.writeFileSync(log, `${res.stdout ?? ''}\n${res.stderr ?? ''}\nexit=${res.status}\n`);
  if (res.status !== 0) throw new Error(`next build failed (exit ${res.status}) — see ${log}`);
  // Record exactly what was built: HEAD plus any uncommitted change to tracked app files.
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const dirty = spawnSync('git', ['diff', '--stat', '--', '.', ':(exclude)scripts/e2e', ':(exclude)AGENTS.md', ':(exclude).gitignore', ':(exclude)package.json'], { encoding: 'utf8' }).stdout.trim();
  const stamp = { builtAt: new Date().toISOString(), head, uncommittedAppChanges: dirty || 'none', flags: Object.fromEntries(Object.entries(RUN_ENV).filter(([k]) => k.startsWith('NEXT_PUBLIC_'))) };
  fs.writeFileSync(BUILD_STAMP, JSON.stringify(stamp, null, 2));
  fs.writeFileSync(path.join(PROOF_DIR, 'logs', 'build-stamp.json'), JSON.stringify(stamp, null, 2));
  console.log(`build ok → ${log}`);
}

const STANDALONE = path.join(process.cwd(), '.next', 'standalone');

/** Standalone output omits static chunks and public/; link them in like start-http.js copies them. */
function linkStandaloneAssets(): void {
  const pairs: Array<[string, string]> = [
    [path.join(process.cwd(), '.next', 'static'), path.join(STANDALONE, '.next', 'static')],
    [path.join(process.cwd(), 'public'), path.join(STANDALONE, 'public')],
  ];
  for (const [src, dest] of pairs) {
    if (fs.existsSync(dest)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.symlinkSync(src, dest, 'dir');
  }
}

async function waitUp(timeoutMs = 90_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`, { signal: AbortSignal.timeout(3000) }).catch(() => fetch(`${BASE_URL}/m/login`));
      if (res.status < 500) return;
    } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 1000));
  }
  throw new Error(`server did not answer on ${BASE_URL} — see ${SERVER_LOG}`);
}

export async function start(): Promise<void> {
  ensureDirs();
  if (running()) { console.log(`already running (pid ${fs.readFileSync(PID_FILE, 'utf8')}) on ${BASE_URL}`); return; }
  if (!fs.existsSync(BUILD_STAMP)) throw new Error('no flagged build yet — run "build" first');
  linkStandaloneAssets();
  const out = fs.openSync(SERVER_LOG, 'a');
  // The deployed shape (scripts/start-http.js): node .next/standalone/server.js.
  const child = spawn(process.execPath, [path.join(STANDALONE, 'server.js')], {
    env: { ...env(), PORT: String(PORT), HOSTNAME: '127.0.0.1' }, cwd: STANDALONE, detached: true, stdio: ['ignore', out, out],
  });
  child.unref();
  fs.writeFileSync(PID_FILE, String(child.pid));
  await waitUp();
  console.log(`server up on ${BASE_URL} (pid ${child.pid}, log ${SERVER_LOG})`);
}

function running(): boolean {
  if (!fs.existsSync(PID_FILE)) return false;
  const pid = Number(fs.readFileSync(PID_FILE, 'utf8'));
  try { process.kill(pid, 0); return true; } catch { return false; }
}

export function stop(): void {
  if (!fs.existsSync(PID_FILE)) { console.log('not running'); return; }
  const pid = Number(fs.readFileSync(PID_FILE, 'utf8'));
  try { process.kill(-pid, 'SIGTERM'); } catch (e) { console.error('[e2e-agr] stop:', (e as Error).message); }
  fs.rmSync(PID_FILE, { force: true });
  console.log(`stopped pid group ${pid}`);
}
