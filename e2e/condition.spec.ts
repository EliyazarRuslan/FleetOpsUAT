// Vehicle-condition end-to-end, on the six voucher forms of Voucher Forms v2
// (spec 2026-11-16). Opt-in: E2E_CONDITION=1, config
// e2e/playwright.condition.config.ts (fixtures + dev server in global setup).
// A CCR with a minted mobile session runs:
//   A (online rental):  rental-st-passenger — Details → Open (Now, All OK,
//                key set Qty 2, camera Front, readings, acknowledgement) → sign
//                Hirer → `details` + `open` lock, `close` active → Close (Jack
//                & tools No → "At open: Yes" + the Missing pieces box, readings,
//                walk-around photos, acknowledgement) → sign → Generate → PDF.
//   B (offline rental): Open signed online; Close signed with the network off →
//                "Signed — will sync" → back online → voucher SIGNED.
//   C (exchange): exchange-passenger — four independent stages: repl-out signed
//                first, then cust-in → both (and `details`) locked while
//                cust-out and repl-in stay editable → complete + sign both →
//                Generate → PDF.
// Executed 2026-11-16 against the dev DB (GBWH03V): 3 of 3 passed. NOT covered: the eight walk-around
// photos on Close rental (damage-billing flag is off in the harness; the run reports it as an annotation).
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { getPool, sql } from '../src/lib/db';
import { WALKAROUND_ANGLES } from '../src/lib/damageBilling/walkaround';
import { freePlate } from './db/conditionFixtures';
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
  photoPath = path.resolve(__dirname, '..', 'test-results', 'playwright-condition', `shot-${s.run}.jpg`); // outputDir: emptied every run
  fs.mkdirSync(path.dirname(photoPath), { recursive: true });
  // A small generated walk-around photo — never a real one.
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

/** A voucher stage by its section key (exchange titles repeat, the anchor does not). */
const stage = (page: Page, key: string): Locator => page.locator(`#voucher-section-${key}`);

const conditionOf = (sec: Locator): Locator => sec.getByRole('region', { name: /^Vehicle condition/ });

/**
 * New voucher of one of the three forms, manual (no job) — returns its id.
 * With no job there is no vehicle to go by, so the phone asks Passenger or Commercial.
 */
async function newVoucher(page: Page, form: RegExp, vehicleClass: 'Passenger' | 'Commercial'): Promise<number> {
  await page.goto('/m/voucher-forms');
  await page.getByRole('button', { name: 'New voucher' }).click();
  await page.getByRole('button', { name: form }).click();
  await page.getByRole('button', { name: /^No job — fill manually/ }).click();
  await expect(page.getByRole('heading', { name: 'Passenger or commercial?' })).toBeVisible();
  await page.getByRole('button', { name: vehicleClass, exact: true }).click();
  await page.waitForURL(/\/m\/voucher-forms\/detail\?id=\d+/);
  return Number(new URL(page.url()).searchParams.get('id'));
}

async function fillRentalDetails(page: Page, hirer: string): Promise<void> {
  const details = stage(page, 'details');
  await details.getByRole('textbox', { name: 'Hirer', exact: true }).fill(hirer);
  await details.getByRole('textbox', { name: 'Make / model' }).fill('Toyota Corolla');
  await details.getByRole('textbox', { name: 'Vehicle reg no.' }).fill(state.plate);
}

/** Expand a stage's card (a signed stage collapses, the next may not open itself). */
async function openStage(page: Page, key: string): Promise<void> {
  const head = stage(page, key).locator('button[aria-expanded]').first();
  await expect(head).toBeVisible();
  // Until the previous stage's signature is reflected (cache revalidation), the card reads "Next visit".
  await expect(head).not.toContainText('Next visit', { timeout: 60_000 });
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
  await expect(head).toHaveAttribute('aria-expanded', 'true');
}

/** One checklist row: tap its chip. */
async function answer(sec: Locator, row: string, option: string): Promise<void> {
  const chip = sec.getByRole('group', { name: row, exact: true }).getByRole('button', { name: option, exact: true });
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
}

/** Tick the stage's short acknowledgement (the legal paragraph is on the PDF only). */
async function tick(sec: Locator, title: string): Promise<void> {
  const box = sec.getByRole('button', { name: title, exact: true });
  await box.click();
  await expect(box).toHaveAttribute('aria-pressed', 'true');
}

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

