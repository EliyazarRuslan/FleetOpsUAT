import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GUIDE_TIME } from '../guide/shoot';
import { THEME_BOOT_SOURCE } from '@/lib/theme/boot';
import { resolvedLooks } from '@/lib/theme/pinned';
import { THEME_IDS } from '@/lib/theme/recipes';
import { assertFirstPaint, configureVisualClock, measureRunningAnimations, motionSettings, reloadEarly } from './browser';
import { bootPosition, summarizeFrames } from './themeFrames';
import { classifyFindings, matrix, parseFilters, parseWidths } from './capture';
import { controlSelector, finishShift, measureControls, measureStickyHeader, startShift } from './checks';
import { compare, difference } from './compare';
import { names, sidebar } from './screens';

describe('dashboard matrix', () => {
  it('loads fixtures for each registered sidebar destination and the extra states', async () => {
    const shots = await matrix({}, false);
    expect(new Set(shots.map(s => s.file)).size).toBe(names.length * THEME_IDS.length * 2 * 6);
    expect(new Set(shots.map(s => s.scene.path.split('?')[0]))).toEqual(new Set([...sidebar, '/settings/users/100']));
    expect(names).toEqual(expect.arrayContaining(['picker', 'job-form', 'empty', 'error']));
  });
  it('includes all three polish scenes by default without adding a seventh default width', async () => {
    const shots = await matrix({ theme: THEME_IDS[0], mode: 'light' }, false);
    for (const id of ['assistant-open', 'loading', 'record']) {
      expect(shots.filter(s => s.scene.id === id).map(s => s.width)).toEqual([320, 375, 768, 1024, 1440, 1920]);
    }
  });
  it('accepts 1280 for toolbar checks only when explicitly selected', () => {
    expect(parseWidths('1024,1280,1440')).toEqual([
      { width: 1024, height: 900 }, { width: 1280, height: 900 }, { width: 1440, height: 900 },
    ]);
    expect(parseWidths().map(size => size.width)).toEqual([320, 375, 768, 1024, 1440, 1920]);
  });
  it('selects landscape by explicit dimensions and keeps the old sizes and filenames', async () => {
    expect(parseWidths('568x320')).toEqual([{ width: 568, height: 320 }]);
    expect(parseWidths('375,568x320,1440')).toEqual([
      { width: 375, height: 844 }, { width: 568, height: 320 }, { width: 1440, height: 900 },
    ]);
    expect(() => parseWidths('568')).toThrow('Unknown');
    const shots = await matrix({ screen: 'picker', mode: 'light', theme: 'charcoal', width: '375,568x320' }, false);
    expect(shots.map(s => s.file)).toEqual(['picker--charcoal--light--375', 'picker--charcoal--light--568x320']);
  });
  it('accepts only look IDs and sends the current preference shape', async () => {
    const [shot] = await matrix({ theme: 'vault', mode: 'dark' }, true);
    expect(shot.theme).toEqual({ theme: 'vault', mode: 'dark' });
    await expect(matrix({ theme: 'paper-gold' }, false)).rejects.toThrow('Unknown');
  });
  it('opts into keyboard cycling for drive only and leaves pointer drives intact', async () => {
    const args = ['--theme', 'plum', '--mode', 'dark'];
    const [keyboard] = await matrix(parseFilters([...args, '--keyboard'], true), true);
    expect(keyboard.keyboard).toBe(true);
    expect((await matrix(parseFilters(args, true), true))[0].keyboard).toBeFalsy();
    expect(() => parseFilters(['--keyboard'], false)).toThrow(/keyboard/);
  });
  it('opts into video for pointer and keyboard drives without recording the capture matrix', async () => {
    expect(parseFilters(['--video'], true)).toEqual({ video: true });
    expect(parseFilters([], true).video).toBeUndefined();
    const args = ['--theme', 'vault', '--mode', 'dark'];
    const [pointer] = await matrix(parseFilters([...args, '--video'], true), true);
    expect(pointer.videoFile).toBe('command-center--vault--dark--1440.webm');
    const [keyboard] = await matrix(parseFilters([...args, '--keyboard', '--video', '--delay-me', '1500', '--width', '568x320'], true), true);
    expect(keyboard).toMatchObject({ keyboard: true, delayMe: 1500, videoFile: 'command-center--vault--dark--568x320.webm' });
    expect((await matrix(parseFilters(args, true), true))[0].videoFile).toBeUndefined();
    const capture = parseFilters([...args, '--screen', 'picker', '--video'], false);
    expect((await matrix(capture, false)).every(shot => !shot.videoFile)).toBe(true);
  });
  it('can seed a legacy row while expecting its mapped look without a picker drive', async () => {
    const filters = { screen: 'command-center', width: '1440', 'legacy-palette': 'ruby-wine', mode: 'dark' };
    const shots = await matrix(filters, false);
    expect(shots).toHaveLength(1);
    expect(shots[0]).toMatchObject({ legacyPalette: 'ruby-wine', theme: { theme: 'pink', mode: 'dark' } });
    await expect(matrix({ ...filters, theme: 'vault' }, false)).rejects.toThrow();
    await expect(matrix({ ...filters, 'legacy-palette': 'unknown' }, false)).rejects.toThrow();
    await expect(matrix(filters, true)).rejects.toThrow();
  });
  it('filters all axes and fails on unknown values', async () => {
    const filters = { screen: 'picker', width: '320,1440', theme: THEME_IDS[0], mode: 'dark' };
    const shots = await matrix(filters, false);
    expect(shots.map(s => s.width)).toEqual([320, 1440]);
    await expect(matrix({ ...filters, theme: 'missing' }, false)).rejects.toThrow('Unknown');
    await expect(matrix(filters, true)).rejects.toThrow('Drive');
  });
});

