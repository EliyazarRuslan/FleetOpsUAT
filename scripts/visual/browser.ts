import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import type { Browser, BrowserContext, Page, Route, Video } from 'playwright';
import axe from 'axe-core';
import { DEFAULT_THEME_ID, THEMES, themeChrome } from '@/lib/theme/recipes';
import { THEME_PREF_KEY, parseTheme, themeSchema, type ThemePref } from '@/lib/theme/theme';
import { resolveApi, DEFAULT_ROLES, type Scene } from '../guide/scene';
import { FREEZE_CSS, GUIDE_TIME, mintToken, RECHARTS_SETTLE_MS } from '../guide/shoot';
import { finishShift, measureControls, measureStickyHeader, startShift } from './checks';
import { openPicker, sidebar } from './screens';
import type { current } from './service';
import { bootPosition, readThemeFrames, startThemeFrames, summarizeFrames, themeFramesDone } from './themeFrames';

type Service = Awaited<ReturnType<typeof current>>;
export type Shot = { videoFile?: string; keyboard?: boolean; scene: Scene; theme: ThemePref; legacyPalette?: string; delayMe?: number; width: number; height: number; file: string };

async function fixture(page: Page, service: Service, scene: Scene, initial: ThemePref | { palette: string; mode: ThemePref['mode'] }) {
  const errors: string[] = [], writes: ThemePref[] = [], reads: ThemePref[] = [];
  const fallback = new Set<string>();
  let saved = initial;
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text() + ' ' + msg.location().url);
  });
  page.on('pageerror', e => errors.push(e.message));
  await page.routeWebSocket('**/*', ws => {
    const url = new URL(ws.url());
    const dev = url.origin === service.base.replace('http:', 'ws:') && url.pathname.startsWith('/_next/');
    if (dev || url.origin === 'ws://127.0.0.1:' + service.socketPort) ws.connectToServer();
    else { errors.push('Blocked socket ' + url.origin); void ws.close(); }
  });
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    const key = req.method() + ' ' + url.pathname;
    try {
      if (url.origin !== service.base) {
        // Traffic uses external tiles. Keep its markers on a blank, offline map.
        if (req.resourceType() === 'image' && /\.(openstreetmap.org|cartocdn.com)$/.test(url.hostname)) {
          return await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>' });
        }
        errors.push('Blocked external request ' + url.origin);
        return await route.abort();
      }
      if (!url.pathname.startsWith('/api/')) return await route.continue();
      if (url.pathname === '/api/vitals') return await route.fulfill({ status: 204 });
      // Leave only the report list pending until the isolated context closes.
      if (scene.id === 'loading' && url.pathname === '/api/reports') return;
      const res = resolveApi(scene, req.method(), url);
      if (url.pathname === '/api/auth/me') {
        const preference = parseTheme(saved);
        (res.body as {data: {theme: ThemePref}}).data.theme = preference;
        reads.push(preference);
      } else if (url.pathname === '/api/me/nav') {
        res.body = { success: true, mode: 'v2', data: sidebar };
      } else if (key === 'PUT /api/user-preferences' && req.postDataJSON().key === THEME_PREF_KEY) {
        saved = themeSchema.parse(req.postDataJSON().value);
        writes.push(saved);
        res.body = { success: true };
      } else if (res.unmocked) fallback.add(key);
      await route.fulfill({ status: res.status, json: res.body });
    } catch (error) {
      errors.push(key + ': ' + String(error));
      await route.abort().catch(() => undefined);
    }
  });
  return { errors, writes, reads, fallback };
}

async function painted(page: Page, theme: ThemePref) {
  await page.locator('main.dashboard-main').waitFor();
  await page.locator('[role=status][data-status=connected]').waitFor({ state: 'attached' });
  const state = await page.evaluate(defaultId => {
    const root = document.documentElement, style = getComputedStyle(root);
    return {
      theme: { theme: root.dataset.theme ?? defaultId, mode: root.dataset.mode ?? 'light' },
      chrome: root.dataset.chrome,
      primary: style.getPropertyValue('--color-primary').trim(),
      surface: style.getPropertyValue('--color-surface').trim(),
    };
  }, DEFAULT_THEME_ID);
  assert.deepEqual(state.theme, theme);
  assert(theme.mode !== 'system');
  assert.equal(state.chrome, themeChrome(theme.theme, theme.mode));
  assert(state.primary && state.surface);
  return state;
}

