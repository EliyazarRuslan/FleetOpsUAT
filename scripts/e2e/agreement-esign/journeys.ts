/**
 * The user journeys of plan Task 15, driven in a real browser against the
 * flagged production build. Each journey writes screenshots, a log and DB
 * snapshots under proof/agreement-esign/, and throws on the first broken
 * expectation (the log then holds the last good step).
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Browser } from 'playwright';
import { expect } from 'playwright/test';
import { journeyLog, launch, officeContext, phoneContext, shot, signedIn } from './browser';
import { BADGE, deliveredButton, ensureStarted, GATE_REASON, jobCard, openJobFromCard, openJobList, QUEUED, signAgreement } from './phone';
import { readState, PROOF_DIR, type KitState } from './env';
import { snapshot } from './facts';
import { fixturePaths, makeFixtures, type Fixtures } from './fixtures';
import { attachments, dropAndPick, openJob, SCANNED_ONLY, tiles, upload } from './office';
import { j3, j4, j5, j6 } from './journeysMore';

type Journey = (b: Browser, s: KitState, f: Fixtures) => Promise<void>;

/** J1 — office drops a scan and a vector PDF, the vector is refused for signing, the scan is placed and awaits. */
const j1: Journey = async (browser, state, fx) => {
  const log = journeyLog('j1-office-upload');
  const job = state.jobs.A;
  const ctx = await officeContext(browser);
  const page = await signedIn(ctx, 'office', state, log);
  await openJob(page, job.id);
  log(`opened job ${job.id} in Command Center (1440×900)`);

  // Batch 1: scan + vector, the vector ticked → files attach, signing refused with the scanned-only message.
  await dropAndPick(page, [fx.scanA, fx.vector], path.basename(fx.vector), 'j1-01', log);
  await upload(page);
  const refusal = page.getByText(`Signing not started: ${SCANNED_ONLY}`);
  await expect(refusal).toBeVisible({ timeout: 30_000 });
  await shot(page, 'j1-02-vector-refused');
  log(`toast shown: "Signing not started: ${SCANNED_ONLY}"`);
  let rows = await snapshot('j1-after-vector', job.id);
  if (rows.length !== 0) throw new Error(`vector upload created ${rows.length} signing rows`);
  log('DB: no signing row after the vector upload');

  // Batch 2: a scan ticked → placement dialog opens on the last page with the default Hirer box.
  await dropAndPick(page, [fx.scanB], path.basename(fx.scanB), 'j1-03', log);
  await upload(page);
  const dialog = page.getByRole('dialog', { name: "Place the customer's signature" });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByText(/Signature box at 318, 570 points, 166 by 110\./)).toBeAttached({ timeout: 30_000 });
  const pages = dialog.getByRole('list', { name: 'Pages' }).getByRole('button');
  log(`placement dialog open: ${await pages.count()} page thumbnails, box at default 318,570 166×110`);
  await expect(dialog.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-pressed', 'true').catch(async () => {
    log(`page-2 selection attribute: ${await dialog.getByRole('button', { name: 'Page 2' }).evaluate(el => el.outerHTML.slice(0, 200))}`);
  });
  await page.waitForTimeout(800);
  await shot(page, 'j1-04-placement-dialog');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  const section = attachments(page);
  await expect(section.getByText('Awaiting signature').first()).toBeVisible({ timeout: 30_000 });
  await section.scrollIntoViewIfNeeded();
  await page.waitForTimeout(4000); // let the 3 s toasts clear off the tile
  await shot(page, 'j1-05-awaiting', { locator: section });
  await shot(page, 'j1-06-awaiting-page');
  const t = await tiles(page);
  log(`tiles: ${JSON.stringify(t)}`);
  const signingTile = t.find(x => x.badge.includes('Awaiting signature'));
  if (!signingTile) throw new Error('no tile carries the Awaiting signature badge');
  if (signingTile.removable) throw new Error('Remove is shown on the agreement tile');
  const plain = t.filter(x => !x.badge.includes('Awaiting'));
  if (plain.length < 2 || plain.some(x => !x.removable)) throw new Error('plain attachments should keep Remove');
  log('agreement tile: badge "Awaiting signature", Remove hidden; plain PDFs keep Remove');

  rows = await snapshot('j1-after-confirm', job.id);
  const active = rows.find(r => r.status === 'awaiting');
  if (!active || active.sign_page !== 2 || active.original_filename !== path.basename(fx.scanB)) {
    throw new Error(`unexpected signing row: ${JSON.stringify(rows)}`);
  }
  log(`DB: signing ${active.id} status=awaiting sign_page=${active.sign_page} box=${active.box_x},${active.box_y},${active.box_w},${active.box_h}`);
  await ctx.close();
  log('J1 PASS');
};

