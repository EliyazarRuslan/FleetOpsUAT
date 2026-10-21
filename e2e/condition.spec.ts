// Vehicle-condition end-to-end (plan Task 5.3). Opt-in: E2E_CONDITION=1,
// config e2e/playwright.condition.config.ts (fixtures + dev server in global
// setup). A CCR with a minted mobile session runs two rental vouchers:
//   A (online):  open leg — 2 marks (1 Major with a photo), readings, confirm,
//                customer + CCR sign → close leg — baseline marks "Already
//                there", one Repaired, a new mark, fuel lower → −x/8 → sign →
//                Generate (PDF url + content type) → Send → mailer is off.
//   B (offline): open leg signed online; close leg signed with the network
//                off → "Signed — will sync" → back online → voucher SIGNED.
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { getPool, sql } from '../src/lib/db';
import { enabled, readState, type ConditionE2EState } from './condition.state';

const SHOTS = process.env.E2E_CONDITION_SHOTS
  ?? '/private/tmp/claude-1728365160/-Users-eliyazar-Documents-MX-Project-fleetops-command-center-backups/70e2170e-b13c-4482-8b94-a9647de6df82/scratchpad/m5c';

test.skip(!enabled(), 'E2E_CONDITION=1 not set');
test.describe.configure({ mode: 'serial' });

let state: ConditionE2EState;
let photoPath: string;
test.beforeAll(async () => {
  const s = readState();
  if (!s) throw new Error('condition E2E state missing — global setup did not run');
  state = s;
  fs.mkdirSync(SHOTS, { recursive: true });
  photoPath = path.resolve(__dirname, '..', 'test-results', 'playwright-condition', `dent-${s.run}.jpg`); // outputDir: emptied every run
  fs.mkdirSync(path.dirname(photoPath), { recursive: true });
  // A small generated "damage" photo — never a real one.
  await sharp({ create: { width: 800, height: 600, channels: 3, background: '#8a9aa8' } })
    .composite([{ input: Buffer.from('<svg width="800" height="600"><circle cx="400" cy="300" r="90" fill="#5a2a2a"/></svg>') }])
    .jpeg({ quality: 80 }).toFile(photoPath);
});

async function snap(page: Page, name: string): Promise<void> {
  const original = page.viewportSize();
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(SHOTS, `${name}-${width}.png`), fullPage: true });
  }
  if (original) await page.setViewportSize(original);
}

async function signedInContext(context: BrowserContext): Promise<void> {
  const user = { id: state.ccr.id, email: state.ccr.email, fullName: state.ccr.fullName, role: 'ccr' };
  await context.addInitScript(([token, json]) => {
    window.localStorage.setItem('fleetops_mobile_token', token);
    window.localStorage.setItem('fleetops_mobile_user', json);
  }, [state.ccr.token, JSON.stringify(user)] as const);
}

/** New ST commercial rental voucher, manual, plate typed — returns its id. */
async function newRentalVoucher(page: Page, hirer: string): Promise<number> {
  await page.goto('/m/voucher-forms');
  await page.getByRole('button', { name: 'New voucher' }).click();
  await page.getByRole('button', { name: /^ST Rental · Commercial/ }).click();
  await page.getByRole('button', { name: /^No job — fill manually/ }).click();
  await page.waitForURL(/\/m\/voucher-forms\/detail\?id=\d+/);
  const id = Number(new URL(page.url()).searchParams.get('id'));
  const open = page.getByRole('region', { name: 'Open Rental' });
  await open.getByRole('textbox', { name: 'Hirer' }).fill(hirer);
  await open.getByRole('textbox', { name: 'Make / Model' }).fill('Toyota Hiace');
  await open.getByRole('textbox', { name: 'Vehicle Reg No.' }).fill(state.plate);
  await open.getByRole('spinbutton', { name: 'Mileage Out' }).fill('12000');
  return id;
}

/** Expand a leg's card (the signed leg collapses, the next one may not open itself). */
async function openLeg(page: Page, leg: 'Open Rental' | 'Close Rental'): Promise<void> {
  const head = page.getByRole('region', { name: leg }).getByRole('button', { name: new RegExp(`^\\d ${leg}`) });
  await expect(head).toBeVisible();
  // Until the previous leg's signature is reflected (cache revalidation), the card reads "Next visit".
  await expect(head).not.toContainText('Next visit', { timeout: 60_000 });
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
  await expect(head).toHaveAttribute('aria-expanded', 'true');
}

