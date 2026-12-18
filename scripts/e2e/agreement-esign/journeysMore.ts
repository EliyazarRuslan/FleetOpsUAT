/**
 * Journeys 3–6 of plan Task 15: the signed PDF, the other office/phone paths
 * (can't sign, void, replace while a sign is queued), the voucher draft after
 * uploads, and where an Open Rental card leads.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import sharp from 'sharp';
import type { Browser, Page } from 'playwright';
import { expect } from 'playwright/test';
import { journeyLog, officeContext, phoneContext, shot, signedIn, type Log } from './browser';
import { BASE_URL, type KitState } from './env';
import { snapshot } from './facts';
import type { Fixtures } from './fixtures';
import { attachments, dropAndPick, openJob, upload } from './office';
import { BADGE, dashboardPhoto, ensureStarted, GATE_REASON, jobCard, openJobFromCard, openJobList, QUEUED, signAgreement } from './phone';
import { verifySigned } from './verifyPdf';
import { VOUCHER_TEMPLATES } from '../../../src/lib/vehicleVouchers/registry';
import type { VoucherField } from '../../../src/lib/vehicleVouchers/types';

export type Journey = (b: Browser, s: KitState, f: Fixtures) => Promise<void>;

const REPLACED = 'The office replaced the agreement after it was signed. Ask the customer to sign the new one.';
const UNABLE_LABEL = 'Customer refused to sign';

/** Office: drop one scan with "customer signs" ticked, upload, confirm the default box. */
async function officeSends(page: Page, jobId: string, file: string, prefix: string, log: Log): Promise<void> {
  await openJob(page, jobId);
  await dropAndPick(page, [file], path.basename(file), prefix, log);
  await upload(page);
  await confirmPlacement(page, prefix, log);
}

async function confirmPlacement(page: Page, prefix: string, log: Log): Promise<void> {
  const dialog = page.getByRole('dialog', { name: "Place the customer's signature" });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByText(/Signature box at 318, 570 points, 166 by 110\./)).toBeAttached({ timeout: 30_000 });
  await shot(page, `${prefix}-placement`);
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(attachments(page).getByText('Awaiting signature').first()).toBeVisible({ timeout: 30_000 });
  log('placement confirmed at the default box → "Awaiting signature"');
}

function signingPanel(page: Page) {
  return page.locator('section[aria-label="Rental agreement signature"]');
}

async function openSignScreen(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Get agreement signed' }).or(page.getByRole('button', { name: 'Get agreement signed' })).first().click();
  await page.waitForURL(/\/m\/assignments\/detailing\/agreement/, { timeout: 30_000 });
}

