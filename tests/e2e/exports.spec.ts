import { authedTest, expect, skipWithoutCredentials } from './fixtures';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function isZip(body: Buffer): boolean {
  // .xlsx is a zip container: first bytes are "PK\x03\x04".
  return body.length > 4 && body[0] === 0x50 && body[1] === 0x4b && body[2] === 0x03 && body[3] === 0x04;
}

authedTest.describe('xlsx exports (exceljs-backed)', () => {
  authedTest.beforeEach(({}, testInfo) => skipWithoutCredentials(testInfo));

  for (const type of ['fleet', 'workshop', 'recovery', 'servicing']) {
    authedTest(`/api/export/${type} streams a real .xlsx`, async ({ page }) => {
      const res = await page.request.get(`/api/export/${type}`);
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toContain(XLSX_MIME);
      expect(res.headers()['content-disposition']).toMatch(/attachment; filename="fleetops_.*\.xlsx"/);
      expect(isZip(await res.body())).toBe(true);
    });
  }

  authedTest('fleet upload template downloads as .xlsx', async ({ page }) => {
    const res = await page.request.get('/api/fleet/upload/template');
    expect(res.status()).toBe(200);
    expect(isZip(await res.body())).toBe(true);
  });

  authedTest('unknown export type is a 400, not a crash', async ({ page }) => {
    const res = await page.request.get('/api/export/not-a-type');
    expect([400, 403]).toContain(res.status());
  });
});
