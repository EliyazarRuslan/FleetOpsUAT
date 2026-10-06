import { authedTest, expect, skipWithoutCredentials } from './fixtures';

/**
 * Claim amendment via the web API against a live environment.
 *
 * Needs, on top of the usual E2E_EMAIL / E2E_PASSWORD (super_admin):
 *   E2E_AMEND_JOB_ID=<fc_detailing_jobs.id>  — a job with a filed detailing
 *   report whose claim is still PENDING.
 *
 * Writes one amendment per run (append-only; the previous figure stays in
 * the chain), so run it on UAT only.
 */
authedTest.describe('claim amendment (web)', () => {
  authedTest.beforeEach(({}, testInfo) => {
    skipWithoutCredentials(testInfo);
    testInfo.skip(!process.env.E2E_AMEND_JOB_ID, 'E2E_AMEND_JOB_ID not set');
  });

  authedTest('amending via the API bumps the card count and records the chain', async ({ page }) => {
    const jobId = process.env.E2E_AMEND_JOB_ID!;
    const before = await page.request.get(`/api/detailing/${encodeURIComponent(jobId)}/claims`);
    expect(before.ok()).toBe(true);
    const claim = (await before.json()).data[0];
    expect(claim, 'job has at least one claim').toBeTruthy();
    const report = claim.reports[0];
    expect(report, 'claim has an effective report').toBeTruthy();
    const next = report.numberOfDetail >= 20 ? 1 : report.numberOfDetail + 1;

    const res = await page.request.post(`/api/detailing/reports/${encodeURIComponent(report.id)}/amend`, {
      data: { numberOfDetail: next, changeReason: `e2e amendment ${new Date().toISOString()}` },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.previous.numberOfDetail).toBe(report.numberOfDetail);
    expect(body.data.current.numberOfDetail).toBe(next);

    const after = await page.request.get(`/api/detailing/${encodeURIComponent(jobId)}/claims`);
    const updated = (await after.json()).data[0];
    expect(updated.amendmentCount).toBeGreaterThanOrEqual((claim.amendmentCount ?? 0) + 1);
    const liveReport = updated.reports.find((r: { id: string }) => r.id === body.data.reportId);
    expect(liveReport).toBeTruthy();
    expect(liveReport.numberOfDetail).toBe(next);
    expect(liveReport.amendments[0]).toMatchObject({ fromDetails: report.numberOfDetail, toDetails: next });
  });
});