async function waitSaved(cond: Locator): Promise<void> {
  await expect(cond).toContainText('The office has this condition', { timeout: 30_000 });
}

// The walk-around set exists (and is required on Close rental) only with damage billing on. The harness
// leaves that flag off — damage billing writes assessment rows the E2E purge does not own — so the step
// is reported as not exercised instead of run. Same flag, read the same way, as the client bundle.
const WALKAROUND_ON = /^(1|true|yes|on)$/i.test((process.env.NEXT_PUBLIC_DAMAGE_BILLING_ENABLED ?? '').trim());

/** All eight walk-around angles, each from the generated photo (required on Close rental). */
async function walkaroundPhotos(page: Page, sec: Locator): Promise<void> {
  const card = sec.getByRole('region', { name: 'Walk-around photos' });
  await expect(card).toBeVisible(); // damage billing is on, so the card must be there
  await card.scrollIntoViewIfNeeded();
  const phoneCamera = card.getByRole('button', { name: /Use the phone camera/ });
  if (await phoneCamera.isVisible()) await phoneCamera.click(); // a file chooser, not the live viewfinder
  for (const angle of WALKAROUND_ANGLES) {
    const tile = card.getByRole('button', { name: `${angle.label}: take photo`, exact: true });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), tile.click()]);
    await chooser.setFiles(photoPath);
    await expect(card.getByRole('button', { name: new RegExp(`^${angle.label.replace(/[/]/g, '\\/')}: photo`) })).toBeVisible();
  }
  await expect(card).toContainText('8 of 8', { timeout: 120_000 });
}

