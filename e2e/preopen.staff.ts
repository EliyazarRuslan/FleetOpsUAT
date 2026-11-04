// Web-side helpers for the pre-open E2E flow (plan Task 5.6): a browser page
// signed in as an E2E staff user (minted `fleetops_token` cookie) and the
// staff routes called through that page's cookie jar. No DB access here.
import type { Browser, Page } from '@playwright/test';
import type { FxStaffUser } from './db/preopenFixtures';
import { PREOPEN_E2E_BASE } from './playwright.preopen.config';

export interface ApiResult {
  status: number;
  body: { success?: boolean; data?: unknown; error?: string; code?: string; [key: string]: unknown };
}

export interface ActionView {
  id: string; category: string; fieldRef: string | null; label: string; status: string;
  doneBy: number | null; verifiedAt: string | null; workshopJobId: string | null;
}

export interface CheckView {
  id: string; ref: string; status: string; vehicleNumber: string; rowVersion: string; pdfReady: boolean;
  actions: ActionView[];
}

/** A desktop page whose context carries the staff user's session cookie. */
export async function staffPage(browser: Browser, user: FxStaffUser): Promise<Page> {
  const context = await browser.newContext({ baseURL: PREOPEN_E2E_BASE, viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: 'fleetops_token', value: user.token, url: PREOPEN_E2E_BASE, httpOnly: true, sameSite: 'Lax' }]);
  return context.newPage();
}

/** Same-origin JSON call (the pre-open and settings writes refuse a missing Origin). */
export async function api(page: Page, method: 'GET' | 'POST' | 'PATCH', url: string, data?: unknown): Promise<ApiResult> {
  const res = await page.request.fetch(url, { method, data, headers: { origin: PREOPEN_E2E_BASE } });
  return { status: res.status(), body: (await res.json().catch(() => ({}))) as ApiResult['body'] };
}

export async function checkView(page: Page, checkId: string): Promise<CheckView> {
  const r = await api(page, 'GET', `/api/pre-open/${checkId}`);
  if (r.status !== 200) throw new Error(`GET pre-open ${checkId} → ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.data as CheckView;
}

type ActionOp =
  | { op: 'done'; note: string }
  | { op: 'waive'; note: string }
  | { op: 'verify' };

/** One action op at the check's current row version. */
export async function actionOp(page: Page, checkId: string, actionId: string, op: ActionOp): Promise<ApiResult> {
  const { rowVersion } = await checkView(page, checkId);
  return api(page, 'PATCH', `/api/pre-open/${checkId}/actions/${actionId}`, { ...op, rowVersion });
}

export async function sendToWorkshop(page: Page, checkId: string, actionIds: string[]): Promise<ApiResult> {
  const { rowVersion } = await checkView(page, checkId);
  return api(page, 'POST', `/api/pre-open/${checkId}/workshop`, { rowVersion, actionIds, workshopName: 'E2E Panel Shop' });
}

export async function qcPass(page: Page, checkId: string): Promise<ApiResult> {
  const { rowVersion } = await checkView(page, checkId);
  return api(page, 'POST', `/api/pre-open/${checkId}/qc`, { outcome: 'PASS', rowVersion });
}

/** Web Open Rentals check-out (the route the CheckOutModal posts to). */
export const checkOut = (page: Page, plate: string, extra: Record<string, unknown> = {}) =>
  api(page, 'POST', '/api/rentals/check-out', { vehicleNumber: plate, mileage: 15_020, notes: 'E2E pre-open', ...extra });

/** Web Close Rentals check-in. */
export const checkIn = (page: Page, plate: string) =>
  api(page, 'POST', '/api/rentals/check-in', { vehicleNumber: plate, mileage: 15_100, notes: 'E2E pre-open' });
