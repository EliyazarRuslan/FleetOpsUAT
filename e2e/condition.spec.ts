// Vehicle-condition end-to-end, on the voucher forms of Voucher Forms v2
// (spec 2026-11-16) with Part 2 (2026-11-17): a PDF after every signed stage,
// the watermarked preview, and the customer copy (Email / WhatsApp).
// Opt-in: E2E_CONDITION=1, config e2e/playwright.condition.config.ts (fixtures
// + dev server in global setup; the mailer is off there).
// A CCR with a minted mobile session runs:
//   A (online rental):  picker (three forms) → Short-Term Rental, manual → "Passenger or
//                commercial?" → Passenger. Details → Open (All OK, key set Qty 2, camera Front,
//                readings, acknowledgement) → sign Hirer → sheet "Open rental signed": View PDF
//                prints Close as pending; Email says the mailer is not set up; WhatsApp asks for
//                the PDF with current=1 and falls back to a download (no share sheet in headless
//                Chromium) → Continue → Close starts from Open's answers (copy note) with its date
//                and time still blank (also after a reload) → the first Close edit dates it →
//                Preview PDF (private, no-store, DRAFT watermark, nothing stored) → sign →
//                "Voucher generated", SIGNED, no pending line.
//   B (offline rental): Open signed online; Close signed with the network off → sheet
//                "Signed — will sync" with no PDF / Email / WhatsApp, and the editor holds the
//                customer copy → back online → voucher SIGNED with a PDF; Email / WhatsApp offered.
//   C (exchange): the class comes from the job's vehicle (a stubbed assignments list with one
//                SEDAN job — the harness user has no real jobs) → no question → exchange-passenger.
//                repl-out signed first → sheet "Form 2 · Replacement vehicle · Check-out signed",
//                its PDF prints three pending stages; WhatsApp through a stubbed share sheet →
//                "Shared from this phone at HH:mm"; then the other three stages → final sheet.
// Executed 2026-11-17 against the dev DB (GBWH03V): 3 of 3 passed, purge left zero rows;
// re-run after the final fix wave (Close dated on its first edit, WhatsApp current=1): 3 of 3.
// NOT covered: the eight walk-around photos on Close rental (damage-billing flag is off in the
// harness; the run reports it as an annotation), the real OS share sheet, camera capture.
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { getPool, sql } from '../src/lib/db';
import { WALKAROUND_ANGLES } from '../src/lib/damageBilling/walkaround';
import { safeLine } from '../src/server/pdf/houseStyle';
import { extractPdfText } from '../src/server/vehicleVoucherForms/__fixtures__/pdfText';
import { freePlate } from './db/conditionFixtures';
import { enabled, readState, type ConditionE2EState } from './condition.state';

// Screens and saved PDFs: outside the repo when E2E_CONDITION_SCRATCH is set (git-ignored test-results otherwise).
const SCRATCH = process.env.E2E_CONDITION_SCRATCH ?? path.resolve(__dirname, '..', 'test-results', 'condition-scratch');
const SHOTS = path.join(SCRATCH, 'screens-part2');
const PDFS = path.join(SCRATCH, 'part2');
const SHOT_WIDTHS = [320, 375, 768] as const;

test.skip(!enabled(), 'E2E_CONDITION=1 not set');
test.describe.configure({ mode: 'serial' });

let state: ConditionE2EState;
let photoPath: string;
const overflow: { shot: string; width: number; docScroll: number; docClient: number; sheetScroll: number | null; sheetClient: number | null }[] = [];

test.beforeAll(async () => {
  const s = readState();
  if (!s) throw new Error('condition E2E state missing — global setup did not run');
  state = s;
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.mkdirSync(PDFS, { recursive: true });
  photoPath = path.resolve(__dirname, '..', 'test-results', 'playwright-condition', `shot-${s.run}.jpg`); // outputDir: emptied every run
  fs.mkdirSync(path.dirname(photoPath), { recursive: true });
  // A small generated walk-around photo — never a real one.
  await sharp({ create: { width: 800, height: 600, channels: 3, background: '#8a9aa8' } })
    .composite([{ input: Buffer.from('<svg width="800" height="600"><circle cx="400" cy="300" r="90" fill="#5a2a2a"/></svg>') }])
    .jpeg({ quality: 80 }).toFile(photoPath);
});