describe('delayed auth on picker reload', () => {
  const selected = { theme: 'plum', mode: 'dark' } as const;
  const frame = {
    ...selected, chrome: 'dark', atMs: 10,
    bodyBackground: 'rgb(18, 17, 21)', htmlBackground: 'rgba(0, 0, 0, 0)',
  };
  const evidence = { firstPaint: frame, frameCount: 1, firstMismatchingFrame: null, meFulfilledAfterEarly: true, errors: [] };

  it('parses the drive option in milliseconds and leaves normal drives unchanged', async () => {
    const args = ['--theme', 'plum', '--mode', 'dark'];
    const [shot] = await matrix(parseFilters([...args, '--delay-me', '1500'], true), true);
    expect(shot).toMatchObject({ theme: selected, delayMe: 1500 });
    expect((await matrix(parseFilters(args, true), true))[0].delayMe).toBeUndefined();
    expect(() => parseFilters(['--delay-me', '1500'], false)).toThrow(/delay-me/);
    expect(() => parseFilters(['--delay-me'], true)).toThrow();
    for (const value of ['', '-1', '1.5', 'NaN', '1500ms', '2147483648']) {
      expect(() => parseFilters(['--delay-me=' + value], true)).toThrow(/delay-me/);
    }
  });

  it('requires the selected theme, mode, matching chrome and a later auth response', () => {
    expect(() => assertFirstPaint(selected, evidence)).not.toThrow();
    const head = { bootScriptIndex: 40, bootTextIndex: 60, htmlIndex: 0, bodyIndex: 900, loadingSurfaceIndex: 950, firstBackgroundTag: 'body', firstBackgroundIndex: 900 };
    expect(() => assertFirstPaint(selected, { ...evidence, bootPosition: head })).not.toThrow();
    expect(() => assertFirstPaint(selected, { ...evidence, bootPosition: { ...head, bootScriptIndex: 1000 } })).toThrow(/head/);
    expect(() => assertFirstPaint(selected, { ...evidence, bootPosition: { ...head, bootScriptIndex: -1 } })).toThrow(/head/);
    for (const mismatch of [{ theme: 'vault' }, { mode: 'light' }, { chrome: 'light' }, { chrome: null }]) {
      expect(() => assertFirstPaint(selected, { ...evidence, firstPaint: { ...evidence.firstPaint, ...mismatch } })).toThrow();
    }
    expect(() => assertFirstPaint(selected, { ...evidence, meFulfilledAfterEarly: false })).toThrow(/auth/);
    expect(() => assertFirstPaint(selected, { errors: [] })).toThrow();
  });

  it('fails on a single bad frame between two correct frames, including a background-only flash', () => {
    for (const mismatch of [
      { theme: 'charcoal' }, { mode: 'light' }, { chrome: null }, { chrome: 'light' },
      { bodyBackground: 'rgb(245, 244, 247)' }, { bodyBackground: 'rgba(0, 0, 0, 0)' },
      { bodyBackground: 'rgb(17, 18, 20)' },
    ]) {
      const bad = { ...frame, ...mismatch, atMs: 26 };
      const result = summarizeFrames(selected, [frame, bad, { ...frame, atMs: 42 }]);
      expect(result.firstPaint).toEqual(frame);
      expect(result.frameCount).toBe(3);
      expect(result.firstMismatchingFrame).toEqual({ index: 1, ...bad });
      expect(() => assertFirstPaint(selected, { ...evidence, ...result })).toThrow(/frame/i);
    }
    expect(() => assertFirstPaint(selected, { ...evidence, ...summarizeFrames(selected, []) })).toThrow(/frame/i);
  });

  it('accepts the selected page and surface pins, including a transparent body over a themed root', () => {
    const result = summarizeFrames(selected, [frame, { ...frame, bodyBackground: 'rgb(29, 27, 31)' },
      { ...frame, bodyBackground: 'rgba(0, 0, 0, 0)', htmlBackground: frame.bodyBackground }]);
    expect(result.firstMismatchingFrame).toBeNull();
    expect(() => assertFirstPaint(selected, { ...evidence, ...result })).not.toThrow();
  });

  it('locates the actual inline boot in served HTML past other nonce scripts and before the loading surface', () => {
    const html = '<html><head><script nonce="a">self.__next_f.push("fleetops:theme data-chrome")</script></head>' +
      '<body class="app"><script nonce="b">' + THEME_BOOT_SOURCE + '</script><div class="flex bg-surface">Loading</div></body></html>';
    const beforeBody = { ...frame, bodyBackground: null };
    expect(bootPosition(html, [beforeBody, frame])).toMatchObject({
      bootScriptIndex: html.indexOf('<script nonce="b"'), bootTextIndex: html.indexOf(THEME_BOOT_SOURCE),
      firstBackgroundIndex: html.indexOf('<body'), firstBackgroundTag: 'body', loadingSurfaceIndex: html.indexOf('<div'),
    });
    expect(bootPosition('<html><body></body></html>', [frame]).bootScriptIndex).toBe(-1);
  });

  it('fails on either CSP message while leaving unrelated findings to the normal audit', () => {
    for (const message of ['Violates Content Security Policy directive', 'Refused to execute inline script because ...']) {
      expect(() => assertFirstPaint(selected, { ...evidence, errors: [message] })).toThrow(/CSP/);
    }
    expect(() => assertFirstPaint(selected, { ...evidence, errors: ['Other error'] })).not.toThrow();
  });
});

