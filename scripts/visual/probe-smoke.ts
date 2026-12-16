// Runs every in-page probe once under tsx, the runner `npm run visual` uses.
// tsx wraps named functions in a __name() helper that does not exist inside the
// page, so a probe can pass under vitest and still throw in a real capture.
// visual.test.ts executes this file and checks the JSON it prints.
import { chromium } from 'playwright';
import { measureRunningAnimations } from './browser';
import { finishShift, measureControls, measureStickyHeader, startShift } from './checks';

const PAGE = `<main style="overflow:auto;height:120px"><h1>Title</h1><button style="width:10px">x</button>
  <table><thead><tr><th>Header</th></tr></thead><tbody><tr><td style="height:800px">Data</td></tr></tbody></table></main>`;

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 320 } });
    await page.addInitScript(startShift);
    await page.goto('data:text/html,' + encodeURIComponent(PAGE));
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
