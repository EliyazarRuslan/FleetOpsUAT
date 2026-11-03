// Vendor portal end-to-end (plan Task 5.4). Opt-in: E2E_VENDOR=1, config
// e2e/playwright.vendor.config.ts (fixtures + dev server in global setup).
//
// Staff steps (approve, markup, CUSTOMER PDF) run in Node against the same
// server modules the staff routes call — there is no staff test account on the
// shared dev/UAT DB to sign in with, and minting a staff session is not done.
import { expect, test, type Browser, type Page } from '@playwright/test';
import path from 'node:path';
import { getPool, sql } from '../src/lib/db';
import { loadQuotationDocument } from '../src/server/vendorPortal/quotationDocument';
import { setQuotationMarkup } from '../src/server/vendorPortal/markup';
import * as engine from '../src/server/workflow/engine';
import { enabled, readState, type VendorE2EState } from './vendor-portal.state';

const SHOTS = process.env.E2E_VENDOR_SHOTS
  ?? '/private/tmp/claude-1728365160/-Users-eliyazar-Documents-MX-Project-fleetops-command-center/d7aaaf23-b205-4127-913b-7a3d69bd8717/scratchpad/m5';
const NEW_PASSWORD = 'Harbour-Lantern-2026!';

test.skip(!enabled(), 'E2E_VENDOR=1 not set');
test.describe.configure({ mode: 'serial' });

let state: VendorE2EState;
test.beforeAll(() => {
  const s = readState();
  if (!s) throw new Error('vendor E2E state missing — global setup did not run');
  state = s;
});

async function snap(page: Page, name: string): Promise<void> {
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await page.screenshot({ path: path.join(SHOTS, `${name}-${width}.png`), fullPage: true });
  }
}

/** A browser context per vendor, each with its own client IP (rightmost X-Forwarded-For hop). */
async function vendorPage(browser: Browser, ip: string): Promise<Page> {
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-For': ip }, viewport: { width: 1440, height: 900 } });
  return ctx.newPage();
}