async function inspectJobForm(page: Page) {
  // The read-only assignment sits below the fold. Include it with the sticky disabled footer.
  const dialog = page.getByRole('dialog');
  const field = dialog.locator('input[readonly]:visible').first();
  const submit = dialog.getByRole('button', { name: /^Add job$/i, disabled: true });
  await field.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const fieldBox = await field.boundingBox(), submitBox = await submit.boundingBox();
  assert(fieldBox && submitBox);
  return { readOnly: await field.getAttribute('id'), disabled: await submit.innerText(), fieldBox, submitBox };
}

export function motionSettings() {
  // Keep the baseline media preference. Only the probe needs unfrozen animations.
  const probeAnimations = process.env.VISUAL_REDUCED_MOTION === '1';
  return {
    reducedMotion: 'reduce',
    probeAnimations,
    settleCss: (probeAnimations ? '' : FREEZE_CSS) + ' html{scrollbar-gutter:auto!important} *{scroll-behavior:auto!important}',
  } as const;
}

export function measureRunningAnimations(page: Page) {
  return page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length);
}

async function settle(page: Page, scene: Scene, theme: ThemePref) {
  await page.waitForLoadState('load');
  const colors = await painted(page, theme);
  // macOS switches between overlay and reserved gutters with the pointing device.
  // Only the non-scrolling document is normalized. Keep application scrollbars intact.
  await page.addStyleTag({ content: motionSettings().settleCss });
  if (scene.prepare) await scene.prepare(page);
  await page.mouse.move(0, 0);
  // Traffic loads a stream of tile requests, so use its content as the ready signal.
  if (scene.id === 'traffic') {
    await page.getByText('Driver assignments', { exact: true }).waitFor();
    await page.locator('.leaflet-container').first().waitFor();
    await page.waitForTimeout(600);
    // Leaflet measures its container once. When the layout settles after that
    // (the gutter rule above), the map stays a few pixels off centre, in some
    // runs and not others. A resize event makes it re-measure and re-centre.
    await page.evaluate(`(async () => {
      window.dispatchEvent(new Event('resize'));
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
    })()`);
  } else if (scene.id !== 'loading') {
    await page.waitForLoadState('networkidle', { timeout: 30000 });
  }
  if (await page.locator('.recharts-wrapper').count()) await page.waitForTimeout(RECHARTS_SETTLE_MS);
  await page.evaluate(`(async () => {
    await document.fonts.ready;
    if ([...document.fonts].some(f => f.status === 'error')) throw Error('Font failed to load');
    window.scrollTo(0,0);
    document.querySelectorAll('*').forEach(el => {
      if (el.scrollTop) el.scrollTop = 0;
      if (el.scrollLeft) el.scrollLeft = 0;
    });
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  })()`);
  assert.equal(new URL(page.url()).pathname, scene.path.split('?')[0]);
  const text = await page.locator('main').innerText();
  assert(text.trim() && !/Application error|This page could not be found|Something went wrong|No access to this module/i.test(text), text.slice(0, 150));
  const shift = await page.evaluate(finishShift);
  const form = scene.id === 'job-form' ? await inspectJobForm(page) : undefined;
  return { colors, content: text.slice(0, 200), form, shift };
}