const conditionOf = (page: Page, leg: 'Open Rental' | 'Close Rental') =>
  page.getByRole('region', { name: leg }).getByRole('region', { name: /^Vehicle condition/ });

async function readings(cond: Locator, odometer: string, fuel: string): Promise<void> {
  await cond.getByRole('textbox', { name: 'Odometer' }).fill(odometer);
  await cond.getByRole('radio', { name: 'Fuel', exact: true }).click();
  await cond.getByRole('radio', { name: `Fuel ${fuel}` }).click();
}

async function confirmReadings(cond: Locator): Promise<void> {
  const sw = cond.getByRole('switch', { name: /Confirm readings/ });
  await expect(sw).toBeEnabled();
  await sw.click();
  await expect(sw).toBeChecked();
}

async function addMark(page: Page, cond: Locator, view: string, opts: { damage: string; major?: boolean; note: string; photo?: string }) {
  await cond.getByRole('tab', { name: new RegExp(`^${view} `) }).click();
  await cond.getByRole('button', { name: `Add mark on ${view} view` }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('radio', { name: opts.damage }).click();
  if (opts.major) await sheet.getByRole('radio', { name: /^Major/ }).click();
  await sheet.getByRole('textbox', { name: 'Note (optional)' }).fill(opts.note);
  if (opts.photo) {
    await sheet.getByLabel('Choose from gallery').setInputFiles(opts.photo);
    await expect(sheet.getByRole('img', { name: /^Damage at mark/ })).toBeVisible();
  }
  await sheet.getByRole('button', { name: /^Save/ }).click();
  await expect(sheet).toBeHidden();
  // The photo uploads at pick time; it lands once the mark's autosave has.
  if (opts.photo) await expect(cond).not.toContainText('Needs photo', { timeout: 60_000 });
}

async function waitSaved(cond: Locator): Promise<void> {
  await expect(cond).toContainText('The office has this condition', { timeout: 30_000 });
}

/** The first unsigned slot with this label (signed slots drop their pad). */
async function sign(page: Page, label: string, name?: string): Promise<void> {
  const slot = page.locator('div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .filter({ has: page.locator('canvas') })
    .last();
  if (name) await slot.getByRole('textbox', { name: 'Name in full' }).fill(name);
  const pad = slot.locator('canvas');
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  if (!box) throw new Error('signature pad not visible');
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.6);
  await page.mouse.down();
  for (const [fx, fy] of [[0.35, 0.3], [0.5, 0.7], [0.65, 0.35], [0.8, 0.6]]) {
    await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy, { steps: 6 });
  }
  await page.mouse.up();
  await slot.getByRole('button', { name: 'Confirm signature' }).click();
}

async function voucherDb(id: number) {
  const r = await (await getPool()).request().input('id', sql.Int, id)
    .query('SELECT status, pdf_url, section_locks, signatures FROM fc_vehicle_voucher_forms WHERE id = @id');
  return r.recordset[0] as { status: string; pdf_url: string | null; section_locks: string | null; signatures: string };
}

