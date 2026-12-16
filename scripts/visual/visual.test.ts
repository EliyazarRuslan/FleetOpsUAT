import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PALETTE_IDS } from '@/lib/theme/palettes';
import { classifyFindings, matrix, parseWidths } from './capture';
import { controlSelector, finishShift, measureControls, measureStickyHeader, startShift } from './checks';
import { compare, difference } from './compare';
import { names, sidebar } from './screens';

describe('dashboard matrix', () => {
  it('loads fixtures for each registered sidebar destination and the extra states', async () => {
    const shots = await matrix({}, false);
    expect(new Set(shots.map(s => s.file)).size).toBe(names.length * PALETTE_IDS.length * 2 * 6);
    expect(new Set(shots.map(s => s.scene.path.split('?')[0]))).toEqual(new Set([...sidebar, '/settings/users/100']));
    expect(names).toEqual(expect.arrayContaining(['picker', 'job-form', 'empty', 'error']));
  });
  it('includes all three polish scenes by default without adding a seventh default width', async () => {
    const shots = await matrix({ theme: PALETTE_IDS[0], mode: 'light' }, false);
    for (const id of ['assistant-open', 'loading', 'record']) {
      expect(shots.filter(s => s.scene.id === id).map(s => s.width)).toEqual([320, 375, 768, 1024, 1440, 1920]);
    }
  });
  it('selects landscape by explicit dimensions and keeps the old sizes and filenames', async () => {
    expect(parseWidths('568x320')).toEqual([{ width: 568, height: 320 }]);
    expect(parseWidths('375,568x320,1440')).toEqual([
      { width: 375, height: 844 }, { width: 568, height: 320 }, { width: 1440, height: 900 },
    ]);
    expect(() => parseWidths('568')).toThrow('Unknown');
    const shots = await matrix({ screen: 'picker', mode: 'light', theme: 'paper-gold', width: '375,568x320' }, false);
    expect(shots.map(s => s.file)).toEqual(['picker--paper-gold--light--375', 'picker--paper-gold--light--568x320']);
  });
  it('filters all axes and fails on unknown values', async () => {
    const filters = { screen: 'picker', width: '320,1440', theme: PALETTE_IDS[0], mode: 'dark' };
    const shots = await matrix(filters, false);
    expect(shots.map(s => s.width)).toEqual([320, 1440]);
    await expect(matrix({ ...filters, theme: 'missing' }, false)).rejects.toThrow('Unknown');
    await expect(matrix(filters, true)).rejects.toThrow('Drive');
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
  beforeAll(async () => { browser = await chromium.launch(); });
  beforeEach(async () => { page = await browser.newPage({ viewport: { width: 767, height: 320 } }); });
  afterEach(async () => { await page.close(); });
  afterAll(async () => { await browser.close(); });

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
      </div><a href="#">Outside</a>`);
    expect(await measureControls(page)).toEqual({ targets: [], clipped: ['button#right "Right"', 'button "Above"'] });
  });

  it('checks either dimension, includes below-fold controls, excludes hidden controls and caps at 200', async () => {
    await page.setContent(`<style>* {margin:0;padding:0;border:0} button, a, [role] {display:block;width:44px;height:44px}</style>
      <button>Fits</button><div hidden><input></div><details><summary>Closed</summary><input></details>
      <input style="visibility:hidden"><input style="width:0"><button style="width:43px">Narrow</button>
      <div style="height:500px"></div><a style="height:40px">Short</a>`);
    expect((await measureControls(page)).targets).toEqual([
      { selector: 'button "Narrow"', width: 43, height: 44 }, { selector: 'a "Short"', width: 44, height: 40 },
    ]);
    await page.setContent('<div role="tab">Tab</div>'.repeat(201));
    expect((await measureControls(page)).targets).toHaveLength(200);
  });

  it('distinguishes no table, a scrolling header and a pinned header after a 400px scroll', async () => {
    await page.setContent('<main></main>');
    expect(await measureStickyHeader(page)).toBeNull();
    for (const sticky of [false, true]) {
      await page.setContent(`<main style="overflow:auto;height:120px;border:3px solid">
        <table style="border-spacing:0"><thead style="${sticky ? 'position:sticky;top:0' : ''}"><tr><th>Header</th></tr></thead>
        <tbody><tr><td style="height:800px">Data</td></tr></tbody></table></main>`);
      expect(await measureStickyHeader(page)).toBe(sticky);
      expect(await page.locator('main').evaluate(el => el.scrollTop)).toBe(400);
    }
  });

  it('uses the first rendered thead even when a headerless table appears first', async () => {
    await page.setContent(`<main style="overflow:auto;height:120px">
      <table><tbody><tr><td>Summary</td></tr></tbody></table>
      <table><thead style="position:sticky;top:0"><tr><th>Header</th></tr></thead>
      <tbody><tr><td style="height:800px">Data</td></tr></tbody></table></main>`);
    expect(await measureStickyHeader(page)).toBe(true);
  });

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