async function audit(page: Page) {
  const layout = await page.evaluate(`(() => {
    const overflow = {};
    for (const selector of ['html','body','.dashboard-header','main','[role=dialog]']) {
      for (const el of document.querySelectorAll(selector)) {
        const box = el.getBoundingClientRect();
        const extra = Math.ceil(Math.max(el.scrollWidth - el.clientWidth, box.right - innerWidth, -box.left));
        if (extra > 0) overflow[selector] = extra;
        if (selector === '[role=dialog]' && box.bottom > innerHeight) {
          overflow['dialog below viewport'] = Math.ceil(box.bottom - innerHeight);
        }
      }
    }
    return {overflow, columns: Math.max(0, ...Array.from(document.querySelectorAll('table'), t => t.rows[0]?.cells.length || 0))};
  })()`) as { overflow: Record<string, number>; columns: number };
  await page.evaluate(axe.source);
  const result = await page.evaluate('window.axe.run(document, {rules: {"color-contrast": {enabled: true}}})') as axe.AxeResults;
  const contrast = (['violations', 'passes', 'incomplete', 'inapplicable'] as const)
    .find(k => result[k].some(rule => rule.id === 'color-contrast'));
  assert(contrast, 'axe did not run color-contrast');
  return { ...layout, contrast, violations: result.violations, incomplete: result.incomplete };
}

type Snap = (name: string) => Promise<Buffer>;

// Install only for the drive reload. Fallback preserves the existing fake API,
// including its saved preference and read log, even for duplicate auth probes.
export async function reloadEarly(page: Page, delayMe: number, snap: Snap, theme: ThemePref) {
  await page.addInitScript(startThemeFrames, DEFAULT_THEME_ID);
  const origin = new URL(page.url()).origin;
  const isMe = (url: URL) => url.origin === origin && url.pathname === '/api/auth/me';
  const captured = Promise.withResolvers<void>();
  let earlyTaken = false;
  const hold = async (route: Route) => {
    await Promise.all([delay(delayMe), captured.promise]);
    await route.fallback();
  };
  await page.route(isMe, hold);
  const capture = async () => {
    try {
      const response = await page.reload({ waitUntil: 'commit' });
      assert(response && response.ok(), 'Reload failed');
      await page.locator('body').waitFor({ state: 'attached' });
      await snap('reload-early');
      earlyTaken = true;
      return response;
    } finally {
      captured.resolve();
    }
  };
  try {
    const [meFulfilledAfterEarly, response] = await Promise.all([
      page.waitForResponse(response => isMe(new URL(response.url())), { timeout: 30_000 + delayMe }).then(() => earlyTaken),
      capture(),
    ]);
    await page.waitForFunction(themeFramesDone);
    const [frames, html] = await Promise.all([page.evaluate(readThemeFrames), response.text()]);
    const summary = summarizeFrames(theme, frames);
    return { ...summary, meFulfilledAfterEarly, bootPosition: bootPosition(html, frames) };
  } finally {
    await page.unroute(isMe, hold);
  }
}

type EarlyEvidence = Partial<Awaited<ReturnType<typeof reloadEarly>>> & { errors: readonly string[] };

export function assertFirstPaint(theme: ThemePref, evidence: EarlyEvidence) {
  const csp = evidence.errors.find(error => /Content Security Policy|Refused to execute inline script/i.test(error));
  assert(!csp, 'CSP error: ' + csp);
  assert(evidence.meFulfilledAfterEarly, 'Expected /api/auth/me to finish after the early screenshot');
  assert(evidence.frameCount && evidence.firstPaint, 'No pre-auth frames recorded');
  assert.equal(evidence.firstMismatchingFrame, null, 'Unexpected pre-auth frame: ' + JSON.stringify(evidence.firstMismatchingFrame));
  assert(theme.mode !== 'system');
  if (evidence.bootPosition) {
    const { bootScriptIndex, bodyIndex } = evidence.bootPosition;
    assert(bootScriptIndex >= 0 && bootScriptIndex < bodyIndex, 'Boot script must run in <head>, before <body> opens');
  }
  const { theme: id, mode, chrome } = evidence.firstPaint;
  assert.deepEqual({ theme: id, mode, chrome }, { theme: theme.theme, mode: theme.mode, chrome: themeChrome(theme.theme, theme.mode) });
}

const lookOrder = [...THEMES.filter(t => !t.special), ...THEMES.filter(t => t.special)];