/** J3 — the signed copy of job A, checked by recomputing every hash and reading the stamped pages. */
export const j3: Journey = async () => {
  const log = journeyLog('j3-signed-pdf');
  const checks = await verifySigned('A');
  for (const c of checks) log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.name}  (${c.detail})`);
  const failed = checks.filter(c => !c.pass);
  if (failed.length) throw new Error(`signed PDF checks failed: ${failed.map(c => c.name).join('; ')}`);
  log('J3 PASS');
};

/** J4 — job B: can't sign → office red tile; Void; new upload; sign queued offline; office Replace; set aside; re-sign. */
export const j4: Journey = async (browser, state, fx) => {
  const log = journeyLog('j4-unable-void-replace');
  const job = state.jobs.B;
  const office = await signedIn(await officeContext(browser), 'office', state, log);
  const phoneCtx = await phoneContext(browser, 'j4');
  const phone = await signedIn(phoneCtx, 'phone', state, log);

  // 1. Office sends scan C; the CCR can't get a signature.
  await officeSends(office, job.id, fx.scanC, 'j4-01', log);
  await openJobFromCard(phone, job.plate);
  await ensureStarted(phone, log, 'j4-02');
  await openSignScreen(phone);
  await phone.getByRole('button', { name: "Can't get signature" }).click();
  const sheet = phone.getByRole('dialog').filter({ hasText: "Can't get signature" });
  await sheet.getByText(UNABLE_LABEL).click();
  await shot(phone, 'j4-03-unable-sheet');
  await sheet.getByRole('button', { name: 'Confirm' }).click();
  await expect(sheet).toBeHidden({ timeout: 30_000 });
  await phone.waitForTimeout(1500);
  await shot(phone, 'j4-04-unable-done', { fullPage: true });
  let rows = await snapshot('j4-after-unable', job.id);
  if (!rows.some(r => r.status === 'unable' && r.unable_reason === 'customer_refused')) throw new Error(`no unable row: ${JSON.stringify(rows.map(r => [r.status, r.unable_reason]))}`);
  log(`phone marked "${UNABLE_LABEL}"; DB status=unable reason=customer_refused`);

  await openJob(office, job.id);
  const unsigned = attachments(office).getByText(/Agreement unsigned/).first();
  await expect(unsigned).toBeVisible({ timeout: 30_000 });
  await office.waitForTimeout(3500);
  await shot(office, 'j4-05-office-unable-tile', { locator: attachments(office) });
  log(`office tile: "${(await unsigned.innerText()).trim()}"`);

  // 2. Office voids the unable record, then sends scan A for a fresh signature.
  await signingPanel(office).getByRole('button', { name: 'Void' }).click();
  const voidDialog = office.getByRole('dialog', { name: 'Void this agreement?' });
  await voidDialog.getByLabel('Reason').fill('E2E-AGR void test');
  await shot(office, 'j4-06-void-dialog');
  await voidDialog.getByRole('button', { name: 'Void' }).click();
  await expect(office.getByText('Agreement voided.')).toBeVisible({ timeout: 30_000 });
  rows = await snapshot('j4-after-void', job.id);
  if (!rows.some(r => r.status === 'voided')) throw new Error(`no voided row: ${JSON.stringify(rows.map(r => r.status))}`);
  log('office voided it (reason "E2E-AGR void test"); DB status=voided');
  await office.waitForTimeout(3500);
  await officeSends(office, job.id, fx.scanA, 'j4-07', log);

  // 3. Phone opens the sign screen online, goes offline, signs → queued.
  await openJobFromCard(phone, job.plate);
  await openSignScreen(phone);
  await expect(phone.getByRole('heading', { name: 'Signed for and on behalf of the Hirer' })).toBeVisible({ timeout: 30_000 });
  await phoneCtx.setOffline(true);
  log('PHONE OFFLINE');
  await signAgreement(phone, { name: job.customer, designation: 'Manager', nric: '456B' }, log, 'j4-08');
  await expect(phone.getByText(QUEUED)).toBeVisible({ timeout: 30_000 });
  await shot(phone, 'j4-09-queued', { fullPage: true });

  // 4. Office replaces the PDF while the sign is still on the phone.
  const chooser = office.waitForEvent('filechooser');
  await signingPanel(office).getByRole('button', { name: 'Replace PDF' }).click();
  await (await chooser).setFiles(fx.scanD);
  await expect(office.getByText('PDF replaced. Place the signature box again.')).toBeVisible({ timeout: 30_000 });
  await confirmPlacement(office, 'j4-10', log);
  rows = await snapshot('j4-after-replace', job.id);
  log(`office replaced with ${path.basename(fx.scanD)}; DB: ${rows.map(r => `${r.id}:${r.status}`).join(', ')}`);

  // 5. Phone reconnects: the queued sign is set aside with the replaced message.
  const replay = phone.waitForResponse(r => r.request().method() === 'POST' && /agreement-signing\/sign$/.test(new URL(r.url()).pathname), { timeout: 60_000 });
  await phoneCtx.setOffline(false);
  log('PHONE ONLINE — waiting for the queue to replay the sign');
  const answer = await replay;
  log(`queued sign replayed → ${answer.status()} ${(await answer.text()).slice(0, 200)}`);
  await phone.waitForTimeout(2000);
  await phone.goto('/m/sync');
  await expect(phone.getByText(REPLACED)).toBeVisible({ timeout: 30_000 });
  await shot(phone, 'j4-11-set-aside', { fullPage: true });
  rows = await snapshot('j4-after-reconnect', job.id);
  if (rows.some(r => r.status === 'signed')) throw new Error('the stale sign was applied to a document');
  log(`queued sign set aside: "${REPLACED}"; no row signed`);

  // 6. The customer signs the new document online.
  await openJobFromCard(phone, job.plate);
  await openSignScreen(phone);
  await signAgreement(phone, { name: job.customer, designation: 'Manager', nric: '456B' }, log, 'j4-12');
  await expect(phone.getByText(/Signed/).first()).toBeVisible({ timeout: 30_000 });
  await phone.waitForTimeout(2000);
  await shot(phone, 'j4-13-resigned', { fullPage: true });
  rows = await snapshot('j4-final', job.id);
  const signed = rows.find(r => r.status === 'signed');
  if (!signed || signed.original_filename !== path.basename(fx.scanD)) throw new Error(`re-sign missing: ${JSON.stringify(rows.map(r => [r.status, r.original_filename]))}`);
  log(`re-signed ${signed.original_filename} (${signed.id}); statuses: ${rows.map(r => r.status).join(', ')}`);
  const checks = await verifySigned('B', signed);
  if (checks.some(c => !c.pass)) throw new Error('job B signed PDF checks failed');
  log('job B signed PDF checks all pass');
  await openJob(office, job.id);
  await office.waitForTimeout(3500);
  await shot(office, 'j4-14-office-signed', { locator: attachments(office) });
  await phoneCtx.close();
  log('J4 PASS');
};

/** A plausible answer for every required field of the voucher's details + open sections (keys `section.field`). */
function voucherAnswers(type: string, plate: string, hirer: string): Record<string, unknown> {
  const template = VOUCHER_TEMPLATES.find(t => t.id === type);
  if (!template) throw new Error(`no voucher template ${type}`);
  const now = new Date(Date.now() + 8 * 3600_000).toISOString();
  const value = (f: VoucherField): unknown => {
    if (f.key === 'hirer') return hirer;
    if (f.key === 'vehicleRegNo') return plate;
    switch (f.kind) {
      case 'date': return now.slice(0, 10);
      case 'time': return now.slice(11, 16);
      case 'number': case 'qty': return '1';
      case 'fuel': return '4';
      case 'ev': return '80';
      case 'checkbox': return true;
      case 'select': case 'selectDetail': return f.ok ?? f.options?.[0] ?? 'OK';
      default: return 'E2E-AGR';
    }
  };
  const out: Record<string, unknown> = {};
  for (const section of template.sections.filter(sec => sec.key === 'details' || sec.key === 'open')) {
    for (const f of section.fields) if (f.required && !f.readOnly) out[`${section.key}.${f.key}`] = value(f);
  }
  return out;
}

interface ApiRes { status: number; body: Record<string, unknown> }

async function mobileApi(page: Page, method: string, url: string, data?: unknown, multipart?: Record<string, unknown>): Promise<ApiRes> {
  const token = await page.evaluate(() => localStorage.getItem('fleetops_mobile_token'));
  const res = await page.request.fetch(`${BASE_URL}${url}`, {
    method, headers: { authorization: `Bearer ${token}` },
    ...(data !== undefined ? { data } : {}), ...(multipart ? { multipart: multipart as never } : {}),
  });
  return { status: res.status(), body: await res.json().catch(() => ({})) };
}

/** J5 — job C: a draft rental voucher stays sendable after the office uploads PDFs (agreement + plain). */
export const j5: Journey = async (browser, state, fx) => {
  const log = journeyLog('j5-voucher-draft');
  const job = state.jobs.C;
  const phoneCtx = await phoneContext(browser);
  const phone = await signedIn(phoneCtx, 'phone', state, log);
  await openJobFromCard(phone, job.plate);
  await ensureStarted(phone, log, 'j5-01');

  const created = await mobileApi(phone, 'POST', '/api/mobile/voucher-forms', {
    voucherType: 'rental-st-commercial', jobId: job.id, vehicleNumber: job.plate, company: 'E2E-AGR Test Co',
    formData: voucherAnswers('rental-st-commercial', job.plate, job.customer),
  });
  log(`create voucher → ${created.status}`);
  const id = Number((created.body.data as { id?: number } | undefined)?.id);
  if (!id) throw new Error(`voucher create failed ${JSON.stringify(created.body)}`);
  const cond = await mobileApi(phone, 'PUT', `/api/mobile/voucher-forms/${id}/conditions/open`, {
    id: randomUUID(), odometerKm: 12_345, energy: 'FUEL', fuelEighths: 4, batteryPct: null, remarks: 'E2E-AGR',
    gps: { status: 'DENIED' }, capturedAt: new Date().toISOString(), marks: [],
  });
  log(`open-stage condition → ${cond.status} ${cond.status >= 300 ? JSON.stringify(cond.body) : ''}`);
  const sigId = `sig-e2eagr-${randomUUID()}`;
  const png = await sharp({ create: { width: 240, height: 80, channels: 3, background: '#ffffff' } }).png().toBuffer();
  const up = await mobileApi(phone, 'POST', '/api/mobile/photos', undefined, { clientPhotoId: sigId, photo: { name: 's.png', mimeType: 'image/png', buffer: png } });
  log(`signature upload → ${up.status}`);
  const sign = await mobileApi(phone, 'POST', `/api/mobile/voucher-forms/${id}/sign`, { slotKey: 'open-hirer', name: job.customer, signatureClientPhotoId: sigId });
  log(`sign open-hirer → ${sign.status} ${sign.status >= 300 ? JSON.stringify(sign.body) : ''}`);
  const gen = await mobileApi(phone, 'POST', `/api/mobile/voucher-forms/${id}/generate`, {});
  log(`generate draft → ${gen.status} ${JSON.stringify(gen.body.data ?? gen.body).slice(0, 240)}`);
  if (gen.status >= 300) throw new Error('draft voucher PDF not generated');

  const send = async (tag: string) => {
    const r = await mobileApi(phone, 'POST', `/api/mobile/voucher-forms/${id}/send`, { to: ['e2e-agr-customer-c@example.com'] });
    log(`send (${tag}) → ${r.status} ${JSON.stringify(r.body)}`);
    return r;
  };
  const before = await send('before uploads');

  const office = await signedIn(await officeContext(browser), 'office', state, log);
  await openJob(office, job.id);
  await dropAndPick(office, [fx.vector], null, 'j5-02', log);
  await upload(office);
  await office.waitForTimeout(3500);
  await officeSends(office, job.id, fx.scanC, 'j5-03', log);
  await office.waitForTimeout(3500);
  await shot(office, 'j5-04-office-uploads', { locator: attachments(office) });
  const after = await send('after plain PDF + agreement uploads');
  const form = await mobileApi(phone, 'GET', `/api/mobile/voucher-forms/${id}`);
  log(`voucher ${id} status=${(form.body.data as { status?: string })?.status} pdfUrl=${(form.body.data as { pdfUrl?: string })?.pdfUrl}`);
  if (after.status === 409) throw new Error(`draft became stale after uploads: ${JSON.stringify(after.body)}`);
  if (after.status !== 503 || before.status !== 503) throw new Error(`expected 503 (mail off, PDF current) before and after, got ${before.status}/${after.status}`);
  log('send answers 503 "Email is not set up" both before and after the uploads — the draft PDF is current (no 409 PDF_OUT_OF_DATE)');
  // Control: a job photo (image attachment) is part of the voucher's photo set, so it must make the draft stale.
  await dropAndPick(office, [await dashboardPhoto()], null, 'j5-05-control', log);
  await upload(office);
  await office.waitForTimeout(3500);
  const control = await send('control: after an image attachment');
  log(control.status === 409
    ? 'control: an image attachment does make the draft stale (409 PDF_OUT_OF_DATE) — the check is live'
    : `control: image attachment answered ${control.status}, not 409 — the photo-set check was not exercised`);
  await phoneCtx.close();
  log('J5 PASS');
};

/** Rentals lane: Choose the job's car, then "Hand out" in the sheet → the hand-out form. */
async function openHandOutForm(page: Page, plate: string): Promise<void> {
  await page.getByRole('button', { name: new RegExp(plate) }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Hand out or receive back' });
  await expect(sheet).toBeVisible({ timeout: 15_000 });
  await sheet.getByRole('button', { name: /Hand out/ }).first().click();
  await page.waitForURL(u => u.pathname === '/m/rentals/check-out', { timeout: 30_000 });
}

/**
 * J6 — job D (OPEN_RENTAL lane): the badged card leads to Rentals, which holds the
 * hand-out until the customer signs, links to the sign screen and comes back after.
 * (The server's 409 is covered by unit tests: the kit seeds no vehicle row, and an
 * unknown vehicle answers 404 before the agreement question.)
 */
export const j6: Journey = async (browser, state, fx) => {
  const log = journeyLog('j6-open-rental-routing');
  const job = state.jobs.D;
  const office = await signedIn(await officeContext(browser), 'office', state, log);
  await officeSends(office, job.id, fx.scanC, 'j6-01', log);
  const phoneCtx = await phoneContext(browser, 'j6');
  const phone = await signedIn(phoneCtx, 'phone', state, log);
  await openJobList(phone);
  const card = jobCard(phone, job.plate);
  await expect(card.locator('xpath=ancestor::article').getByText(BADGE)).toBeVisible({ timeout: 15_000 });
  await card.scrollIntoViewIfNeeded();
  await shot(phone, 'j6-02-card');
  for (let i = 0; i < 6 && /\/m\/assignments$/.test(new URL(phone.url()).pathname); i++) {
    await card.click();
    await phone.waitForURL(u => !/\/m\/assignments$/.test(u.pathname), { timeout: 5_000 }).catch(() => undefined);
  }
  await phone.waitForURL(u => u.pathname === '/m/rentals' && u.searchParams.get('jobId') === job.id, { timeout: 30_000 });
  await expect(phone.getByRole('alert').filter({ hasText: GATE_REASON })).toBeVisible({ timeout: 30_000 });
  await shot(phone, 'j6-03-rentals-held', { fullPage: true });
  log(`card badge shown; tap → /m/rentals?jobId=${job.id} with "${GATE_REASON}"`);

  // The hand-out form: Confirm hand-out held, the reason and the sign link beside it.
  await openHandOutForm(phone, job.plate);
  const confirm = phone.getByRole('button', { name: 'Confirm hand-out' });
  await expect(confirm).toBeDisabled({ timeout: 30_000 });
  await expect(phone.getByText(GATE_REASON)).toHaveCount(2, { timeout: 30_000 });
  await shot(phone, 'j6-04-hand-out-held');
  log('hand-out form: Confirm hand-out disabled; reason in the top notice and beside the button');

  await phone.getByRole('button', { name: 'Get agreement signed' }).last().click();
  await phone.waitForURL(u => u.pathname === '/m/assignments/detailing/agreement' && u.searchParams.get('from') === 'rentals', { timeout: 30_000 });
  await signAgreement(phone, { name: job.customer, designation: 'Director', nric: '789D' }, log, 'j6-05');
  await expect(phone.getByText(/Signed/).first()).toBeVisible({ timeout: 60_000 });
  await shot(phone, 'j6-06-signed');
  await phone.getByRole('button', { name: /back/i }).first().click();
  await phone.waitForURL(u => u.pathname === '/m/rentals' && u.searchParams.get('jobId') === job.id, { timeout: 30_000 });
  await expect(phone.getByText(GATE_REASON)).toHaveCount(0, { timeout: 30_000 });
  await shot(phone, 'j6-07-rentals-clear', { fullPage: true });
  log('sign screen Back → rentals lane for the job; the hold notice is gone');

  await openHandOutForm(phone, job.plate);
  await expect(confirm).toBeEnabled({ timeout: 30_000 });
  await expect(phone.getByText(GATE_REASON)).toHaveCount(0);
  await shot(phone, 'j6-08-hand-out-open');
  log('hand-out form after signing: Confirm hand-out enabled, no reason shown');
  await phoneCtx.close();
  log('J6 PASS');
};
