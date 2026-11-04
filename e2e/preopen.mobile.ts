// Phone-side helpers for the pre-open E2E flow (plan Task 5.6): the Stage 1
// "Pre-Open Check" voucher and the rental open leg. Selectors follow the real
// components (TyreGrid, SelectField, WalkaroundCard, MarkSheet) and the
// condition E2E (e2e/condition.spec.ts). No DB access here.
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import type { FxMobileUser } from './db/preopenFixtures';

const WALKAROUND_LABELS = [
  'Front', 'Rear', 'Left side', 'Right side', 'Dashboard / odometer', 'Fuel / EV gauge', 'Interior cabin', 'Boot / cargo',
] as const;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function mobileSession(context: BrowserContext, ccr: FxMobileUser): Promise<void> {
  const user = { id: ccr.id, email: ccr.email, fullName: ccr.fullName, role: 'ccr' };
  await context.addInitScript(([token, json]) => {
    window.localStorage.setItem('fleetops_mobile_token', token);
    window.localStorage.setItem('fleetops_mobile_user', json);
  }, [ccr.token, JSON.stringify(user)] as const);
}

const section = (page: Page, title: string) => page.getByRole('region', { name: title, exact: true });
const conditionOf = (scope: Locator) => scope.getByRole('region', { name: /^Vehicle condition/ });