async function drivePicker(
  page: Page, { scene, theme, delayMe, keyboard, videoFile }: Shot, initial: ThemePref, looks: typeof THEMES,
  log: Awaited<ReturnType<typeof fixture>>, snap: Snap,
) {
  const before = await settle(page, scene, initial);
  const waitForSave = () => page.waitForResponse(r =>
    r.url().endsWith('/api/user-preferences') && r.request().method() === 'PUT' && r.ok());
  const trigger = page.getByRole('button', { name: /^Theme:/ });
  const panel = page.getByRole('dialog', { name: 'Appearance and theme' });
  const expectedWrites: ThemePref[] = [];
  if (videoFile) await delay(250);
  if (keyboard) {
    await trigger.press('ArrowDown');
    await panel.waitFor();
    assert.equal(await panel.locator('input:checked:focus').inputValue(), initial.mode);
    await snap('before');
    if (videoFile) await delay(250);
    await page.keyboard.press(theme.mode === 'dark' ? 'ArrowRight' : 'ArrowLeft');
    for (const [index, look] of looks.entries()) {
      if (videoFile) await delay(250);
      await page.keyboard.press(index === 0 ? 'Tab' : 'ArrowRight');
      assert.equal(await panel.locator('input:checked:focus').inputValue(), look.id);
    }
    if (videoFile) await delay(250);
    assert.deepEqual(log.writes, []);
    await Promise.all([waitForSave(), page.keyboard.press('Escape')]);
    expectedWrites.push(theme);
  } else {
    await openPicker(page);
    await snap('before');
    // Pointer changes save immediately. Only keyboard navigation defers until close.
    const click = async (name: string, preference: ThemePref) => {
      if (videoFile) await delay(250);
      const radio = panel.getByRole('radio', { name, exact: true });
      await Promise.all([waitForSave(), radio.click()]);
      assert(await radio.isChecked());
      expectedWrites.push(preference);
      assert.deepEqual(log.writes, expectedWrites);
    };
    for (const look of looks) await click(look.label, { ...initial, theme: look.id });
    await click(theme.mode === 'dark' ? 'Dark' : 'Light', theme);
    if (videoFile) await delay(250);
    await trigger.click();
  }
  await panel.waitFor({ state: 'hidden' });
  if (keyboard) assert(await trigger.evaluate(el => el === document.activeElement));
  assert.deepEqual(log.writes, expectedWrites);
  const selected = await painted(page, theme);
  assert.notEqual(selected.primary, before.colors.primary);
  assert.notEqual(selected.surface, before.colors.surface);
  await snap('selected');
  if (videoFile) await delay(250);
  const count = log.reads.length;
  const early = delayMe === undefined ? undefined : await reloadEarly(page, delayMe, snap, theme);
  if (!early) await page.reload({ waitUntil: 'domcontentloaded' });
  const reloaded = await painted(page, theme);
  assert(log.reads.length > count);
  assert.deepEqual(log.reads.at(-1), theme);
  assert.deepEqual(reloaded, selected);
  assert.deepEqual(log.writes, expectedWrites);
  return { early, steps: { before: before.colors, selected, reloaded, writes: log.writes } };
}

async function stablePng(page: Page, file: string, snap: Snap) {
  // Fail closed on movement, including JS animation that CSS cannot freeze.
  let previous = await snap(file);
  for (let retry = 0; ; retry++) {
    await page.waitForTimeout(160);
    const next = await snap(file);
    if (next.equals(previous)) break;
    if (retry === 9) throw Error('Viewport did not settle');
    previous = next;
  }
}

export async function configureVisualClock(context: BrowserContext, delayed: boolean) {
  const fixed = new Date(GUIDE_TIME);
  if (!delayed) return context.clock.setFixedTime(fixed);
  // Playwright's clock also replaces rAF and carries performance.now() across
  // navigations. Keep native frame and Resource Timing clocks on the same origin.
  await context.addInitScript(ms => {
    const NativeDate = Date;
    window.Date = new Proxy(NativeDate, {
      apply() { return new NativeDate(ms).toString(); },
      construct(target, args, newTarget) { return Reflect.construct(target, args.length ? args : [ms], newTarget); },
    });
    Date.now = () => ms;
  }, fixed.getTime());
}

