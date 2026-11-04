// Pre-open QC end-to-end (plan Task 5.6). Opt-in: E2E_PREOPEN=1, config
// e2e/playwright.preopen.config.ts (fixtures, setting snapshot and dev server
// in global setup). Needs the pre-open DDL and permission seed on the dev DB.
//   1. Phone: a Pre-Open Check with defects → POC-… on /pre-open (Prep) with
//      derived actions (panel, two tyres, kit, warning lights).
//   2. Prep: the CCE sends the panel to a workshop and marks the rest Done; a
//      manager waives the panel (left as is) → READY_FOR_QC.
//   3. QC: a QC Lead (not the doer) verifies all and signs Ready for Delivery;
//      the QC Log PDF opens; the CCE confirms Available.
//   4. Warn: a check-out of a plate with no check goes ahead with a warning.
//   5. Phone: the open leg on the test plate carries the scratch "Recorded at
//      pre-open check" (WAIVED, so carried — owner decision Q11). It runs before
//      the check-out because only an unconsumed pass seeds a new open leg;
//      the leg keeps its stored baseline afterwards (open question 9).
//   6. Block: no check → 409 → manager override books it; OVERRIDE in history.
//   7. The test plate's check-out consumes the sign-off; a second is blocked.
//   8. A rental check-in of a passed-but-unused plate lapses its check.
//   9. Private file checks (runbook §6).
// Staff steps go through the real staff routes with E2E sessions; the web
// Open Rentals modal (PreOpenAlert / PreOpenDialog) is not driven here — it
// needs an Open Rentals job fixture; its behaviour is unit-tested in
// src/components/preopen/preopen.test.tsx.
import { expect, request, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as fx from './db/preopenFixtures';
import { expectCarriedScratch, fileStage1, mobileSession, openLegOn } from './preopen.mobile';
import { actionOp, api, checkIn, checkOut, checkView, qcPass, sendToWorkshop, staffPage } from './preopen.staff';
import { enabled, readState, type PreopenE2EState } from './preopen.state';
import { PREOPEN_E2E_BASE } from './playwright.preopen.config';

test.skip(!enabled(), 'E2E_PREOPEN=1 not set');
test.describe.configure({ mode: 'serial' });

let state: PreopenE2EState;
let photo: string;
/** Filled as the serial flow goes. */
const flow = { checkId: '', ref: '', openLegVoucherId: 0 };

test.beforeAll(async () => {
  const s = readState();
  if (!s) throw new Error('pre-open E2E state missing — global setup did not run');
  state = s;
  photo = path.resolve(__dirname, '..', 'test-results', 'playwright-preopen', `scratch-${s.run}.jpg`);
  fs.mkdirSync(path.dirname(photo), { recursive: true });
  // A small generated photo — never a real one.
  await sharp({ create: { width: 800, height: 600, channels: 3, background: '#8a9aa8' } })
    .composite([{ input: Buffer.from('<svg width="800" height="600"><rect x="250" y="280" width="300" height="12" fill="#5a2a2a"/></svg>') }])
    .jpeg({ quality: 80 }).toFile(photo);
});

test('1 — Stage 1 on the phone raises a POC check with derived prep actions', async ({ page, context, browser }) => {
  await mobileSession(context, state.ccr);
  const voucherId = await fileStage1(page, state.plates.test, photo, true);

  await expect.poll(() => fx.checkByVoucher(voucherId), { timeout: 60_000 }).not.toBeNull();
  const check = (await fx.checkByVoucher(voucherId)) as fx.CheckRow;
  expect(check.ref).toMatch(/^POC-\d{4}-\d{5}$/);
  expect(check.status).toBe('SUBMITTED');
  flow.checkId = check.id;
  flow.ref = check.ref;

  const cce = await staffPage(browser, state.cce);
  await cce.goto(`/pre-open?tab=prep&q=${state.plates.test}`);
  await expect(cce.getByRole('region', { name: 'Pre-open checks' })).toContainText(check.ref);
  await cce.getByRole('button', { name: `Open details for ${state.plates.test} pre-open check` }).click();
  await expect(cce.getByRole('dialog', { name: state.plates.test })).toContainText(check.ref);

  const view = await checkView(cce, check.id);
  expect(view.actions.map((a) => a.category).sort()).toEqual(['BODYWORK', 'ELECTRICAL', 'KIT', 'TYRES', 'TYRES']);
  expect(view.actions.map((a) => a.fieldRef)).toEqual(expect.arrayContaining([
    'tyre:FL:LEGAL', 'tyre:RR:AGE', 'field:kit.wheelNutKey', 'field:electrical.warningLights',
  ]));
  expect(view.actions.find((a) => a.category === 'BODYWORK')?.fieldRef).toMatch(/^mark:/);
  expect(await fx.eventKinds(state.plates.test)).toContain('CREATED');
});

test('2 — prep: workshop, Done with notes, a manager waives the panel → READY_FOR_QC', async ({ browser }) => {
  const cce = await staffPage(browser, state.cce);
  const view = await checkView(cce, flow.checkId);
  const panel = view.actions.find((a) => a.category === 'BODYWORK');
  if (!panel) throw new Error('no bodywork action');

  const sent = await sendToWorkshop(cce, flow.checkId, [panel.id]);
  expect(sent.status, JSON.stringify(sent.body)).toBe(201);
  expect((sent.body.data as { workshopJobId?: string }).workshopJobId).toBeTruthy();

  for (const a of view.actions.filter((x) => x.id !== panel.id)) {
    const r = await actionOp(cce, flow.checkId, a.id, { op: 'done', note: `E2E done: ${a.category.toLowerCase()} sorted` });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  }

  const manager = await staffPage(browser, state.manager);
  const waived = await actionOp(manager, flow.checkId, panel.id, {
    op: 'waive', note: 'E2E: customer accepts the light scratch, no respray before delivery',
  });
  expect(waived.status, JSON.stringify(waived.body)).toBe(200);

  const after = await checkView(cce, flow.checkId);
  expect(after.status).toBe('READY_FOR_QC');
  expect(after.actions.find((a) => a.id === panel.id)?.status).toBe('WAIVED');
  expect(after.actions.find((a) => a.id === panel.id)?.workshopJobId).toBeTruthy();
});

test('3 — QC Lead verifies all, signs Ready for Delivery, the QC Log opens; Available confirmed', async ({ browser }) => {
  const qc = await staffPage(browser, state.qcLead);
  await qc.goto(`/pre-open?tab=qc&check=${flow.checkId}`);
  const drawer = qc.getByRole('dialog', { name: state.plates.test });
  const total = (await checkView(qc, flow.checkId)).actions.length;
  for (let n = 1; n <= total; n += 1) {
    await drawer.getByRole('button', { name: 'Verify', exact: true }).first().click();
    await expect.poll(async () => (await checkView(qc, flow.checkId)).actions.filter((a) => a.verifiedAt).length).toBe(n);
  }

  await drawer.getByRole('button', { name: 'Ready for Delivery' }).click();
  await qc.getByRole('button', { name: 'Sign off', exact: true }).click();
  const log = drawer.getByRole('link', { name: 'View QC Log' });
  await expect(log).toBeVisible({ timeout: 60_000 });
  await expect(log).toHaveAttribute('target', '_blank');
  const pdf = await qc.request.get(String(await log.getAttribute('href')));
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');

  const row = (await fx.checkById(flow.checkId)) as fx.CheckRow;
  expect(row.status).toBe('QC_PASSED');
  expect(row.qcPdfUrl).toMatch(new RegExp(`^/uploads/preopen-qc/${flow.checkId}/[0-9a-f-]{36}\\.pdf$`, 'i'));
  expect(await fx.eventKinds(state.plates.test)).toContain('QC_PASS');

  const cce = await staffPage(browser, state.cce);
  await cce.goto(`/pre-open?tab=all&check=${flow.checkId}`);
  const card = cce.getByRole('dialog', { name: state.plates.test }).getByRole('region', { name: 'Vehicle status' });
  await card.getByRole('radio', { name: 'Available' }).check();
  await card.getByRole('button', { name: 'Confirm status' }).click();
  await expect(card).toContainText('Confirmed: Available');
  await expect.poll(() => fx.registerStatus(state.plates.test)).toBe('Available');
});

test('4 — warn mode: a check-out with no check goes ahead with a warning', async ({ browser }) => {
  const cce = await staffPage(browser, state.cce);
  const r = await checkOut(cce, state.plates.warn);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  expect(r.body.preOpenWarning).toMatchObject({ kind: 'MISSING' });
  expect(await fx.eventKinds(state.plates.warn)).toContain('WARN');
});

test('5 — the open leg on the test plate carries the waived scratch from the pre-open', async ({ page, context }) => {
  await mobileSession(context, state.ccr);
  flow.openLegVoucherId = await openLegOn(page, state.plates.test);
});

test('6 — block mode: no check → 409 → manager override books it; OVERRIDE in history', async ({ browser }) => {
  await fx.setEnforcement('block', state.manager.id); // what Settings → Pre-open QC writes

  const cce = await staffPage(browser, state.cce);
  const refused = await checkOut(cce, state.plates.block);
  expect(refused.status).toBe(409);
  expect(refused.body).toMatchObject({ code: 'PREOPEN_REQUIRED', kind: 'MISSING', canOverride: false });

  const manager = await staffPage(browser, state.manager);
  const offered = await checkOut(manager, state.plates.block);
  expect(offered.status).toBe(409);
  expect(offered.body).toMatchObject({ code: 'PREOPEN_REQUIRED', canOverride: true });
  const booked = await checkOut(manager, state.plates.block, {
    preOpenOverride: { reason: 'E2E: customer waiting, QC Lead off today' },
  });
  expect(booked.status, JSON.stringify(booked.body)).toBe(200);
  expect(await fx.eventKinds(state.plates.block)).toContain('OVERRIDE');

  const history = await api(cce, 'GET', `/api/vehicle-history?vehicle=${state.plates.block}`);
  expect(history.status).toBe(200);
  expect(JSON.stringify(history.body)).toContain('Pre-open check overridden');
});

test('7 — the test plate check-out consumes the sign-off; a second check-out is blocked', async ({ browser, page, context }) => {
  const cce = await staffPage(browser, state.cce);
  const first = await checkOut(cce, state.plates.test);
  expect(first.status, JSON.stringify(first.body)).toBe(200);
  expect(first.body.preOpenWarning).toBeUndefined();
  const consumed = (await fx.checkById(flow.checkId)) as fx.CheckRow;
  expect(consumed).toMatchObject({ status: 'CONSUMED', consumedByKind: 'RENTAL_CHECK_OUT' });
  expect(consumed.consumedRef).toMatch(/^event:\d+$/);
  expect(await fx.eventKinds(state.plates.test)).toContain('CONSUMED');

  const second = await checkOut(cce, state.plates.test);
  expect(second.status).toBe(409);
  expect(second.body).toMatchObject({ code: 'PREOPEN_REQUIRED', kind: 'USED' });

  // The open leg keeps its stored baseline after consumption.
  await mobileSession(context, state.ccr);
  await page.goto(`/m/voucher-forms/detail?id=${flow.openLegVoucherId}`);
  await expectCarriedScratch(page);
});

test('8 — a rental check-in of a passed-but-unused plate lapses its check', async ({ browser, page, context }) => {
  await mobileSession(context, state.ccr);
  const voucherId = await fileStage1(page, state.plates.lapse, photo, false);
  await expect.poll(() => fx.checkByVoucher(voucherId), { timeout: 60_000 }).not.toBeNull();
  const check = (await fx.checkByVoucher(voucherId)) as fx.CheckRow;
  expect(check.status).toBe('READY_FOR_QC'); // a clean Stage 1 raises no actions

  const qc = await staffPage(browser, state.qcLead);
  const passed = await qcPass(qc, check.id);
  expect(passed.status, JSON.stringify(passed.body)).toBe(200);

  const cce = await staffPage(browser, state.cce);
  const back = await checkIn(cce, state.plates.lapse);
  expect(back.status, JSON.stringify(back.body)).toBe(200);
  await expect.poll(async () => (await fx.checkByVoucher(voucherId))?.status).toBe('LAPSED');
  expect((await fx.checkByVoucher(voucherId))?.lapsedAt).toBeTruthy();
  expect(await fx.eventKinds(state.plates.lapse)).toContain('LAPSED');
});

test('9 — private file checks: the QC Log is served only by the pre-open PDF route', async ({ browser }) => {
  const row = (await fx.checkById(flow.checkId)) as fx.CheckRow;
  const url = String(row.qcPdfUrl);
  const rest = url.replace(/^\/uploads\/preopen-qc\//, '');
  const cce = await staffPage(browser, state.cce);
  for (const p of [url, `/uploads/PreOpen-QC/${rest}`, `/uploads/%70reopen-qc/${rest}`, `/api/media/preopen-qc/${rest}`]) {
    const res = await cce.request.get(p, { maxRedirects: 0 });
    expect(res.status(), p).toBe(404);
  }
  const anonymous = await request.newContext({ baseURL: PREOPEN_E2E_BASE });
  const noSession = await anonymous.get(`/api/pre-open/${flow.checkId}/pdf`, { maxRedirects: 0 });
  expect(noSession.status()).toBe(401);
  await anonymous.dispose();

  expect(fs.existsSync(path.join(fx.PREOPEN_PRIVATE_ROOT, 'preopen-qc', rest))).toBe(true);
  expect(fs.existsSync(path.join(fx.PREOPEN_UPLOADS_ROOT, 'preopen-qc'))).toBe(false);
});
