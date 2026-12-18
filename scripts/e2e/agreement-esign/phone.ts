/** CCR phone steps on the mobile app (/m), 390 wide. */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { expect, type Page } from 'playwright/test';
import { FIXTURE_DIR, PREFIX } from './env';
import { shot, type Log } from './browser';

export const GATE_REASON = 'Customer must sign the rental agreement.';
export const BADGE = '1 document to sign';

/** A synthetic dashboard photo (odometer text on grey) for Start Job. */
export async function dashboardPhoto(): Promise<string> {
  const file = path.join(FIXTURE_DIR, 'e2e-agr-dashboard.jpg');
  if (!fs.existsSync(file)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="100%" height="100%" fill="#333"/><text x="400" y="300" text-anchor="middle" font-family="Helvetica" font-size="64" fill="#fff">${PREFIX} 012345 km</text></svg>`;
    fs.mkdirSync(FIXTURE_DIR, { recursive: true });
    fs.writeFileSync(file, await sharp(Buffer.from(svg)).jpeg().toBuffer());
  }
  return file;
}

export function jobCard(page: Page, plate: string) {
  return page.getByRole('button', { name: new RegExp(`^${plate} , (open job|continue visit)$`) });
}

/**
 * The production service worker installs on the first visit and the app reloads
 * the tab once when it takes control (ServiceWorkerRegister.tsx). Wait for that
 * before touching the page, so steps never race the reload.
 */
export async function swControlled(page: Page): Promise<string> {
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), undefined, { timeout: 45_000 });
  await page.waitForLoadState('load');
  await page.waitForTimeout(1500);
  return page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? 'none');
}

export async function openJobList(page: Page): Promise<void> {
  await page.goto('/m/assignments');
  await swControlled(page);
  await expect(page.getByText('active jobs')).toBeVisible({ timeout: 30_000 });
}

/** Opens the job from its card (the CCR's path) and waits for the detailing form. */
export async function openJobFromCard(page: Page, plate: string): Promise<void> {
  await openJobList(page);
  // The list paints from the persisted cache before hydration finishes: retry the tap until it navigates.
  for (let i = 0; i < 6 && !/\/m\/assignments\/detailing/.test(page.url()); i++) {
    await jobCard(page, plate).click();
    await page.waitForURL(/\/m\/assignments\/detailing/, { timeout: 5_000 }).catch(() => undefined);
  }
  await expect(page.getByRole('heading', { name: 'Detailing Form' })).toBeVisible({ timeout: 30_000 });
}

/** Fills the Start Job dashboard check (mileage, fuel, photo) and starts the visit. */
export async function startJob(page: Page, log: Log, prefix: string): Promise<void> {
  const sheetStart = page.getByRole('button', { name: 'Start Job' });
  if (!(await page.getByPlaceholder(/e\.g\. 81204/).isVisible().catch(() => false))) await sheetStart.last().click();
  await page.getByPlaceholder(/e\.g\. 81204/).fill('12345');
  await page.getByRole('radio', { name: '1/2 tank' }).click();
  const sheet = page.getByRole('dialog').filter({ has: page.getByRole('radiogroup', { name: 'Fuel level' }) });
  await sheet.locator('input[aria-label="Take photo"]').setInputFiles(await dashboardPhoto());
  await page.waitForTimeout(1500);
  await shot(page, `${prefix}-start-sheet`);
  await sheetStart.last().click();
  log('Start Job pressed with mileage 12345, fuel 1/2, synthetic dashboard photo');
}

export const QUEUED = 'Saved on this phone — will upload when online';

/** The sticky footer's Delivered button. */
export function deliveredButton(page: Page) {
  return page.getByRole('button', { name: /^Delivered/ }).last();
}

/** Ensures the visit is started (fills the dashboard check when the Start sheet shows). */
export async function ensureStarted(page: Page, log: Log, prefix: string): Promise<void> {
  await page.waitForTimeout(2500);
  const sheetOpen = await page.getByRole('radiogroup', { name: 'Fuel level' }).isVisible().catch(() => false);
  const startInFooter = await page.getByRole('button', { name: 'Start Job' }).last().isVisible().catch(() => false);
  if (sheetOpen || startInFooter) {
    await startJob(page, log, prefix);
    await expect(page.getByText('In progress').first()).toBeVisible({ timeout: 30_000 });
  } else {
    log('visit already started');
  }
}

export interface SignFields { name: string; designation: string; nric: string }

/** Fills the Hirer fields, draws the signature, ticks the agreement box and presses Sign agreement. */
export async function signAgreement(page: Page, fields: SignFields, log: Log, prefix: string): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Signed for and on behalf of the Hirer' })).toBeVisible({ timeout: 30_000 });
  await page.getByLabel('Name', { exact: true }).fill(fields.name);
  await page.getByLabel(/^Designation/).fill(fields.designation);
  await page.getByLabel('NRIC / FIN (last 4)').fill(fields.nric);
  const { drawSignature } = await import('./browser');
  await drawSignature(page, page.locator('canvas').first());
  await page.getByRole('checkbox', { name: 'I have read and agree to the terms of this agreement' }).check();
  await shot(page, `${prefix}-filled`, { fullPage: true });
  const button = page.getByRole('button', { name: 'Sign agreement' });
  await expect(button).toBeEnabled();
  await button.click();
  log(`signed as name="${fields.name}" designation="${fields.designation}" nric=XXXXX${fields.nric}`);
}