describe('lossless pixel comparison', () => {
  const dirs: string[] = [];
  function temp() {
    const dir = mkdtempSync(path.join(tmpdir(), 'visual-test-'));
    dirs.push(dir);
    return dir;
  }
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  it('counts a single channel step, including alpha, once per pixel', async () => {
    const dir = temp();
    const raw = { width: 2, height: 1, channels: 4 as const };
    const a = path.join(dir, 'a.png'), b = path.join(dir, 'b.png'), diff = path.join(dir, 'diff.png');
    await sharp(Buffer.from([5,5,5,255, 5,5,5,255]), { raw }).png().toFile(a);
    await sharp(Buffer.from([6,6,5,255, 5,5,5,254]), { raw }).png().toFile(b);
    expect(await difference(a, a, diff)).toEqual({ pixels: 0, total: 2 });
    expect(await difference(a, b, diff)).toEqual({ pixels: 2, total: 2 });
    expect((await sharp(diff).metadata()).width).toBe(2);
  });
  it('maps only the theme segment and requires one-to-one capture sets', async () => {
    const a = temp(), b = temp(), out = temp();
    async function captures(dir: string, ids: string[]) {
      const files = ids.map(id => 'paper-gold--' + id + '--dark--320');
      writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ files, complete: true }));
      for (const file of files) {
        await sharp({ create: { width: 1, height: 1, channels: 3, background: 'red' } }).png().toFile(path.join(dir, file + '.png'));
      }
    }
    await captures(a, ['paper-gold', 'royal-indigo']);
    await captures(b, ['plum', 'charcoal']);
    await compare(a, b, out, 0, ['paper-gold=charcoal', 'royal-indigo=plum']);
    expect(readFileSync(path.join(out, 'index.md'), 'utf8')).toContain('2 compared, 0 changed');
    await expect(compare(a, b, out, 0, ['paper-gold=charcoal', 'royal-indigo=charcoal'])).rejects.toThrow();
    await expect(compare(a, b, out, 0, ['paper-gold=../bad'])).rejects.toThrow();
  });
  it('rejects incomplete, mismatched and missing images even at high tolerance', async () => {
    const a = temp(), b = temp(), out = temp();
    const manifest = (dir: string, file: string, complete = true) =>
      writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ files: [file], complete }));
    manifest(a, 'a', false);
    manifest(b, 'b');
    await expect(compare(a, b, out, 100)).rejects.toThrow('Incomplete');
    manifest(a, 'a');
    await expect(compare(a, b, out, 100)).rejects.toThrow('Different');
    manifest(b, 'a');
    await expect(compare(a, b, out, 100)).rejects.toThrow();
    await expect(compare(a, b, out, NaN)).rejects.toThrow('Threshold');
  });
});