async function signIn(page: Page, username: string, password: string): Promise<void> {
  await page.goto('/v/login');
  await page.getByLabel('Email', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function changePassword(page: Page, temp: string): Promise<void> {
  await expect(page).toHaveURL(/\/v\/password$/);
  await page.getByLabel('Temporary password', { exact: true }).fill(temp);
  await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel('Confirm new password', { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page).toHaveURL(/\/v(\?.*)?$/);
}

async function fillLine(page: Page, n: number, type: 'Labour' | 'Part', desc: string, qty: string, unit: string) {
  await page.getByRole('radiogroup', { name: `Line ${n} type` }).getByRole('radio', { name: type }).click();
  await page.getByRole('combobox', { name: `Line ${n} description` }).fill(desc);
  await page.getByLabel(`Line ${n} quantity`, { exact: true }).fill(qty);
  await page.getByLabel(`Line ${n} unit price`, { exact: true }).fill(unit);
}

test('vendor quotes, staff approves and prices, vendor hands back', async ({ browser }) => {
  const { vendorA, job, staffUserId } = state;
  const page = await vendorPage(browser, '10.250.0.1');

  // 1. Temporary password → forced change.
  await signIn(page, vendorA.username, vendorA.password);
  await snap(page, '01-forced-password-change');
  await changePassword(page, vendorA.password);

  // 2. Home: the released job sits in "Quote needed".
  await expect(page.getByRole('link', { name: /Quote needed/ })).toBeVisible();
  const cta = page.getByRole('link', { name: `Write quote — ${job.plate}` });
  await expect(cta).toBeVisible();
  await snap(page, '02-home-quote-needed');

  // 3. Three-line quote, $800 subtotal.
  await cta.click();
  await expect(page).toHaveURL(new RegExp(`/v/jobs/${job.workshopJobId}$`));
  await expect(page.getByRole('heading', { name: 'Write your quote' })).toBeVisible();
  await fillLine(page, 1, 'Labour', 'Brake service labour', '2', '150');
  await page.getByRole('button', { name: /Add line/ }).click();
  await fillLine(page, 2, 'Part', 'Front brake pads', '1', '350');
  await page.getByRole('button', { name: /Add line/ }).click();
  await fillLine(page, 3, 'Part', 'Brake fluid DOT4', '2', '75');
  await expect(page.getByLabel('Quote totals')).toContainText('800.00');
  await snap(page, '03-quote-editor');
  await page.getByRole('button', { name: 'Review & send' }).click();
  await expect(page.getByRole('dialog')).toContainText('800.00');
  await snap(page, '04-review-sheet');
  await page.getByRole('dialog').getByRole('button', { name: 'Send quote' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  const pool = await getPool();
  const quote = async () => (await pool.request().input('q', sql.Int, job.quotationId)
    .query('SELECT status, subtotal, revision FROM quotations WHERE id = @q')).recordset[0];
  await expect.poll(async () => (await quote()).status).toBe('PENDING');
  expect(Number((await quote()).subtotal)).toBe(800);
  await snap(page, '05-waiting-for-approval');

  // 4. Staff approves (engine, GB_QUOTA: $800 ≤ $1,000 manager threshold).
  const inst = await engine.getInstanceForObject('QUOTATION', String(job.quotationId));
  expect(inst, 'an approval instance is open').toBeTruthy();
  const approved = await engine.approve({ instanceId: inst!.id, userId: staffUserId, roles: ['super_admin'], comment: 'E2E approve' });
  expect(approved.success, approved.error).toBe(true);

  // 5. Vendor sees Authorised.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Authorised — you may proceed' })).toBeVisible();
  await snap(page, '06-authorised');

  // 6. Staff markup ×1.3 labour / ×1.5 parts, then the CUSTOMER PDF.
  const items = (await pool.request().input('q', sql.Int, job.quotationId)
    .query('SELECT id, item_type FROM quotation_items WHERE quotation_id = @q ORDER BY sort_order, id')).recordset as { id: number; item_type: string }[];
  expect(items.map((i) => i.item_type)).toEqual(['labor', 'material', 'material']);
  const pricing = await setQuotationMarkup(
    { userId: staffUserId, email: 'admin@fleetops.local', role: 'super_admin', roles: ['super_admin'], branchId: null },
    job.quotationId,
    items.map((i) => ({ itemId: i.id, factor: i.item_type === 'labor' ? 1.3 : 1.5 })),
  );
  // 300×1.3 + 350×1.5 + 150×1.5 = 390 + 525 + 225
  expect(pricing.customerTotals?.subtotal).toBe(1140);
  const doc = await loadQuotationDocument(job.quotationId, 'CUSTOMER');
  expect(doc.bytes.byteLength).toBeGreaterThan(1000);
  expect(Buffer.from(doc.bytes.slice(0, 5)).toString('latin1')).toBe('%PDF-');
  test.info().annotations.push({ type: 'pdf', description: `${doc.filename} ${doc.bytes.byteLength} bytes (application/pdf is set by the staff route)` });

  // 7. Vendor: Ready to Return → planner job READY_RETURN.
  await page.reload();
  await page.getByRole('button', { name: /Ready to Return/ }).click();
  await page.getByLabel('Repair work is complete').check();
  await page.getByLabel('Vehicle is ready for collection').check();
  await snap(page, '07-ready-return-sheet');
  const handedBack = page.waitForResponse((r) => r.url().endsWith(`/api/vendor/jobs/${job.workshopJobId}/ready-return`) && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Confirm Ready to Return' }).click();
  expect((await handedBack).status()).toBe(200);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('#completed-heading')).toHaveText('Ready to Return');
  await snap(page, '08-returned');
  const dj = await pool.request().input('d', sql.NVarChar(100), job.detailingJobId)
    .query('SELECT status, ready_return_at FROM fc_detailing_jobs WHERE id = @d');
  expect(dj.recordset[0].status).toBe('READY_RETURN');
  expect(dj.recordset[0].ready_return_at).toBeTruthy();
  await page.context().close();
});

test('a second vendor cannot open the first vendor\'s job (not-found view)', async ({ browser }) => {
  const { vendorB, job } = state;
  const page = await vendorPage(browser, '10.250.0.2');
  await signIn(page, vendorB.username, vendorB.password);
  await changePassword(page, vendorB.password);
  const res = await page.request.get(`/api/vendor/jobs/${job.workshopJobId}`);
  expect(res.status()).toBe(404);
  await page.goto(`/v/jobs/${job.workshopJobId}`);
  await expect(page.getByRole('heading', { name: "This job isn't available" })).toBeVisible();
  await expect(page.getByText(job.plate)).toHaveCount(0);
  await snap(page, '09-cross-vendor-not-found');
  await page.context().close();
});

test('five wrong passwords lock the account', async ({ browser }) => {
  const { vendorLock } = state;
  const page = await vendorPage(browser, '10.250.0.3');
  for (let i = 0; i < 5; i += 1) {
    await signIn(page, vendorLock.username, `Wrong-password-${i}-xx`);
    await expect(page.getByRole('alert').filter({ hasText: 'Invalid username or password' })).toBeVisible();
  }
  const row = (await (await getPool()).request().input('id', sql.NVarChar(100), vendorLock.vendorUserId)
    .query('SELECT failed_logins, DATEDIFF(SECOND, GETDATE(), locked_until) AS lock_s FROM fc_vendor_users WHERE id = @id')).recordset[0];
  expect(Number(row.failed_logins)).toBe(5);
  expect(Number(row.lock_s)).toBeGreaterThan(14 * 60);

  // 6th attempt with the CORRECT password is refused. The route discloses the
  // lock (423 "Account locked — try again after HH:mm") to the right password,
  // but the per-username rate limit (5 / 15 min) answers this 6th attempt first.
  await signIn(page, vendorLock.username, vendorLock.password);
  const alert = page.getByRole('alert').filter({ hasText: /Account locked|Too many attempts/ });
  await expect(alert).toBeVisible();
  test.info().annotations.push({ type: 'lockout-6th', description: (await alert.innerText()).trim() });
  await expect(page).toHaveURL(/\/v\/login$/);
  await snap(page, '10-lockout');
  await page.context().close();
});
