/**
 * Playwright plumbing for the journeys: an office context (desktop 1440) and
 * a phone context (390 wide, touch, video), real logins, screenshots into
 * proof/, file drag-and-drop through real DragEvents, and signature strokes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from 'playwright';
import { BASE_URL, KIT_DIR, PROOF_DIR, type KitState } from './env';

export const SHOTS = path.join(PROOF_DIR, 'screens');
export const VIDEOS = path.join(PROOF_DIR, 'video');

export interface Log { (line: string): void }

export function journeyLog(name: string): Log {
  fs.mkdirSync(path.join(PROOF_DIR, 'logs'), { recursive: true });
  const file = path.join(PROOF_DIR, 'logs', `${name}.log`);
  return (line: string) => {
    const stamped = `${new Date().toISOString()} ${line}`;
    fs.appendFileSync(file, stamped + '\n');
    console.log(`[${name}] ${line}`);
  };
}

export async function launch(): Promise<Browser> {
  return chromium.launch({ headless: true });
}

/** Records console errors, failed requests and every API response status for the log. */
export function watch(page: Page, log: Log, tag: string): void {
  page.on('console', m => { if (m.type() === 'error') log(`${tag} console.error: ${m.text().slice(0, 300)}`); });
  page.on('pageerror', e => log(`${tag} pageerror: ${e.message.slice(0, 300)}`));
  page.on('response', r => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/') && !u.pathname.startsWith('/api/vitals')) log(`${tag} ${r.request().method()} ${u.pathname} → ${r.status()}`);
  });
  page.on('requestfailed', r => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/')) log(`${tag} FAILED ${r.method()} ${u.pathname} (${r.failure()?.errorText})`);
  });
}

export async function officeContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: BASE_URL, acceptDownloads: true, timezoneId: 'Asia/Singapore', storageState: savedAuth('office') });
}

export async function phoneContext(browser: Browser, videoName?: string): Promise<BrowserContext> {
  const dir = videoName ? path.join(VIDEOS, videoName) : undefined;
  if (dir) fs.mkdirSync(dir, { recursive: true });
  return browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    baseURL: BASE_URL, timezoneId: 'Asia/Singapore', acceptDownloads: true, storageState: savedAuth('phone'),
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36',
    ...(dir ? { recordVideo: { dir, size: { width: 390, height: 844 } } } : {}),
  });
}

export async function shot(page: Page, name: string, opts: { fullPage?: boolean; locator?: Locator } = {}): Promise<string> {
  fs.mkdirSync(SHOTS, { recursive: true });
  const file = path.join(SHOTS, `${name}.png`);
  if (opts.locator) await opts.locator.screenshot({ path: file });
  else await page.screenshot({ path: file, fullPage: opts.fullPage ?? false });
  return file;
}

const AUTH = (who: 'office' | 'phone') => path.join(KIT_DIR, `auth-${who}.json`);

/**
 * Signs in once and saves the session (cookie + localStorage + IndexedDB) under
 * the kit dir; later contexts reuse it. The login route is IP rate-limited, so
 * signing in per journey trips 429s.
 */
export async function signedIn(ctx: BrowserContext, who: 'office' | 'phone', state: KitState, log?: Log): Promise<Page> {
  const page = await ctx.newPage();
  if (log) watch(page, log, who);
  const probe = who === 'office' ? '/api/auth/me' : '/api/mobile/notifications';
  // A JSON page on the origin: lets the probe read localStorage without an app redirect racing it.
  await page.goto('/api/health');
  const ok = await page.evaluate(async ({ probe, who }) => {
    const t = who === 'phone' ? window.localStorage.getItem('fleetops_mobile_token') : null;
    const res = await fetch(probe, { headers: t ? { Authorization: `Bearer ${t}` } : undefined, credentials: 'same-origin' });
    return res.ok;
  }, { probe, who });
  if (!ok) {
    if (who === 'office') await loginOffice(page, state); else await loginPhone(page, state);
    await ctx.storageState({ path: AUTH(who), indexedDB: true });
    log?.(`${who}: signed in with the login form, session saved`);
  } else {
    log?.(`${who}: reused saved session`);
  }
  return page;
}

export function savedAuth(who: 'office' | 'phone'): string | undefined {
  return fs.existsSync(AUTH(who)) ? AUTH(who) : undefined;
}

export async function loginOffice(page: Page, state: KitState): Promise<void> {
  await page.goto('/login');
  await page.locator('#login-email').fill(state.office.email);
  await page.locator('#login-password').fill(state.office.password);
  await page.locator('button[type=submit]').click();
  await page.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 30_000 });
}

export async function loginPhone(page: Page, state: KitState): Promise<void> {
  await page.goto('/m/login');
  await page.locator('input[type=email]').fill(state.ccr.email);
  await page.locator('input[type=password], input[autocomplete=current-password]').first().fill(state.ccr.password);
  await page.locator('button[type=submit]').click();
  await page.waitForURL(u => !u.pathname.startsWith('/m/login'), { timeout: 30_000 });
}

/** Drops files on `target` through real dragenter/dragover/drop events carrying a DataTransfer. */
export async function dropFiles(page: Page, target: Locator, files: string[], onHover?: () => Promise<void>): Promise<void> {
  const payload = files.map(f => ({ name: path.basename(f), b64: fs.readFileSync(f).toString('base64') }));
  const dt = await page.evaluateHandle(items => {
    const transfer = new DataTransfer();
    for (const it of items) {
      const bin = Uint8Array.from(atob(it.b64), c => c.charCodeAt(0));
      transfer.items.add(new File([bin], it.name, { type: 'application/pdf' }));
    }
    return transfer;
  }, payload);
  await target.dispatchEvent('dragenter', { dataTransfer: dt });
  await target.dispatchEvent('dragover', { dataTransfer: dt });
  if (onHover) await onHover();
  await target.dispatchEvent('drop', { dataTransfer: dt });
  await dt.dispose();
}

/** Draws a signature-like scribble across `canvas` with pointer strokes. */
export async function drawSignature(page: Page, canvas: Locator): Promise<void> {
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('signature canvas not visible');
  const at = (fx: number, fy: number) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });
  const strokes: Array<Array<[number, number]>> = [
    [[0.1, 0.7], [0.15, 0.3], [0.2, 0.65], [0.25, 0.35], [0.3, 0.7], [0.36, 0.4], [0.42, 0.62]],
    [[0.45, 0.55], [0.5, 0.3], [0.55, 0.7], [0.62, 0.35], [0.7, 0.65], [0.78, 0.45], [0.88, 0.5]],
    [[0.2, 0.8], [0.5, 0.78], [0.85, 0.75]],
  ];
  for (const s of strokes) {
    const first = at(...s[0]);
    await page.mouse.move(first.x, first.y);
    await page.mouse.down();
    for (const p of s.slice(1)) {
      const q = at(...p);
      await page.mouse.move(q.x, q.y, { steps: 6 });
    }
    await page.mouse.up();
  }
}