/** The unsigned slot with this key (a signed slot drops its pad). */
async function sign(page: Page, slotKey: string, name: string): Promise<void> {
  const slot = page.locator(`[data-slot="${slotKey}"]`);
  await slot.getByRole('textbox', { name: 'Name in full' }).fill(name);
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

const lockedKeys = async (id: number): Promise<string[]> => Object.keys(JSON.parse((await voucherDb(id)).section_locks ?? '{}'));
const signedSlots = async (id: number): Promise<string[]> =>
  (JSON.parse((await voucherDb(id)).signatures) as { slotKey: string }[]).map((s) => s.slotKey).sort();

const OPEN_ACK = 'Vehicle examined and in good condition';
const CLOSE_ACK = 'Vehicle returned as recorded';
const EXCHANGE_ACK = 'Condition checked, belongings removed';
const COPIED_NOTE = 'Copied from Open rental — change anything that is different.';

/** Open rental, fully answered: Now, All OK, the two counted rows, readings, acknowledgement. */
async function completeOpen(page: Page, odometer: string, fuel: string): Promise<void> {
  const open = stage(page, 'open');
  await open.getByRole('button', { name: 'Now', exact: true }).click();
  await open.getByRole('button', { name: 'All OK', exact: true }).click();
  await answer(open, 'Remote / key set', 'Qty 2');
  await answer(open, 'In-car camera', 'Front');
  const cond = conditionOf(open);
  await readings(cond, odometer, fuel);
  await confirmReadings(cond);
  await tick(open, OPEN_ACK);
  await waitSaved(cond);
}

/**
 * Close rental: it starts from Open's answers (and the clock), so only what is
 * different is changed — one item gone: Jack, wrench & tools → No.
 */
async function completeClose(page: Page, odometer: string, fuel: string, opts: { missing: boolean }): Promise<void> {
  const close = stage(page, 'close');
  // Re-tapping a chosen chip clears it, so the copied rows are checked, not tapped.
  for (const [row, option] of [['Remote / key set', 'Qty 2'], ['In-car camera', 'Front']] as const) {
    await expect(close.getByRole('group', { name: row, exact: true }).getByRole('button', { name: option, exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(close.getByRole('button', { name: CLOSE_ACK, exact: true })).toHaveAttribute('aria-pressed', 'false');
  await close.getByRole('button', { name: 'Now', exact: true }).click();
  if (opts.missing) {
    await answer(close, 'Jack, wrench & tools', 'No');
    await expect(close.getByText('At open: Yes')).toBeVisible(); // what the Open stage recorded
    const missing = close.getByRole('textbox', { name: 'Jack, wrench & tools — Missing pieces' });
    await expect(missing).toBeVisible(); // the "Missing pieces" box
    await missing.fill('Wheel brace');
  }
  const cond = conditionOf(close);
  await readings(cond, odometer, fuel);
  if (WALKAROUND_ON) await walkaroundPhotos(page, close);
  else test.info().annotations.push({ type: 'not-exercised', description: 'walk-around photos: damage-billing flag is off in the E2E harness' });
  await confirmReadings(cond);
  await tick(close, CLOSE_ACK);
  await waitSaved(cond);
}

/** One exchange stage, answered. `plate` only on the two that name a vehicle (cust-in, repl-out). */
async function completeExchange(page: Page, key: string, opts: { plate?: string; cashcard?: boolean; odometer: string; fuel: string }): Promise<void> {
  const sec = stage(page, key);
  if (opts.plate) await sec.getByRole('textbox', { name: 'Reg no.', exact: true }).fill(opts.plate);
  await sec.getByRole('button', { name: 'Now', exact: true }).click();
  if (opts.cashcard) await answer(sec, 'Cashcard', 'Yes');
  const cond = conditionOf(sec);
  await readings(cond, opts.odometer, opts.fuel);
  await confirmReadings(cond);
  await tick(sec, EXCHANGE_ACK);
  await waitSaved(cond);
}

async function generate(page: Page, id: number): Promise<void> {
  await page.getByRole('button', { name: 'Generate voucher' }).click();
  await expect(page.getByRole('heading', { name: 'Voucher generated' })).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole('button', { name: 'View PDF' })).toBeVisible(); // the PDF link
  const row = await voucherDb(id);
  expect(row.status).toBe('SIGNED');
  expect(row.pdf_url).toMatch(new RegExp(`^/uploads/voucher-forms/${id}/[0-9a-f-]{36}\\.pdf$`));
  const pdf = await page.request.get(`/api/mobile/voucher-forms/${id}/pdf`, { headers: { authorization: `Bearer ${state.ccr.token}` } });
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
}

test('A — rental voucher online: open → sign → close against the open answers, walk-around, PDF, no mailer', async ({ page, context }) => {
  await signedInContext(context);
  const id = await newVoucher(page, /^Short-Term Rental/, 'Passenger');
  await fillRentalDetails(page, 'E2E Hirer A');

  // ── Open: Now, All OK, key set Qty 2, camera Front, readings, acknowledgement ──
  await completeOpen(page, '12000', '3/4');
  await snap(page, 'a1-open-complete');
  await sign(page, 'open-hirer', 'E2E Hirer A');
  // The first signature locks the Details block with the stage it was signed on.
  await expect.poll(() => lockedKeys(id)).toEqual(expect.arrayContaining(['details', 'open']));
  expect(await lockedKeys(id)).not.toContain('close');
  await expect(stage(page, 'details').getByText('Signed — locked.')).toBeVisible();
  await expect(stage(page, 'open').getByText('Signed — locked.')).toBeVisible();
  await snap(page, 'a2-open-signed');
  // Close now starts from Open's answers; the note shows on the visit the copy happened.
  await expect(stage(page, 'close').getByText(COPIED_NOTE)).toBeVisible();

  // ── Close: the stage is active; a missing item shows the Open answer and the Missing pieces box ──
  await page.waitForTimeout(2_000); // let the next stage's card settle its own autosave
  await page.reload();
  await openStage(page, 'close');
  await expect(stage(page, 'close').getByText('Signed — locked.')).toHaveCount(0);
  await completeClose(page, '12250', '1/2', { missing: true });
  await expect(conditionOf(stage(page, 'close'))).toContainText('−2/8'); // fuel lower than at open
  await snap(page, 'a3-close-complete');
  await sign(page, 'close-hirer', 'E2E Hirer A');
  await expect.poll(() => signedSlots(id)).toEqual(['close-hirer', 'open-hirer']);

  // ── Issue → PDF ──
  await generate(page, id);
  expect(await lockedKeys(id)).toEqual(expect.arrayContaining(['details', 'open', 'close']));
  await snap(page, 'a4-generated');

  // ── Customer copy: mailer is off → Share ──
  const email = page.getByRole('textbox', { name: /email/i }).first();
  await email.fill('e2e-customer@e2e.invalid');
  await page.getByRole('button', { name: /^Send/ }).click();
  await expect(page.getByText('Email isn’t set up — use Share instead.')).toBeVisible();
  await snap(page, 'a5-send-no-mailer');
});

test('B — offline close signing syncs and the voucher ends SIGNED', async ({ page, context }) => {
  await signedInContext(context);
  const id = await newVoucher(page, /^Short-Term Rental/, 'Passenger');
  await fillRentalDetails(page, 'E2E Hirer B');
  await completeOpen(page, '13000', 'F');
  await sign(page, 'open-hirer', 'E2E Hirer B');
  await expect.poll(() => lockedKeys(id)).toContain('open');
  await page.waitForTimeout(2_000); // the persisted query cache is written on a debounce

  await page.reload();
  await openStage(page, 'close');
  await completeClose(page, '13100', '7/8', { missing: false });

  await context.setOffline(true);
  await sign(page, 'close-hirer', 'E2E Hirer B');
  await expect(page.getByText(/Signed — will sync/).first()).toBeVisible();
  const issue = page.getByRole('button', { name: 'Generate voucher' });
  if (await issue.isEnabled().catch(() => false)) await issue.click();
  await snap(page, 'b1-offline-signed');
  expect((await voucherDb(id)).status).toBe('DRAFT');

  await context.setOffline(false);
  await expect.poll(async () => (await voucherDb(id)).status, { timeout: 120_000, intervals: [2_000] }).toBe('SIGNED');
  const row = await voucherDb(id);
  expect(await signedSlots(id)).toEqual(['close-hirer', 'open-hirer']);
  expect(row.pdf_url).toMatch(/^\/uploads\/voucher-forms\/\d+\/[0-9a-f-]{36}\.pdf$/);
  await page.reload();
  await snap(page, 'b2-synced');
});

test('C — exchange voucher: four independent stages, signed out of order, then issued', async ({ page, context }) => {
  await signedInContext(context);
  const loanPlate = await freePlate(); // the replacement is a different vehicle
  const id = await newVoucher(page, /^Vehicle Exchange/, 'Passenger');
  await stage(page, 'details').getByRole('textbox', { name: 'Company', exact: true }).fill('E2E Company C');

  // ── Replacement handed out (Form 2) first, then the customer's car arrives (Form 1) ──
  await completeExchange(page, 'repl-out', { plate: loanPlate, cashcard: true, odometer: '30000', fuel: '3/4' });
  await sign(page, 'repl-out-customer', 'E2E Customer C');
  await expect.poll(() => lockedKeys(id)).toEqual(expect.arrayContaining(['details', 'repl-out']));

  await completeExchange(page, 'cust-in', { plate: state.plate, cashcard: true, odometer: '12000', fuel: '1/2' });
  await sign(page, 'cust-in-customer', 'E2E Customer C');
  await expect.poll(() => lockedKeys(id)).toEqual(expect.arrayContaining(['details', 'repl-out', 'cust-in']));
  await snap(page, 'c1-two-stages-signed');

  // Signed stages are locked; the other two stay editable, in any order.
  const locked = await lockedKeys(id);
  expect(locked).not.toContain('cust-out');
  expect(locked).not.toContain('repl-in');
  for (const key of ['repl-out', 'cust-in']) await expect(stage(page, key).getByText('Signed — locked.')).toBeVisible();
  for (const key of ['cust-out', 'repl-in']) {
    await expect(stage(page, key).getByText('Signed — locked.')).toHaveCount(0);
    await expect(stage(page, key).getByRole('textbox', { name: 'Remarks', exact: true })).toBeEnabled();
  }

  // ── The car goes back to the customer; the replacement comes back ──
  await completeExchange(page, 'cust-out', { odometer: '12060', fuel: '1/2' });
  await expect(conditionOf(stage(page, 'cust-out'))).toContainText('Driven during service: 60 km');
  await sign(page, 'cust-out-customer', 'E2E Customer C');
  await completeExchange(page, 'repl-in', { odometer: '30180', fuel: '1/2' });
  await sign(page, 'repl-in-customer', 'E2E Customer C');
  await expect.poll(() => signedSlots(id)).toEqual(['cust-in-customer', 'cust-out-customer', 'repl-in-customer', 'repl-out-customer']);

  await generate(page, id);
  await snap(page, 'c2-generated');
});