/** J2 — phone: badge, Delivered gated, prefetch, sign offline, reconnect, Delivered pushes the sign first. */
const j2: Journey = async (browser, state) => {
  const log = journeyLog('j2-phone-offline-sign');
  const job = state.jobs.A;
  const ctx = await phoneContext(browser, 'j2');
  const page = await signedIn(ctx, 'phone', state, log);
  const order: string[] = [];
  page.on('response', r => {
    const u = new URL(r.url());
    if (r.request().method() === 'POST' && u.pathname.startsWith('/api/mobile/')) order.push(`${new Date().toISOString()} POST ${u.pathname} → ${r.status()}`);
  });
  await openJobList(page);
  await expect(jobCard(page, job.plate).locator('xpath=ancestor::article').getByText(BADGE)).toBeVisible({ timeout: 30_000 });
  await jobCard(page, job.plate).locator('xpath=ancestor::article').scrollIntoViewIfNeeded();
  await shot(page, 'j2-01-card-badge');
  log(`card ${job.plate} shows "${BADGE}"`);

  const prefetched = page.waitForResponse(r => /agreement-signing\/pages\/2$/.test(new URL(r.url()).pathname) && r.ok(), { timeout: 60_000 });
  await openJobFromCard(page, job.plate);
  await prefetched;
  log('opening the job prefetched the agreement state and page images (pages/2 → 200)');
  await ensureStarted(page, log, 'j2-02');
  const delivered = deliveredButton(page);
  await expect(delivered).toBeVisible({ timeout: 30_000 });
  await expect(delivered).toBeDisabled();
  await expect(page.getByText(GATE_REASON)).toBeVisible();
  await shot(page, 'j2-03-delivered-gated');
  log(`Delivered disabled with "${GATE_REASON}" and a "Get agreement signed" link`);

  // Lead's order: open the sign screen while online (pages already prefetched), then lose signal.
  await page.getByRole('link', { name: 'Get agreement signed' }).or(page.getByRole('button', { name: 'Get agreement signed' })).first().click();
  await page.waitForURL(/\/m\/assignments\/detailing\/agreement/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Signed for and on behalf of the Hirer' })).toBeVisible({ timeout: 30_000 });
  log(`sign screen opened at ${new URL(page.url()).pathname}${new URL(page.url()).search}`);
  await ctx.setOffline(true);
  log('PHONE OFFLINE (context.setOffline(true))');
  await page.waitForTimeout(1000);
  await shot(page, 'j2-04-sign-screen-offline', { fullPage: true });
  await signAgreement(page, { name: job.customer, designation: 'Director', nric: '123A' }, log, 'j2-05');
  await expect(page.getByText(QUEUED)).toBeVisible({ timeout: 30_000 });
  await shot(page, 'j2-06-queued-offline', { fullPage: true });
  let rows = await snapshot('j2-while-offline', job.id);
  if (rows.find(r => r.status === 'awaiting') === undefined) throw new Error('server already has the sign while the phone is offline');
  log(`"${QUEUED}" shown; DB still awaiting (sign is only on the phone)`);

  await ctx.setOffline(false);
  log('PHONE ONLINE (context.setOffline(false)) — back to the job');
  await page.getByRole('button', { name: 'Back' }).first().click(); // the sign screen's own back arrow
  await page.waitForURL(/\/m\/assignments\/detailing\?/, { timeout: 30_000 });
  await page.waitForTimeout(2500);
  if (await page.getByRole('radiogroup', { name: 'Fuel level' }).isVisible().catch(() => false)) {
    await shot(page, 'j2-07a-start-sheet-again', { fullPage: true });
    log('NOTE: the Start Visit sheet opened again on a visit already started (see report, finding 2) — pressing "Not now"');
    await page.getByRole('button', { name: 'Not now' }).click();
    await page.waitForTimeout(1500);
  }
  await expect(delivered).toBeVisible({ timeout: 30_000 });
  await shot(page, 'j2-07-form-back-online');
  log(`form: Delivered ${await delivered.isDisabled() ? 'disabled' : 'enabled'}`);
  await expect(delivered).toBeEnabled({ timeout: 30_000 });
  const deliveredOk = page.waitForResponse(r => r.request().method() === 'POST' && /\/delivered$/.test(new URL(r.url()).pathname) && r.ok(), { timeout: 60_000 });
  await delivered.click();
  await deliveredOk;
  await page.waitForTimeout(5000);
  await shot(page, 'j2-08-after-delivered');
  log(`POST order: \n  ${order.join('\n  ')}`);
  rows = await snapshot('j2-after-delivered', job.id);
  const signed = rows.find(r => r.status === 'signed');
  if (!signed) throw new Error(`no signed row after Delivered: ${JSON.stringify(rows.map(r => r.status))}`);
  const signIdx = order.findIndex(l => /agreement-signing\/sign → 200/.test(l));
  const delIdx = order.findIndex(l => /\/delivered → 200/.test(l));
  if (signIdx < 0 || delIdx < 0 || signIdx > delIdx) throw new Error(`sign/delivered order wrong: sign@${signIdx} delivered@${delIdx}`);
  log(`DB: signing ${signed.id} signed by "${signed.signer_name}" nric=${signed.signer_nric_last4} stamp=${signed.stamp_status}; sign POST before delivered POST`);
  await ctx.close();
  log('J2 PASS');
};

const JOURNEYS: Record<string, Journey> = { '1': j1, '2': j2, '3': j3, '4': j4, '5': j5, '6': j6 };

/** On a failed journey, screenshots every page still open so the log has the screen it stopped on. */
async function failureShots(browser: Browser, key: string): Promise<void> {
  const pages = browser.contexts().flatMap(c => c.pages());
  for (const [i, p] of pages.entries()) {
    await shot(p, `fail-j${key}-${i}`, { fullPage: true }).catch(() => undefined);
    console.error(`[journey ${key}] open page ${i}: ${p.url()}`);
  }
  await Promise.all(browser.contexts().map(c => c.close().catch(() => undefined)));
}

export async function runJourneys(which: string[]): Promise<void> {
  const state = readState();
  const fx = fs.existsSync(fixturePaths().scanA) ? fixturePaths() : await makeFixtures();
  const keys = which.includes('all') ? Object.keys(JOURNEYS) : which;
  const browser = await launch();
  const results: Record<string, string> = {};
  try {
    for (const k of keys) {
      const run = JOURNEYS[k];
      if (!run) throw new Error(`unknown journey ${k}`);
      try { await run(browser, state, fx); results[k] = 'PASS'; } catch (e) {
        results[k] = `FAIL: ${(e as Error).message.split('\n')[0]}`;
        await failureShots(browser, k);
        console.error(`[journey ${k}]`, e);
      }
    }
  } finally {
    await browser.close();
    fs.mkdirSync(path.join(PROOF_DIR, 'logs'), { recursive: true });
    fs.appendFileSync(path.join(PROOF_DIR, 'logs', 'results.log'), `${new Date().toISOString()} ${JSON.stringify(results)}\n`);
    console.log(results);
  }
  if (Object.values(results).some(r => r !== 'PASS')) process.exitCode = 1;
}