export async function runShot(browser: Browser, service: Service, shot: Shot, dir: string, drive: boolean) {
  const { scene, theme, width, height, file } = shot;
  // Rotate the tiles so the requested look is last. Tab lands on the first
  // checked look, whereas the first pointer click must change the selection.
  const first = lookOrder.findIndex(t => t.id === theme.theme) + 1;
  const looks = [...lookOrder.slice(first), ...lookOrder.slice(0, first)];
  const initial: ThemePref = drive
    ? { theme: looks[shot.keyboard ? 0 : 1].id, mode: theme.mode === 'dark' ? 'light' : 'dark' }
    : theme;
  const { reducedMotion, probeAnimations } = motionSettings();
  const viewport = { width, height };
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 1, serviceWorkers: 'block',
    recordVideo: shot.videoFile ? { dir, size: viewport } : undefined,
    timezoneId: 'Asia/Singapore', locale: 'en-SG', reducedMotion, colorScheme: 'light',
  });
  let video: Video | null = null;
  let completed = false;
  try {
    await configureVisualClock(context, shot.delayMe !== undefined);
    await context.addInitScript('let seed = 12345; Math.random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296)');
    const token = await mintToken({ userId: 1, email: 'guide@example.test', role: DEFAULT_ROLES[0], roles: DEFAULT_ROLES }, service.secret);
    await context.addCookies([{ name: 'fleetops_token', value: token, url: service.base }]);
    const page = await context.newPage();
    if (shot.videoFile) {
      video = page.video();
      assert(video, 'Missing Playwright video');
    }
    await page.addInitScript(startShift);
    page.setDefaultTimeout(30000);
    let documents = 0;
    page.on('request', req => { if (req.resourceType() === 'document') documents++; });
    const stored = shot.legacyPalette ? { palette: shot.legacyPalette, mode: theme.mode } : initial;
    const log = await fixture(page, service, scene, stored);
    const snap = (name: string) => page.screenshot({ path: path.join(dir, name + '.png'), animations: 'disabled', style: FREEZE_CSS });
    try {
      const response = await page.goto(service.base + scene.path, { waitUntil: 'domcontentloaded', timeout: 120000 });
      assert(response?.ok(), 'HTTP ' + response?.status());
      const driven = drive ? await drivePicker(page, shot, initial, looks, log, snap) : undefined;
      const state = await settle(page, scene, theme);
      const runningAnimations = probeAnimations ? await measureRunningAnimations(page) : undefined;
      await stablePng(page, file, snap);
      const controls = await measureControls(page);
      const checks = await audit(page);
      assert.equal(documents, drive ? 2 : 1, 'Unexpected navigation during capture');
      assert.deepEqual(await painted(page, theme), state.colors);
      if (scene.id === 'command-center' && width >= 1440) assert(checks.columns >= 8, 'Wide table missing');
      const stickyHeader = await measureStickyHeader(page);
      if (!drive) assert.deepEqual(log.writes, [], 'Opening the dashboard must not rewrite the theme');
      const preferences = { stored, reads: log.reads, writes: log.writes };
      completed = true;
      return { ...state, ...checks, ...controls, runningAnimations, stickyHeader, steps: driven?.steps, ...driven?.early, preferences, errors: log.errors, fallback: [...log.fallback].sort() };
    } catch (error) {
      await snap(file + '-failed').catch(() => undefined);
      fs.writeFileSync(path.join(dir, file + '-failed.log'), [String(error), ...log.errors, await page.locator('body').innerText({ timeout: 1000 }).catch(() => '')].join('\n'));
      throw error;
    }
  } finally {
    await context.close();
    if (video && shot.videoFile) {
      const original = await video.path();
      // Preserve each failed attempt even if the automatic retry succeeds.
      const name = completed ? shot.videoFile : file + '-failed-' + path.basename(original);
      fs.renameSync(original, path.join(dir, name));
    }
  }
}