test('A — rental voucher online: open leg, close leg against the baseline, PDF, send without a mailer', async ({ page, context }) => {
  await signedInContext(context);
  const id = await newRentalVoucher(page, 'E2E Hirer A');

  // ── Open leg: readings + 2 marks (1 Major with a photo) ──
  const out = conditionOf(page, 'Open Rental');
  await readings(out, '12000', '3/4');
  await addMark(page, out, 'Left', { damage: 'Scratch', note: 'E2E scratch by the sliding door' });
  await addMark(page, out, 'Front', { damage: 'Dent', major: true, note: 'E2E dent on the bumper', photo: photoPath });
  await confirmReadings(out);
  await waitSaved(out);
  await snap(page, 'a1-open-condition');

  await sign(page, 'Hirer / On behalf of the Hirer', 'E2E Hirer A');
  await sign(page, 'Checked by (CCR)');
  await expect.poll(async () => Object.keys(JSON.parse((await voucherDb(id)).section_locks ?? '{}'))).toContain('open');
  await expect(page.getByText('Signed — locked.').first()).toBeVisible();
  await snap(page, 'a2-open-signed');

  // ── Close leg: baseline pins, one repaired, a new mark, fuel lower ──
  await page.waitForTimeout(2_000); // let the next leg's card settle its own autosave
  await page.reload();
  await openLeg(page, 'Close Rental');
  const back = conditionOf(page, 'Close Rental');
  await expect(back).toContainText('Already there');
  await readings(back, '12250', '1/2');
  await back.getByRole('list', { name: 'Marks' }).getByRole('button', { name: /Bonnet · Dent · Major · Already there/ }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('button', { name: /^Repaired/ })).toBeVisible();
  await snap(page, 'a3a-pre-existing-sheet');
  await sheet.getByRole('button', { name: /^Repaired/ }).click(); // the choice applies and closes the sheet
  if (await sheet.isVisible()) await sheet.getByRole('button', { name: /^(Save|Done|Close)/ }).first().click();
  await expect(sheet).toBeHidden();
  await expect(back.getByRole('list', { name: 'Marks' })).toContainText('Repaired');
  await addMark(page, back, 'Rear', { damage: 'Chip', note: 'E2E new chip on the rear door' });
  await expect(back).toContainText('−2/8');
  await confirmReadings(back);
  await waitSaved(back);
  await snap(page, 'a3-close-compare');

  await sign(page, 'Hirer / On behalf of the Hirer', 'E2E Hirer A');
  await sign(page, 'Checked by (CCR)');

  // ── Issue: generate the PDF ──
  await page.getByRole('button', { name: 'Generate voucher' }).click();
  await expect(page.getByRole('heading', { name: 'Voucher generated' })).toBeVisible({ timeout: 120_000 });
  const row = await voucherDb(id);
  expect(row.status).toBe('SIGNED');
  expect(row.pdf_url).toMatch(new RegExp(`^/uploads/voucher-forms/${id}/[0-9a-f-]{36}\\.pdf$`));
  const pdf = await page.request.get(`/api/mobile/voucher-forms/${id}/pdf`, { headers: { authorization: `Bearer ${state.ccr.token}` } });
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
  await snap(page, 'a4-generated');

  // ── Customer copy: mailer is off → Share ──
  const email = page.getByRole('textbox', { name: /email/i }).first();
  await email.fill('e2e-customer@e2e.invalid');
  await page.getByRole('button', { name: /^Send/ }).click();
  await expect(page.getByText('Email isn’t set up — use Share instead.')).toBeVisible();
  await snap(page, 'a5-send-no-mailer');
});

test('B — offline close-leg signing syncs and the voucher ends SIGNED', async ({ page, context }) => {
  await signedInContext(context);
  const id = await newRentalVoucher(page, 'E2E Hirer B');
  const out = conditionOf(page, 'Open Rental');
  await readings(out, '13000', 'F');
  await confirmReadings(out);
  await waitSaved(out);
  await sign(page, 'Hirer / On behalf of the Hirer', 'E2E Hirer B');
  await sign(page, 'Checked by (CCR)');
  await expect.poll(async () => Object.keys(JSON.parse((await voucherDb(id)).section_locks ?? '{}'))).toContain('open');
  await page.waitForTimeout(2_000); // the persisted query cache is written on a debounce

  await page.reload();
  await openLeg(page, 'Close Rental');
  const back = conditionOf(page, 'Close Rental');
  await readings(back, '13100', '7/8');
  await confirmReadings(back);
  await waitSaved(back);

  await context.setOffline(true);
  await sign(page, 'Hirer / On behalf of the Hirer', 'E2E Hirer B');
  await sign(page, 'Checked by (CCR)');
  await expect(page.getByText(/Signed — will sync/).first()).toBeVisible();
  const generate = page.getByRole('button', { name: 'Generate voucher' });
  if (await generate.isEnabled().catch(() => false)) await generate.click();
  await snap(page, 'b1-offline-signed');
  expect((await voucherDb(id)).status).toBe('DRAFT');

  await context.setOffline(false);
  await expect.poll(async () => (await voucherDb(id)).status, { timeout: 120_000, intervals: [2_000] }).toBe('SIGNED');
  const row = await voucherDb(id);
  expect(JSON.parse(row.signatures).map((s: { slotKey: string }) => s.slotKey).sort())
    .toEqual(['close-ccr', 'close-hirer', 'open-ccr', 'open-hirer']);
  expect(row.pdf_url).toMatch(/^\/uploads\/voucher-forms\/\d+\/[0-9a-f-]{36}\.pdf$/);
  await page.reload();
  await snap(page, 'b2-synced');
});
