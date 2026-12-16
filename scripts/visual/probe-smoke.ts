// Runs every in-page probe once under tsx, the runner `npm run visual` uses.
// tsx wraps named functions in a __name() helper that does not exist inside the
// page, so a probe can pass under vitest and still throw in a real capture.
// visual.test.ts executes this file and checks the JSON it prints.
import assert from 'node:assert/strict';
import { DEFAULT_THEME_ID } from '@/lib/theme/recipes';
import { GUIDE_TIME } from '../guide/shoot';
import { readThemeFrames, startThemeFrames } from './themeFrames';
import { chromium } from 'playwright';
import { configureVisualClock, measureRunningAnimations } from './browser';
import { finishShift, measureControls, measureStickyHeader, startShift } from './checks';

const PAGE = `<main style="overflow:auto;height:120px"><h1>Title</h1><button style="width:10px">x</button>
  <table><thead><tr><th>Header</th></tr></thead><tbody><tr><td style="height:800px">Data</td></tr></tbody></table></main>`;

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 320 } });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await configureVisualClock(page.context(), true);
    await page.addInitScript(startThemeFrames, DEFAULT_THEME_ID);
    await page.addInitScript(startShift);
    await page.goto('data:text/html,' + encodeURIComponent(PAGE));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    assert.deepEqual(errors, []);
    assert.equal(await page.evaluate(() => Date.now()), Date.parse(GUIDE_TIME));
    assert((await page.evaluate(readThemeFrames)).length > 0);
    const controls = await measureControls(page);
    const shift = await page.evaluate(finishShift);
    const stickyHeader = await measureStickyHeader(page);
    const runningAnimations = await measureRunningAnimations(page);
    process.stdout.write(JSON.stringify({ targets: controls.targets.length, clipped: controls.clipped.length, shift, stickyHeader, runningAnimations }) + '\n');
  } finally {
    await browser.close();
  }
}

void main();