test.afterAll(() => {
  if (!state) return;
  fs.writeFileSync(path.join(SHOTS, `overflow-${state.run}.json`), JSON.stringify(overflow, null, 2));
  console.info('[condition-e2e] overflow (scrollWidth/clientWidth):');
  for (const o of overflow) {
    console.info(`  ${o.shot}@${o.width}: page ${o.docScroll}/${o.docClient}${o.sheetScroll === null ? '' : `, sheet ${o.sheetScroll}/${o.sheetClient}`}`);
  }
});

/** Two frames: the layout after a viewport change has been painted. */
const settled = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/**
 * Screens at 320 / 375 / 768 (viewport, not full page — the sheets are fixed), each with its
 * horizontal overflow recorded; `focus` is scrolled into view at every width.
 */
async function shots(page: Page, name: string, focus?: Locator): Promise<void> {
  const original = page.viewportSize();
  for (const width of SHOT_WIDTHS) {
    await page.setViewportSize({ width, height: width === 768 ? 1024 : 812 });
    await settled(page);
    if (focus) await focus.scrollIntoViewIfNeeded();
    await settled(page);
    const m = await page.evaluate(() => {
      const doc = document.documentElement;
      const sheet = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
      return { docScroll: doc.scrollWidth, docClient: doc.clientWidth, sheetScroll: sheet?.scrollWidth ?? null, sheetClient: sheet?.clientWidth ?? null };
    });
    overflow.push({ shot: name, width, ...m });
    expect.soft(m.docScroll, `${name}@${width}: page scrollWidth`).toBeLessThanOrEqual(m.docClient);
    if (m.sheetScroll !== null && m.sheetClient !== null) {
      expect.soft(m.sheetScroll, `${name}@${width}: sheet scrollWidth`).toBeLessThanOrEqual(m.sheetClient);
    }
    await page.screenshot({ path: path.join(SHOTS, `${name}-${width}.png`) });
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

/** The after-sign sheet, by its title. */
const sheet = (page: Page, title: string): Locator => page.getByRole('dialog', { name: title, exact: true });

/** The editor's customer copy card (not the sheet's). */
const editorCopy = (page: Page): Locator => page.getByRole('region', { name: 'Send the PDF to the customer' });

const PICKER_FORMS = [/^Short-Term Rental/, /^Long-Term Rental/, /^Vehicle Exchange/];

/** Vouchers → New voucher → the three forms, in order. */
async function openPicker(page: Page): Promise<void> {
  await page.goto('/m/voucher-forms');
  await page.getByRole('button', { name: 'New voucher' }).click();
  const forms = page.getByRole('list', { name: 'Voucher forms' }).getByRole('button');
  await expect(forms).toHaveCount(3);
  for (const [i, name] of PICKER_FORMS.entries()) await expect(forms.nth(i)).toHaveAccessibleName(name);
}

const voucherIdFromUrl = async (page: Page): Promise<number> => {
  await page.waitForURL(/\/m\/voucher-forms\/detail\?id=\d+/);
  return Number(new URL(page.url()).searchParams.get('id'));
};

/**
 * New voucher of one of the three forms, manual (no job) — returns its id.
 * With no job there is no vehicle to go by, so the phone asks Passenger or Commercial.
 */
async function newVoucher(page: Page, form: RegExp, vehicleClass: 'Passenger' | 'Commercial'): Promise<number> {
  await openPicker(page);
  await page.getByRole('button', { name: form }).click();
  await page.getByRole('button', { name: /^No job — fill manually/ }).click();
  await expect(page.getByRole('heading', { name: 'Passenger or commercial?' })).toBeVisible();
  await page.getByRole('button', { name: vehicleClass, exact: true }).click();
  return voucherIdFromUrl(page);
}

/**
 * The harness user has no real jobs (and the E2E purge owns no job rows), so the job list is
 * stubbed with one detailing job whose fleet vehicle_type is a sedan. Its id is not the
 * caller's, so the server drops the job link (logged) and creates the voucher unlinked.
 */
async function stubOneSedanJob(page: Page, plate: string): Promise<void> {
  const card = {
    type: 'DETAILING', category: 'DETAILING', id: `${state.run}-stub-job`, dispatchId: `${state.run}-stub-dispatch`,
    detailNo: 'E2E-JOB-C', vehicleNumber: plate, vehicleModel: 'Toyota Corolla', vehicleType: 'SEDAN',
    addressOfDetail: null, purposeOfDetail: null, jobPic: null, replacementVehicle: null, replacementVehicleModel: null,
    startTime: null, timeSlot: null, userName: null, contactNumber: null, obuNumber: null, fuelType: null,
    company: 'E2E Company C', jobScope: null, remarks: null, detailDate: null, dispatchedAt: new Date().toISOString(), jobRef: null,
  };
  // The mobile API envelope, as the real route answers.
  await page.route((url) => url.pathname === '/api/mobile/assignments', (route) => route.fulfill({ json: { success: true, data: [card] } }));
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
    .query('SELECT status, voucher_type, pdf_url, section_locks, signatures, form_data FROM fc_vehicle_voucher_forms WHERE id = @id');
  return r.recordset[0] as { status: string; voucher_type: string; pdf_url: string | null; section_locks: string | null; signatures: string; form_data: string | null };
}

const lockedKeys = async (id: number): Promise<string[]> => Object.keys(JSON.parse((await voucherDb(id)).section_locks ?? '{}'));
const signedSlots = async (id: number): Promise<string[]> =>
  (JSON.parse((await voucherDb(id)).signatures) as { slotKey: string }[]).map((s) => s.slotKey).sort();
const savedAnswer = async (id: number, key: string): Promise<unknown> => (JSON.parse((await voucherDb(id)).form_data ?? '{}') as Record<string, unknown>)[key];

const PDF_URL = (id: number) => new RegExp(`^/uploads/voucher-forms/${id}/[0-9a-f-]{36}\\.pdf$`);
const OPEN_ACK = 'Vehicle examined and in good condition';
const CLOSE_ACK = 'Vehicle returned as recorded';
const EXCHANGE_ACK = 'Condition checked, belongings removed';
const COPIED_NOTE = 'Copied from Open rental — change anything that is different.';
const COPY_SYNCING = 'Signed — will sync. You can send the customer copy once it has synced.';
// What the renderer prints (font-safe mapping), as the PDF unit tests compare it.
const printed = (text: string): string => safeLine(text).replace(/\s+/g, ' ');
const PENDING = printed('Pending — not yet completed');
const WATERMARK = printed('DRAFT — NOT SIGNED');
const pendingCount = (text: string): number => text.split(PENDING).length - 1;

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
 * Close rental: it starts from Open's answers (dated by the CCR's first edit,
 * not by the copy), so only what is different is changed — one item gone:
 * Jack, wrench & tools → No.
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

/** Close rental's date and time are blank: the copy from Open never dates it. */
async function expectCloseUndated(page: Page): Promise<void> {
  const close = stage(page, 'close');
  await expect(close.getByLabel('Date in', { exact: true })).toHaveValue('');
  await expect(close.getByLabel('Time in', { exact: true })).toHaveValue('');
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

/** Close any tab a PDF button opened (the stub tab the phone points at the blob). */
async function closeOtherTabs(page: Page): Promise<void> {
  for (const other of page.context().pages()) if (other !== page) await other.close();
}

interface Captured { status: number; headers: Record<string, string>; body: Buffer }

/**
 * The response the phone gets for `pathname` on the next request, unchanged: the request is
 * passed through to the server and its answer handed back as is. (The browser does not keep the
 * body of a fetch the page reads as a blob, so `waitForResponse(...).body()` comes back empty.)
 */
async function captureOnTap(page: Page, pathname: string, tap: () => Promise<void>): Promise<Captured> {
  let resolve: (value: Captured) => void = () => {};
  const captured = new Promise<Captured>((done) => { resolve = done; });
  await page.route((url) => url.pathname === pathname, async (route) => {
    const response = await route.fetch();
    const body = await response.body();
    resolve({ status: response.status(), headers: response.headers(), body });
    await route.fulfill({ response, body });
  }, { times: 1 });
  await tap();
  return captured;
}

/** Tap "View PDF" in `scope` and return the bytes the phone fetched (issued PDF route). */
async function viewPdf(page: Page, scope: Locator, id: number): Promise<Buffer> {
  const res = await captureOnTap(page, `/api/mobile/voucher-forms/${id}/pdf`, () => scope.getByRole('button', { name: 'View PDF', exact: true }).click());
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toBe('application/pdf');
  expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
  await closeOtherTabs(page);
  return res.body;
}

/** The PDF the server holds now, read through the mobile route. */
async function storedPdf(page: Page, id: number): Promise<Buffer> {
  const pdf = await page.request.get(`/api/mobile/voucher-forms/${id}/pdf`, { headers: { authorization: `Bearer ${state.ccr.token}` } });
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  return pdf.body();
}

/** Last stage signed: the final sheet, the voucher SIGNED with a PDF that has no pending line. */
async function expectFinal(page: Page, id: number): Promise<Locator> {
  const done = sheet(page, 'Voucher generated');
  await expect(done).toBeVisible({ timeout: 120_000 });
  const row = await voucherDb(id);
  expect(row.status).toBe('SIGNED');
  expect(row.pdf_url).toMatch(PDF_URL(id));
  const text = await extractPdfText(await viewPdf(page, done, id));
  expect(pendingCount(text)).toBe(0);
  expect(text).not.toContain(WATERMARK);
  await expect(done.getByRole('button', { name: 'Email', exact: true })).toBeVisible();
  await expect(done.getByRole('button', { name: 'WhatsApp', exact: true })).toBeVisible();
  return done;
}

/** Continue on an interim sheet: back to the editor. */
async function continueFrom(sheetLocator: Locator): Promise<void> {
  await sheetLocator.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(sheetLocator).toHaveCount(0);
}

test('A — rental online: three-form picker, PDF after Open, customer copy, Close from Open, preview, final PDF', async ({ page, context }) => {
  await signedInContext(context);
  const id = await newVoucher(page, /^Short-Term Rental/, 'Passenger');
  expect((await voucherDb(id)).voucher_type).toBe('rental-st-passenger');
  await fillRentalDetails(page, 'E2E Hirer A');

  // ── Open: All OK, key set Qty 2, camera Front, readings, acknowledgement → sign ──
  await completeOpen(page, '12000', '3/4');
  await sign(page, 'open-hirer', 'E2E Hirer A');

  // ── The interim PDF is issued and the sheet opens; the voucher stays a draft ──
  const interim = sheet(page, 'Open rental signed');
  await expect(interim).toBeVisible({ timeout: 120_000 });
  await expect.poll(() => lockedKeys(id)).toEqual(expect.arrayContaining(['details', 'open']));
  expect(await lockedKeys(id)).not.toContain('close');
  const afterOpen = await voucherDb(id);
  expect(afterOpen.status).toBe('DRAFT');
  expect(afterOpen.pdf_url).toMatch(PDF_URL(id));
  const interimPdf = await viewPdf(page, interim, id);
  fs.writeFileSync(path.join(PDFS, `a-interim-open-signed-${state.run}.pdf`), interimPdf);
  const interimText = await extractPdfText(interimPdf);
  expect(pendingCount(interimText)).toBe(1); // Close rental
  expect(interimText).not.toContain(WATERMARK);

  // Customer copy: the mailer is off → "Email isn't set up"; WhatsApp has no share sheet here → download.
  await interim.getByRole('textbox', { name: 'Customer email' }).fill('e2e-customer@e2e.invalid');
  await interim.getByRole('button', { name: 'Email', exact: true }).click();
  await expect(interim.getByRole('alert')).toHaveText('Email isn’t set up — use WhatsApp instead.');
  // WhatsApp asks only for a PDF that shows every signature (the server refuses one that is behind).
  const pdfPath = `/api/mobile/voucher-forms/${id}/pdf`;
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.waitForRequest((req) => {
      const url = new URL(req.url());
      return url.pathname === pdfPath && url.searchParams.get('current') === '1';
    }),
    interim.getByRole('button', { name: 'WhatsApp', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  await expect(interim.getByText('PDF downloaded — attach it in WhatsApp.')).toBeVisible();
  await shots(page, 'a1-sheet-interim');
  await continueFrom(interim);

  // ── Continue → Close is active and starts from Open's answers — but is not dated at handover ──
  expect((await voucherDb(id)).status).toBe('DRAFT');
  await expect(stage(page, 'details').getByText('Signed — locked.')).toBeVisible();
  await expect(stage(page, 'open').getByText('Signed — locked.')).toBeVisible();
  await expect(stage(page, 'close').getByText(COPIED_NOTE)).toBeVisible();
  await expectCloseUndated(page);
  await expect(page.getByRole('button', { name: 'Issue PDF' })).toHaveCount(0);
  await expect(editorCopy(page).getByRole('button', { name: 'WhatsApp', exact: true })).toBeVisible(); // the interim PDF is current
  // The copy is a normal answer: it reaches the server before the reload.
  await expect.poll(() => savedAnswer(id, 'close.remoteKeySet'), { timeout: 30_000 }).toBe('Qty 2');
  expect(await savedAnswer(id, 'close.date')).toBeUndefined(); // the copy saved no date or time
  expect(await savedAnswer(id, 'close.time')).toBeUndefined();
  await page.reload();
  await openStage(page, 'close');
  await expect(stage(page, 'close').getByText('Signed — locked.')).toHaveCount(0);
  // A later visit with Close untouched: still undated, and the note still shows.
  await expect(stage(page, 'close').getByText(COPIED_NOTE)).toBeVisible();
  await expectCloseUndated(page);
  // The CCR's first edit in Close dates it (the car is back now).
  await stage(page, 'close').getByRole('textbox', { name: 'Remarks', exact: true }).fill('Returned at the depot');
  await expect(stage(page, 'close').getByLabel('Date in', { exact: true })).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await expect(stage(page, 'close').getByLabel('Time in', { exact: true })).toHaveValue(/^\d{2}:\d{2}$/);
  await completeClose(page, '12250', '1/2', { missing: true });
  await expect(conditionOf(stage(page, 'close'))).toContainText('−2/8'); // fuel lower than at open

  // ── Preview before signing Close: a no-store PDF, watermarked, never stored ──
  const previewButton = page.locator('[data-slot="close-hirer"]').locator('xpath=..').getByRole('button', { name: 'Preview PDF' });
  await expect(previewButton).toBeEnabled();
  await shots(page, 'a2-stage-preview', previewButton);
  const preview = await captureOnTap(page, `/api/mobile/voucher-forms/${id}/preview`, () => previewButton.click());
  expect(preview.status).toBe(200);
  expect(preview.headers['content-type']).toBe('application/pdf');
  // The route sends `no-store`; next.config's document rule answers every non-static path with
  // `private, no-cache, no-store, must-revalidate`, which is what arrives. It must be private and no-store.
  const directives = (preview.headers['cache-control'] ?? '').split(',').map((d) => d.trim());
  expect(directives).toContain('no-store');
  expect(directives).toContain('private');
  const previewPdf = preview.body;
  expect(previewPdf.subarray(0, 5).toString()).toBe('%PDF-');
  fs.writeFileSync(path.join(PDFS, `a-preview-close-${state.run}.pdf`), previewPdf);
  const previewText = await extractPdfText(previewPdf);
  expect(previewText).toContain(WATERMARK);
  expect(previewText).toContain('Wheel brace'); // the answer just typed
  await closeOtherTabs(page);
  expect((await voucherDb(id)).pdf_url).toBe(afterOpen.pdf_url); // the preview is not stored
  await expect(previewButton).toHaveText(/Preview PDF/); // done preparing

  // ── Sign Close → final sheet, SIGNED, PDF without a pending line ──
  await sign(page, 'close-hirer', 'E2E Hirer A');
  await expect.poll(() => signedSlots(id)).toEqual(['close-hirer', 'open-hirer']);
  const done = await expectFinal(page, id);
  expect(await lockedKeys(id)).toEqual(expect.arrayContaining(['details', 'open', 'close']));
  await shots(page, 'a3-sheet-final');
  await done.getByRole('button', { name: 'Done', exact: true }).click();
  await page.waitForURL(/\/m\/voucher-forms$/);
});

test('B — offline close: the sheet says it will sync, the copy is held, then SIGNED with a PDF', async ({ page, context }) => {
  await signedInContext(context);
  const id = await newVoucher(page, /^Short-Term Rental/, 'Passenger');
  await fillRentalDetails(page, 'E2E Hirer B');
  await completeOpen(page, '13000', 'F');
  await sign(page, 'open-hirer', 'E2E Hirer B');
  await continueFrom(sheet(page, 'Open rental signed'));
  await expect.poll(() => lockedKeys(id)).toContain('open');
  await expect.poll(() => savedAnswer(id, 'close.remoteKeySet'), { timeout: 30_000 }).toBe('Qty 2');

  await page.reload();
  await openStage(page, 'close');
  await completeClose(page, '13100', '7/8', { missing: false });

  await context.setOffline(true);
  await sign(page, 'close-hirer', 'E2E Hirer B');
  const queued = sheet(page, 'Signed — will sync');
  await expect(queued).toBeVisible();
  for (const name of ['View PDF', 'Email', 'WhatsApp']) await expect(queued.getByRole('button', { name, exact: true })).toHaveCount(0);
  await shots(page, 'b1-sheet-queued');
  await continueFrom(queued);
  // The stored PDF (Open's) is behind the queued signature: Email / WhatsApp are not offered.
  const copy = editorCopy(page);
  await expect(copy.getByRole('status')).toHaveText(COPY_SYNCING);
  for (const name of ['Email', 'WhatsApp']) await expect(copy.getByRole('button', { name, exact: true })).toHaveCount(0);
  await shots(page, 'b2-copy-held-offline', copy);
  expect((await voucherDb(id)).status).toBe('DRAFT');

  await context.setOffline(false);
  await expect.poll(async () => (await voucherDb(id)).status, { timeout: 120_000, intervals: [2_000] }).toBe('SIGNED');
  const row = await voucherDb(id);
  expect(await signedSlots(id)).toEqual(['close-hirer', 'open-hirer']);
  expect(row.pdf_url).toMatch(PDF_URL(id));
  expect(pendingCount(await extractPdfText(await storedPdf(page, id)))).toBe(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'View PDF', exact: true })).toBeVisible();
  await expect(editorCopy(page).getByRole('button', { name: 'Email', exact: true })).toBeVisible();
  await expect(editorCopy(page).getByRole('button', { name: 'WhatsApp', exact: true })).toBeVisible();
});

test('C — exchange: class from the job vehicle, repl-out first with three pending stages, shared copy, then issued', async ({ page, context }) => {
  await signedInContext(context);
  // The OS share sheet does not exist headless: a stand-in that "shares" (the phone never knows more).
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: () => Promise.resolve() });
  });
  await stubOneSedanJob(page, state.plate);
  const loanPlate = await freePlate(); // the replacement is a different vehicle

  await openPicker(page);
  await page.getByRole('button', { name: /^Vehicle Exchange/ }).click();
  const jobs = page.getByRole('dialog', { name: 'Select a job for this voucher' });
  await jobs.getByRole('button', { name: new RegExp(`^${state.plate}`) }).click();
  const id = await voucherIdFromUrl(page); // straight to the editor: a sedan is a passenger vehicle
  await expect(page.getByRole('heading', { name: 'Passenger or commercial?' })).toHaveCount(0);
  expect((await voucherDb(id)).voucher_type).toBe('exchange-passenger');
  await expect(stage(page, 'details').getByRole('textbox', { name: 'Company', exact: true })).toHaveValue('E2E Company C');
  await expect(stage(page, 'cust-in').getByRole('textbox', { name: 'Reg no.', exact: true })).toHaveValue(state.plate);

  // ── Replacement handed out (Form 2) first ──
  await completeExchange(page, 'repl-out', { plate: loanPlate, cashcard: true, odometer: '30000', fuel: '3/4' });
  await sign(page, 'repl-out-customer', 'E2E Customer C');
  const first = sheet(page, 'Form 2 · Replacement vehicle · Check-out signed');
  await expect(first).toBeVisible({ timeout: 120_000 });
  await expect.poll(() => lockedKeys(id)).toEqual(expect.arrayContaining(['details', 'repl-out']));
  expect((await voucherDb(id)).status).toBe('DRAFT');
  expect(pendingCount(await extractPdfText(await viewPdf(page, first, id)))).toBe(3);
  await first.getByRole('button', { name: 'WhatsApp', exact: true }).click();
  await expect(first.getByText(/^Shared from this phone at \d{1,2}:\d{2}/)).toBeVisible();
  await shots(page, 'c1-sheet-shared');
  await continueFrom(first);

  // ── The customer's car arrives (Form 1) ──
  await completeExchange(page, 'cust-in', { plate: state.plate, cashcard: true, odometer: '12000', fuel: '1/2' });
  await sign(page, 'cust-in-customer', 'E2E Customer C');
  await continueFrom(sheet(page, 'Form 1 · Customer vehicle · Check-in signed'));
  await expect.poll(() => lockedKeys(id)).toEqual(expect.arrayContaining(['details', 'repl-out', 'cust-in']));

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
  await continueFrom(sheet(page, 'Form 1 · Customer vehicle · Check-out signed'));
  await completeExchange(page, 'repl-in', { odometer: '30180', fuel: '1/2' });
  await sign(page, 'repl-in-customer', 'E2E Customer C');
  await expect.poll(() => signedSlots(id)).toEqual(['cust-in-customer', 'cust-out-customer', 'repl-in-customer', 'repl-out-customer']);

  const done = await expectFinal(page, id);
  await done.getByRole('button', { name: 'Done', exact: true }).click();
  await page.waitForURL(/\/m\/voucher-forms$/);
});