describe('finding kinds', () => {
  const clean = { errors: [], overflow: {}, violations: [], shift: 24, targets: [], clipped: [], stickyHeader: null };
  it('allows the boundary, missing tables and sticky headers', () => {
    expect(classifyFindings(clean)).toEqual([]);
    expect(classifyFindings({ ...clean, stickyHeader: true })).toEqual([]);
  });
  it('flags running animations only when observed', () => {
    expect(classifyFindings({ ...clean, runningAnimations: 0 })).toEqual([]);
    expect(classifyFindings({ ...clean, runningAnimations: 2 })).toEqual(['runningAnimations']);
  });
  it('reports each kind once, including all original failures', () => {
    const result = classifyFindings({
      overflow: { main: 2 }, errors: ['a', 'b'], violations: [{}],
      targets: [{ selector: 'a', width: 4, height: 50 }], clipped: ['button'], shift: 24.1, stickyHeader: false,
    });
    expect(result.sort()).toEqual(['clipped', 'errors', 'overflow', 'shift', 'stickyHeader', 'targets', 'violations']);
  });
});

describe('browser probes', () => {
  let browser: Browser, page: Page;
  let dashboardCss: string;
  beforeAll(async () => {
    const from = path.resolve('src/app/globals.css');
    const input = readFileSync(from, 'utf8').replace('@import "tailwindcss";', '@import "tailwindcss" source(none);');
    // Tailwind caches compilation by input path. Compile all probe utilities together.
    const candidates = '\n@source inline("touch-none text-ink bg-surface-raised bg-primary-100 text-primary-accessible text-decor dashboard:text-neutral-500");';
    dashboardCss = (await postcss([tailwind()]).process(input + candidates, { from })).css;
    browser = await chromium.launch();
  });
  beforeEach(async () => { page = await browser.newPage({ viewport: { width: 767, height: 320 } }); });
  afterEach(async () => { await page.close(); });
  afterAll(async () => { await browser.close(); });

  it.each(['vault', 'plum'])('keeps header focus off raised surfaces in %s light', async theme => {
    await page.setContent(`<html data-theme="${theme}"><body class="dashboard-theme">
      <header class="dashboard-header">
        <button>Header</button><div class="account-menu"><button>Account</button></div>
        <label class="page-search bg-surface-raised"><input></label>
        <div data-theme-panel><button>Picker</button></div>
      </header></body></html>`);
    await page.addStyleTag({ content: dashboardCss });
    for (const role of ['header-focus', 'focus', 'focus', 'focus']) {
      await page.keyboard.press('Tab');
      const result = await page.locator(':focus-visible').evaluate((el, role) => {
        const style = getComputedStyle(el);
        const rgb = style.getPropertyValue('--ds-' + role).trim().slice(1).match(/../g)?.map(hex => parseInt(hex, 16));
        return [style.outlineColor, 'rgb(' + rgb?.join(', ') + ')', style.outlineWidth];
      }, role);
      expect(result[0]).toBe(result[1]);
      expect(result[2]).toBe('2px');
    }
  });

  it('keeps legacy contact colours outside the dashboard', async () => {
    await page.setContent('<button class="contact-add text-primary-accessible">Add</button><button class="text-decor dashboard:text-neutral-500">Remove</button>');
    await page.addStyleTag({ content: dashboardCss });
    const colours = () => page.locator('button').evaluateAll(buttons => buttons.map(el => getComputedStyle(el).color));
    expect(await colours()).toEqual(['rgb(212, 142, 26)', 'rgb(148, 163, 184)']);
    await page.evaluate(() => {
      const dashboard = document.createElement('main');
      dashboard.className = 'dashboard-theme';
      document.body.append(dashboard);
    });
    expect(await colours()).toEqual(['rgb(104, 67, 0)', 'rgb(64, 78, 99)']);
  });

  it('takes the early image on the new document while the fixture auth request is blocked', async () => {
    await configureVisualClock(page.context(), true);
    const origin = 'https://fixture.invalid';
    let documents = 0, authResponses = 0;
    await page.route('**/*', async route => {
      if (route.request().url() === origin + '/api/auth/me') {
        authResponses++;
        return route.fulfill({ json: { success: true } });
      }
      documents++;
      return route.fulfill({ contentType: 'text/html', body:
        '<html data-chrome="dark"><body style="background:#f5f0eb">Document ' + documents +
        '<script>fetch("/api/auth/me").then(() => {document.body.dataset.ready = "yes";document.body.style.background="red"})</script></body></html>' });
    });
    await page.goto(origin);
    await page.locator('body[data-ready]').waitFor();
    const fixed = new Date(GUIDE_TIME).getTime();
    expect(await page.evaluate(() => [Date.now(), new Date().getTime(), new Date(123).getTime()])).toEqual([fixed, fixed, 123]);
    // Picker interaction can take longer than the entire delayed reload.
    await page.waitForFunction(() => performance.now() > 200);
    const snap = vi.fn(async () => {
      expect(authResponses).toBe(1);
      expect(await page.locator('body').innerText()).toBe('Document 2');
      return page.screenshot();
    });
    const result = await reloadEarly(page, 80, snap, { theme: 'charcoal', mode: 'light' });
    expect(snap).toHaveBeenCalledWith('reload-early');
    expect(authResponses).toBe(2);
    expect(result).toMatchObject({
      firstPaint: { theme: 'charcoal', mode: 'light', chrome: 'dark', bodyBackground: 'rgb(245, 240, 235)' },
      meFulfilledAfterEarly: true, firstMismatchingFrame: null,
    });
    expect(result.frameCount).toBeGreaterThan(0);
    await page.locator('body[data-ready]').waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await page.evaluate('window.__themeFrames.length')).toBe(result.frameCount);
  });

  it('records a pre-auth flash before the delayed capture even when the final dataset is correct', async () => {
    const html = '<html data-theme="plum" data-mode="dark" data-chrome="dark"><body style="background:#121115">' +
      '<script>window.probeInstalled = Array.isArray(window.__themeFrames);' +
      'requestAnimationFrame(() => {document.body.style.background="white"; requestAnimationFrame(() => {' +
      'document.body.style.background="#121115";fetch("/api/auth/me")})})</script></body></html>';
    await page.route('**/*', route => route.request().url().endsWith('/api/auth/me')
      ? route.fulfill({ json: { success: true } })
      : route.fulfill({ contentType: 'text/html', body: html }));
    await page.goto('https://fixture.invalid/');
    await page.waitForFunction(() => performance.getEntriesByType('resource').some(e => e.name.endsWith('/api/auth/me')));
    const selected = { theme: 'plum', mode: 'dark' } as const;
    const result = await reloadEarly(page, 40, () => page.screenshot(), selected);
    expect(await page.evaluate('window.probeInstalled')).toBe(true);
    expect(result.frameCount).toBeGreaterThanOrEqual(2);
    expect(result.firstMismatchingFrame).toMatchObject({ bodyBackground: 'rgb(255, 255, 255)' });
    expect(() => assertFirstPaint(selected, { ...result, errors: [] })).toThrow(/frame/i);
  });

  it('prefers an id and accessible label, otherwise the first class and compact text', async () => {
    expect(controlSelector({ tag: 'button', id: 'go', firstClass: 'btn', label: 'Go', text: 'x' })).toBe('button#go "Go"');
    expect(controlSelector({ tag: 'a', text: '  Next   page  ', firstClass: 'nav' })).toBe('a.nav "Next page"');
    expect(controlSelector({ tag: 'a', text: 'x'.repeat(80) })).toBe('a "' + 'x'.repeat(40) + '"');
  });

  it('reports controls outside a toolbar on either axis even on desktop', async () => {
    await page.setViewportSize({ width: 768, height: 320 });
    await page.setContent(`<style>button {position:absolute;width:50px;height:50px;top:0;left:0}</style>
      <div data-toolbar style="position:relative;width:100px;height:60px">
        <button>Fits</button><button id="right" style="left:51px">Right</button>
        <button style="top:-1px">Above</button><button hidden style="top:30px">Hidden</button>
        <button style="top:0.4px;height:60px">Subpixel</button>
      </div><a href="#">Outside</a>`);
    expect(await measureControls(page)).toEqual({ targets: [], clipped: ['button#right "Right"', 'button "Above"'] });
  });

  it('checks either dimension, includes below-fold controls, excludes hidden controls and caps at 200', async () => {
    await page.setContent(`<style>* {margin:0;padding:0;border:0} button, a, [role] {display:block;width:44px;height:44px}</style>
      <button>Fits</button><div hidden><input></div><details><summary>Closed</summary><input></details>
      <input style="visibility:hidden"><input style="width:0"><button style="width:43px">Narrow</button>
      <input style="position:absolute;width:1px;height:1px"><div aria-hidden="true"><button style="width:10px">Decor</button></div>
      <div inert><button style="width:10px">Inert</button></div>
      <div style="height:500px"></div><a style="height:40px">Short</a>`);
    expect((await measureControls(page)).targets).toEqual([
      { selector: 'button "Narrow"', width: 43, height: 44 }, { selector: 'a "Short"', width: 44, height: 40 },
    ]);
    await page.setContent('<div role="tab">Tab</div>'.repeat(201));
    expect((await measureControls(page)).targets).toHaveLength(200);
  });

  const tall = '<tbody><tr><td style="height:800px">Data</td></tr></tbody>';
  const table = (head: string, cell = '') =>
    `<table style="border-spacing:0"><thead style="${head}"><tr><th style="${cell}">Header</th></tr></thead>${tall}</table>`;

  it('distinguishes no table, a scrolling header and a pinned header', async () => {
    await page.setContent('<main></main>');
    expect(await measureStickyHeader(page)).toBeNull();
    for (const sticky of [false, true]) {
      await page.setContent(`<main style="overflow:auto;height:120px;border:3px solid">${table(sticky ? 'position:sticky;top:0' : '')}</main>`);
      expect(await measureStickyHeader(page)).toBe(sticky);
      expect(await page.locator('main').evaluate(el => el.scrollTop)).toBe(40);
    }
  });

  it('scrolls past content above the table, and accepts a pinned cell under a static thead', async () => {
    const above = '<div style="height:300px">KPI cards</div>';
    await page.setContent(`<main style="overflow:auto;height:120px">${above}${table('')}</main>`);
    expect(await measureStickyHeader(page)).toBe(false);
    await page.setContent(`<main style="overflow:auto;height:120px">${above}${table('', 'position:sticky;top:0')}</main>`);
    expect(await measureStickyHeader(page)).toBe(true);
  });

  it('scrolls the scroller that holds the table, not an outer one', async () => {
    for (const sticky of [false, true]) {
      await page.setContent(`<main style="overflow:auto;height:300px"><div id="inner" style="overflow:auto;height:120px">
        ${table(sticky ? 'position:sticky;top:0' : '')}</div><div style="height:900px"></div></main>`);
      expect(await measureStickyHeader(page)).toBe(sticky);
      expect(await page.locator('main').evaluate(el => el.scrollTop)).toBe(0);
    }
  });

  it('follows the document when nothing else scrolls', async () => {
    for (const sticky of [false, true]) {
      await page.setContent(`<body style="margin:0"><main>${table(sticky ? 'position:sticky;top:0' : '')}</main></body>`);
      expect(await measureStickyHeader(page)).toBe(sticky);
    }
  });

  it('is null when the page is too short to scroll the header away', async () => {
    await page.setContent(`<main style="overflow:auto;height:300px"><table><thead><tr><th>Header</th></tr></thead>
      <tbody><tr><td>One row</td></tr></tbody></table></main>`);
    expect(await measureStickyHeader(page)).toBeNull();
    await page.setContent(`<main style="overflow:auto;height:300px"><div style="height:290px"></div>
      <table><thead><tr><th>Header</th></tr></thead><tbody><tr><td>One row</td></tr></tbody></table></main>`);
    expect(await measureStickyHeader(page)).toBeNull();
  });

  it('uses the first rendered thead even when a headerless table appears first', async () => {
    await page.setContent(`<main style="overflow:auto;height:120px">
      <table><tbody><tr><td>Summary</td></tr></tbody></table>${table('position:sticky;top:0')}</main>`);
    expect(await measureStickyHeader(page)).toBe(true);
  });

  it('keeps the dark surface, ink and accent aliases local to each look', async () => {
    await page.setContent('<div class="text-ink bg-surface-raised"></div>');
    await page.addStyleTag({ content: dashboardCss });
    for (const { id, mode, tokens } of resolvedLooks()) {
      if (mode !== 'dark') continue;
      const actual = await page.evaluate(theme => {
        const root = document.documentElement;
        root.dataset.mode = 'dark';
        if (theme === 'charcoal') delete root.dataset.theme;
        else root.dataset.theme = theme;
        const style = getComputedStyle(root);
        return ['--color-surface-raised', '--color-ink', '--color-primary-100']
          .map(name => style.getPropertyValue(name).trim().toUpperCase());
      }, id);
      expect(actual.slice(0, 2), id).toEqual([tokens['--ds-surface'], tokens['--ds-text-primary']]);
      if (id !== 'charcoal') expect(actual[2], id).toBe(tokens['--ds-accent-subtle']);
    }
  });

  it('resolves local aliases on a fixed white panel inside every dark look', async () => {
    await page.setContent('<div class="light-surface"><span class="text-ink bg-surface-raised">Signature</span></div>');
    await page.addStyleTag({ content: dashboardCss });
    for (const id of THEME_IDS) {
      const panel = await page.locator('span').evaluate((span, theme) => {
        const root = document.documentElement;
        root.dataset.mode = 'dark';
        if (theme === 'charcoal') delete root.dataset.theme;
        else root.dataset.theme = theme;
        const style = getComputedStyle(span);
        return [getComputedStyle(root).colorScheme, style.colorScheme, style.color, style.backgroundColor];
      }, id);
      expect(panel, id).toEqual(['dark', 'light', 'rgb(28, 28, 30)', 'rgb(255, 255, 255)']);
    }
  });
  it('keeps touch-none on drag and hold buttons while ordinary buttons allow manipulation', async () => {
    await page.setContent(`<main class="dashboard-theme">
      <button>Ordinary</button>
      <button class="interactive group touch-none">Reorder</button>
      <button class="dashboard-button dashboard-control touch-none">Hold</button>
    </main>`);
    await page.addStyleTag({ content: dashboardCss });
    expect(await page.locator('button').evaluateAll(buttons => buttons.map(b => getComputedStyle(b).touchAction)))
      .toEqual(['manipulation', 'none', 'none']);
  });

  it('checks reduced motion before the screenshot freeze and counts only running animations', async ({ onTestFinished }) => {
    onTestFinished(() => { vi.unstubAllEnvs(); });
    vi.stubEnv('VISUAL_REDUCED_MOTION', undefined);
    const normal = motionSettings();
    vi.stubEnv('VISUAL_REDUCED_MOTION', '1');
    const reduced = motionSettings();
    expect(normal.reducedMotion).toBe('reduce');
    expect(normal.probeAnimations).toBe(false);
    expect(reduced.reducedMotion).toBe('reduce');
    expect(reduced.probeAnimations).toBe(true);
    await page.emulateMedia({ reducedMotion: reduced.reducedMotion });
    await page.setContent(`<style>
      @keyframes pulse { to { opacity: 0.5 } }
      div { animation: pulse 1s infinite }
      .paused { animation-play-state: paused }
      @media (prefers-reduced-motion: reduce) { .safe { animation: none } }
    </style><div></div><div class="paused"></div><div class="safe"></div>`);
    await page.addStyleTag({ content: reduced.settleCss });
    expect(await measureRunningAnimations(page)).toBe(1);
    await page.addStyleTag({ content: normal.settleCss });
    expect(await measureRunningAnimations(page)).toBe(0);
  });

  it('runs every probe under tsx, the runner the harness uses', () => {
    const out = execFileSync('npx', ['tsx', 'scripts/visual/probe-smoke.ts'], { encoding: 'utf8' });
    expect(JSON.parse(out.trim().split('\n').at(-1) ?? '')).toEqual({ targets: 1, clipped: 0, shift: 0, stickyHeader: false, runningAnimations: 0 });
  }, 60_000);

  it('tracks the largest painted heading movement, even if it returns before settling', async () => {
    await page.addInitScript(startShift);
    await page.goto('data:text/html,<main></main>');
    expect(await page.evaluate(finishShift)).toBe(0);
    await page.goto('data:text/html,<main><h1 style="position:relative">Title</h1></main>');
    for (const top of [0, 37, 0]) {
      await page.locator('h1').evaluate((el, y) => { el.style.top = y + 'px'; }, top);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    }
    expect(await page.evaluate(finishShift)).toBe(37);
  });
});