/** Tap one chip of a select field (the innermost block holding both the label and the chip). */
async function pick(scope: Locator, label: string, option: string): Promise<void> {
  const page = scope.page();
  const field = scope.locator('div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .filter({ has: page.getByRole('button', { name: option, exact: true }) })
    .last();
  const chip = field.getByRole('button', { name: option, exact: true });
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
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

const waitSaved = (cond: Locator) => expect(cond).toContainText('The office has this condition', { timeout: 30_000 });

/** All eight walk-around angles through the phone-camera file input (headless has no real camera). */
async function walkaround(page: Page, cond: Locator, photo: string): Promise<void> {
  const card = cond.getByRole('region', { name: 'Walk-around photos' });
  const phoneCamera = card.getByRole('button', { name: 'Camera not opening? Use the phone camera' });
  if (await phoneCamera.isVisible().catch(() => false)) await phoneCamera.click();
  for (const label of WALKAROUND_LABELS) {
    const chooser = page.waitForEvent('filechooser');
    await card.getByRole('button', { name: `${label}: take photo` }).click();
    await (await chooser).setFiles(photo);
    await expect(card.getByRole('button', { name: new RegExp(`^${escapeRe(label)}: photo taken`) })).toBeVisible({ timeout: 60_000 });
  }
  await expect(card).toContainText('8 of 8');
}

async function addScratch(page: Page, cond: Locator, photo: string): Promise<void> {
  await cond.getByRole('tab', { name: /^Left / }).click();
  await cond.getByRole('button', { name: 'Add mark on Left view' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('radio', { name: 'Scratch' }).click();
  await sheet.getByRole('textbox', { name: 'Note (optional)' }).fill('E2E scratch on the driver door');
  await sheet.getByLabel('Choose from gallery').setInputFiles(photo);
  await expect(sheet.getByRole('img', { name: /^Damage at mark/ })).toBeVisible();
  await sheet.getByRole('button', { name: /^Save/ }).click();
  await expect(sheet).toBeHidden();
  await expect(cond).not.toContainText('Needs photo', { timeout: 60_000 });
}

/** The first unsigned slot with this label (signed slots drop their pad). */
async function sign(page: Page, label: string, name: string): Promise<void> {
  const slot = page.locator('div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .filter({ has: page.locator('canvas') })
    .last();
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

async function answerTyres(page: Page, defects: boolean): Promise<void> {
  const tyres = section(page, 'Tyres');
  const fresh = `10${String((new Date().getFullYear() - 1) % 100).padStart(2, '0')}`; // week 10 of last year
  const rows: readonly [string, string, string][] = [
    ['Front left', fresh, defects ? '1.2' : '6.0'], // below the legal 1.6 mm
    ['Front right', fresh, '6.0'],
    ['Rear left', fresh, '6.0'],
    ['Rear right', defects ? '0119' : fresh, '6.0'], // 2019: over the age limit
    ['Spare', fresh, '6.0'],
  ];
  for (const [wheel, dot, tread] of rows) {
    await tyres.getByLabel(`${wheel} DOT (WWYY)`, { exact: true }).fill(dot);
    await tyres.getByLabel(`${wheel} tread mm`, { exact: true }).fill(tread);
    await tyres.getByRole('group', { name: wheel, exact: true }).getByRole('button', { name: 'OK', exact: true }).click();
  }
  if (defects) {
    await expect(tyres.getByText('Below legal 1.6 mm')).toBeVisible();
    await expect(tyres.getByText(/^Over \d+ years$/)).toBeVisible();
  }
}

async function answerChecklists(page: Page, defects: boolean): Promise<void> {
  await section(page, 'Interior & cabin').getByRole('button', { name: 'All OK' }).click();
  const kit = section(page, 'Breakdown & emergency kit');
  for (const label of ['Spare tyre or repair kit', 'Jack', 'Warning triangle']) await pick(kit, label, 'PRESENT');
  await pick(kit, 'Wheel nut key', defects ? 'MISSING' : 'PRESENT');
  const electrical = section(page, 'Operational & electrical');
  await electrical.getByRole('button', { name: 'All OK' }).click();
  await pick(electrical, 'Dashboard warning lights', defects ? 'ON' : 'NONE');
  if (defects) await electrical.getByRole('textbox', { name: 'Dashboard warning lights — Which lights' }).fill('Engine check light');
  await pick(electrical, 'Fluid leak', 'NONE');
  await pick(electrical, 'Unusual engine noise / idling', 'NONE');
}

async function answerBodywork(page: Page, photo: string, defects: boolean): Promise<void> {
  const body = section(page, 'Bodywork & exterior');
  await pick(body, 'Bodywork touch-up needed', 'NO');
  await pick(body, 'Panel alignment issue', 'NO');
  const cond = conditionOf(body);
  await readings(cond, '15000', '3/4');
  await waitSaved(cond); // the condition row exists before its photos upload
  await walkaround(page, cond, photo);
  if (defects) await addScratch(page, cond, photo);
  await confirmReadings(cond);
  await waitSaved(cond);
}

/**
 * Stage 1 on the phone: a new Pre-Open Check for `plate`, every answer, the
 * walk-around, (with `defects`) a NEW door scratch with a photo, FL tread 1.2,
 * RR DOT 0119, the wheel nut key MISSING and a warning light ON; then sign and
 * Issue. Returns the voucher id.
 */
export async function fileStage1(page: Page, plate: string, photo: string, defects: boolean): Promise<number> {
  await page.goto('/m/voucher-forms');
  await page.getByRole('button', { name: 'New voucher' }).click();
  await page.getByRole('button', { name: /^Pre-Open Check/ }).click();
  await page.getByRole('button', { name: /^No job — fill manually/ }).click();
  await page.waitForURL(/\/m\/voucher-forms\/detail\?id=\d+/);
  const id = Number(new URL(page.url()).searchParams.get('id'));
  await section(page, 'Bodywork & exterior').getByRole('textbox', { name: 'Vehicle Number' }).fill(plate);
  await answerChecklists(page, defects);
  await answerTyres(page, defects);
  await answerBodywork(page, photo, defects);
  await sign(page, 'Checked by', 'E2E Field Staff');
  await page.getByRole('button', { name: 'Generate voucher' }).click();
  await expect(page.getByRole('heading', { name: 'Voucher generated' })).toBeVisible({ timeout: 120_000 });
  return id;
}

/** The carried pre-open scratch on an open leg: "Already there", recorded at the pre-open check. */
export async function expectCarriedScratch(page: Page): Promise<void> {
  const out = conditionOf(page.getByRole('region', { name: 'Open Rental' }));
  const carried = out.getByRole('list', { name: 'Marks' }).getByRole('button', { name: /Scratch.*Already there/ });
  await expect(carried).toBeVisible({ timeout: 60_000 });
  await carried.click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Recorded at pre-open check')).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toBeHidden();
}

/**
 * A new ST commercial rental voucher on `plate` whose open leg carries the
 * pre-open scratch; readings confirmed and autosaved, so the leg stores its
 * baseline before the check-out consumes the check. Returns the voucher id.
 */
export async function openLegOn(page: Page, plate: string): Promise<number> {
  await page.goto('/m/voucher-forms');
  await page.getByRole('button', { name: 'New voucher' }).click();
  await page.getByRole('button', { name: /^ST Rental · Commercial/ }).click();
  await page.getByRole('button', { name: /^No job — fill manually/ }).click();
  await page.waitForURL(/\/m\/voucher-forms\/detail\?id=\d+/);
  const id = Number(new URL(page.url()).searchParams.get('id'));
  const open = page.getByRole('region', { name: 'Open Rental' });
  await open.getByRole('textbox', { name: 'Hirer' }).fill('E2E Hirer POC');
  await open.getByRole('textbox', { name: 'Make / Model' }).fill('E2E Test Model');
  await open.getByRole('textbox', { name: 'Vehicle Reg No.' }).fill(plate);
  await open.getByRole('spinbutton', { name: 'Mileage Out' }).fill('15010');
  const out = conditionOf(open);
  await readings(out, '15010', '3/4');
  await expectCarriedScratch(page);
  await confirmReadings(out);
  await waitSaved(out);
  return id;
}
