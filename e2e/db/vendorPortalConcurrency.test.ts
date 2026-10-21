// Real-database concurrency suite for the vendor portal (plan Task 5.3, spec §15).
// Runs only with RUN_DB_TESTS=1 via vitest.db.config.ts against the dev DB
// (shared with UAT): every row is E2E-prefixed and purged in afterAll.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { getPool } from '../../src/lib/db';
import { amendQuote, addSupplementary, submitQuote } from '../../src/server/vendorPortal/lifecycle';
import { MSG } from '../../src/server/vendorPortal/lifecycle.input';
import { setQuotationMarkup } from '../../src/server/vendorPortal/markup';
import { releaseToVendor } from '../../src/server/vendorPortal/release';
import type { AuthUser } from '../../src/types/auth';
import {
  assertDevDatabase, createJob, createReleasedJob, createVendor, lookupStaffUserId, newRunId, purge, runPrefix,
  type FxReleased, type FxVendor,
} from './fixtures';
import {
  actorOf, after, approveInstance, approveQuote, instanceCounts, openInstanceId, items, jobQuotes, lines, processExists, quoteRow, revisionRows,
  round2, settle, type Line, type Outcome,
} from './helpers';

const RUN = process.env.RUN_DB_TESTS === '1';
// 409 "busy": lock-pool exhaustion / 1205 (MSG.busy) or the quote app lock timing out (QuoteLockBusy).
const BUSY = new RegExp(`^(${MSG.busy}|Another change to this quote is in progress — try again)$`);
const run = newRunId();
let staff = 0;
let vendor: FxVendor;
let mgrProcess = false;

const noUnexpected = (...outs: Outcome<unknown>[]) => {
  for (const o of outs) {
    if (o.kind === 'unexpected') throw new Error(`unexpected (500-class) failure: ${String((o.error as Error)?.stack ?? o.error)}`);
  }
};

async function submitted(fx: FxReleased, l: Line[]) {
  return submitQuote(actorOf(vendor), fx.quotationId, { lines: l, expectedRevision: 1, idempotencyKey: randomUUID() });
}

describe.skipIf(!RUN)('vendor portal — real-DB concurrency', () => {
  beforeAll(async () => {
    assertDevDatabase();
    staff = await lookupStaffUserId();
    mgrProcess = await processExists('GB_QUOTA_MGR');
    vendor = await createVendor(run, 'Motor');
  });

  afterAll(async () => {
    const left = await purge(runPrefix(run));
    expect(Object.values(left).every((n) => n === 0)).toBe(true);
    await (await getPool()).close().catch(() => {});
  });

  it('a) amend vs approve: exactly one wins, approver never approves unseen lines, one open instance at most', async () => {
    const seen = new Set<string>();
    for (const [amendDelay, approveDelay] of [[0, 0], [0, 0], [40, 0], [0, 40]]) {
      const fx = await createReleasedJob(run, vendor, staff);
      const original = lines(100, 120, 80);
      await submitted(fx, original);
      const amended = lines(100, 150, 80);
      // The approver opened revision 2's instance before the race; a stale approve must not land on the amend's new instance.
      const seenInstance = await openInstanceId(fx.quotationId);
      if (seenInstance == null) throw new Error('submit did not open an approval instance');
      const [am, ap] = await Promise.all([
        settle(after(amendDelay, () => amendQuote(actorOf(vendor), fx.quotationId, { lines: amended, expectedRevision: 2, idempotencyKey: randomUUID() }))),
        after(approveDelay, () => approveInstance(seenInstance, staff)),
      ]);
      noUnexpected(am);
      const amendWon = am.kind === 'ok';
      expect(amendWon !== ap.success, `exactly one outcome (amend ${am.kind}, approve ${ap.success ? 'ok' : ap.error})`).toBe(true);
      const row = await quoteRow(fx.quotationId);
      const its = await items(fx.quotationId);
      const inst = await instanceCounts(fx.quotationId);
      if (amendWon) {
        seen.add('amend-first');
        expect(ap.error).toMatch(/already cancelled/);
        expect(row).toMatchObject({ status: 'PENDING', revision: 3 });
        expect(its.map((i) => i.unitPrice)).toEqual([100, 150, 80]);
        expect(inst).toEqual({ pending: 1, total: 2 });
      } else {
        seen.add('approve-first');
        // Overlapping → the race path says "just decided"; approve finished first → the status precheck says "can't be changed".
        expect(am).toMatchObject({ kind: 'expected', status: 409 });
        expect([MSG.decided, MSG.cantChange]).toContain((am as { message?: string }).message);
        expect(row).toMatchObject({ status: 'APPROVED', revision: 2 });
        expect(its.map((i) => i.unitPrice)).toEqual([100, 120, 80]); // exactly what the approver saw
        expect(inst.pending).toBe(0);
      }
      expect(await revisionRows(fx.quotationId)).toEqual(amendWon ? ['SUBMIT', 'AMEND'] : ['SUBMIT']);
    }
    console.info('[5.3a] orders observed:', [...seen].join(', '));
  });

  it('b) duplicate submit, same idempotency key ×5 in parallel → one revision row, same DTO', async () => {
    const fx = await createReleasedJob(run, vendor, staff);
    const key = randomUUID();
    const outs = await Promise.all(Array.from({ length: 5 }, () =>
      settle(submitQuote(actorOf(vendor), fx.quotationId, { lines: lines(50, 60, 70), expectedRevision: 1, idempotencyKey: key }))));
    noUnexpected(...outs);
    const ok = outs.filter((o) => o.kind === 'ok').map((o) => (o as { value: { id: number; revision: number; subtotal: number } }).value);
    // The quote app lock serialises the five; one that waits past the 3 s lock
    // timeout is answered "Busy" (409) — a retry with the same key then replays.
    for (const o of outs) if (o.kind === 'expected') expect(o).toMatchObject({ status: 409, message: BUSY });
    console.info(`[5.3b] ${ok.length}/5 replayed the same DTO, ${5 - ok.length} busy`);
    expect(ok.length).toBeGreaterThanOrEqual(1);
    const retry = await submitQuote(actorOf(vendor), fx.quotationId, { lines: lines(50, 60, 70), expectedRevision: 1, idempotencyKey: key });
    ok.push(retry);
    for (const dto of ok) expect({ id: dto.id, revision: dto.revision, subtotal: dto.subtotal }).toEqual({ id: fx.quotationId, revision: 2, subtotal: 180 });
    expect(await revisionRows(fx.quotationId)).toEqual(['SUBMIT']);
    expect(await instanceCounts(fx.quotationId)).toEqual({ pending: 1, total: 1 });
  });

  it('c) two different-key amends in parallel → one wins, other 409, one approval instance open', async () => {
    const fx = await createReleasedJob(run, vendor, staff);
    await submitted(fx, lines(100, 100, 100));
    const outs = await Promise.all([lines(110, 100, 100), lines(100, 100, 130)].map((l) =>
      settle(amendQuote(actorOf(vendor), fx.quotationId, { lines: l, expectedRevision: 2, idempotencyKey: randomUUID() }))));
    noUnexpected(...outs);
    expect(outs.filter((o) => o.kind === 'ok')).toHaveLength(1);
    expect(outs.find((o) => o.kind !== 'ok')).toMatchObject({ kind: 'expected', status: 409 });
    expect(await quoteRow(fx.quotationId)).toMatchObject({ status: 'PENDING', revision: 3 });
    expect((await instanceCounts(fx.quotationId)).pending).toBe(1);
    expect(await revisionRows(fx.quotationId)).toEqual(['SUBMIT', 'AMEND']);
  });

  it('d) new supplementary vs approve of the pending supplementary → no deadlock 500, ≤1 PENDING supplementary', async () => {
    for (let i = 0; i < 4; i += 1) {
      const fx = await createReleasedJob(run, vendor, staff);
      await submitted(fx, lines(100, 100, 100));
      expect((await approveQuote(fx.quotationId, staff)).success).toBe(true);
      const s1 = await addSupplementary(actorOf(vendor), fx.workshopJobId, { lines: lines(50, 50), idempotencyKey: randomUUID() });
      const [ap, s2] = await Promise.all([
        approveQuote(s1.id, staff),
        settle(addSupplementary(actorOf(vendor), fx.workshopJobId, { lines: lines(40, 40), idempotencyKey: randomUUID() })),
      ]);
      noUnexpected(s2);
      expect(ap.success, `approve of supplementary: ${ap.error ?? 'ok'}`).toBe(true);
      if (s2.kind === 'expected') expect(s2).toMatchObject({ status: 409 });
      const quotes = await jobQuotes(fx.workshopJobId);
      const pendingSupp = quotes.filter((q) => q.kind === 'SUPPLEMENTARY' && q.status === 'PENDING');
      expect(pendingSupp.length).toBeLessThanOrEqual(1);
      expect(quotes.find((q) => q.id === s1.id)?.status).toBe('APPROVED');
      if (s2.kind === 'ok') expect((await instanceCounts(s2.value.id)).pending).toBe(1);
    }
  });

  it('e) release twice in parallel for the same job → one ORIGINAL', async () => {
    const job = await createJob(run, vendor);
    const args = { detailingJobId: job.detailingJobId, workshopName: vendor.name, releasedBy: staff };
    const res = await Promise.all([releaseToVendor(args), releaseToVendor(args)]);
    expect(res.map((r) => r.kind).sort()).toEqual(['ALREADY_RELEASED', 'RELEASED']);
    const released = res.find((r) => r.kind === 'RELEASED') as { quotationId: number };
    const again = res.find((r) => r.kind === 'ALREADY_RELEASED') as { quotationId: number };
    expect(again.quotationId).toBe(released.quotationId);
    const pool = await getPool();
    const r = await pool.request().input('v', job.vehicleId).query(`
      SELECT COUNT(DISTINCT wj.id) AS jobs, SUM(CASE WHEN q.kind = 'ORIGINAL' THEN 1 ELSE 0 END) AS originals
      FROM workshop_jobs wj LEFT JOIN quotations q ON q.workshop_job_id = wj.id WHERE wj.vehicle_id = @v`);
    expect({ jobs: Number(r.recordset[0].jobs), originals: Number(r.recordset[0].originals) }).toEqual({ jobs: 1, originals: 1 });
  });

  it('f) markup save vs vendor amend → changed line never keeps stale markup; unchanged lines keep theirs', async () => {
    const staffUser: AuthUser = { userId: staff, email: 'admin@fleetops.local', role: 'super_admin', roles: ['super_admin'], branchId: null };
    for (const [markupDelay, amendDelay] of [[0, 0], [0, 0], [30, 0], [0, 30]]) {
      const fx = await createReleasedJob(run, vendor, staff);
      await submitted(fx, lines(100, 200, 50));
      const before = await items(fx.quotationId);
      await setQuotationMarkup(staffUser, fx.quotationId, before.map((i) => ({ itemId: i.id, factor: 1.3 })));
      const [mk, am] = await Promise.all([
        settle(after(markupDelay, () => setQuotationMarkup(staffUser, fx.quotationId, before.map((i) => ({ itemId: i.id, factor: 1.5 }))))),
        settle(after(amendDelay, () => amendQuote(actorOf(vendor), fx.quotationId, { lines: lines(100, 250, 50), expectedRevision: 2, idempotencyKey: randomUUID() }))),
      ]);
      noUnexpected(mk, am);
      expect(am.kind).toBe('ok');
      if (mk.kind !== 'ok') expect(mk).toMatchObject({ kind: 'expected', status: 400 }); // stale line ids after the amend
      const after2 = await items(fx.quotationId);
      expect(after2.map((i) => i.unitPrice)).toEqual([100, 250, 50]);
      const [l1, l2, l3] = after2;
      expect(l2).toMatchObject({ markup: null, customerUnitPrice: null, customerTotal: null });
      const expectedFactor = mk.kind === 'ok' ? 1.5 : 1.3;
      for (const l of [l1, l3]) {
        expect(l.markup).toBe(expectedFactor);
        expect(l.customerUnitPrice).toBe(round2(l.unitPrice * expectedFactor));
        expect(l.customerTotal).toBe(round2(l.customerUnitPrice! * l.quantity));
      }
    }
  });

  it('g) lock-pool saturation: 8 mutations on 8 quotes → ok or 409 Busy, never 500; write pool not starved', async () => {
    const fxs: FxReleased[] = [];
    for (let i = 0; i < 8; i += 1) fxs.push(await createReleasedJob(run, vendor, staff));
    const pool = await getPool();
    let probing = true;
    let worstProbeMs = 0;
    const probe = (async () => {
      while (probing) {
        const t = Date.now();
        await pool.request().query('SELECT 1 AS one');
        worstProbeMs = Math.max(worstProbeMs, Date.now() - t);
        await new Promise((r) => setTimeout(r, 50));
      }
    })();
    const t0 = Date.now();
    const outs = await Promise.all(fxs.map((fx) => settle(submitted(fx, lines(30, 40, 30)))));
    const elapsed = Date.now() - t0;
    probing = false;
    await probe;
    noUnexpected(...outs);
    for (const o of outs) if (o.kind === 'expected') expect(o).toMatchObject({ status: 409, message: BUSY });
    const okCount = outs.filter((o) => o.kind === 'ok').length;
    console.info(`[5.3g] ${okCount}/8 ok, ${8 - okCount} busy, ${elapsed} ms, worst write-pool probe ${worstProbeMs} ms`);
    expect(okCount).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(45_000);
    expect(worstProbeMs).toBeLessThan(5_000);
  });

  it('regression: parallel submits on different quotes never deadlock (quotation_items reads must seek)', async () => {
    for (let round = 0; round < 4; round += 1) {
      const fxs: FxReleased[] = [];
      for (let i = 0; i < 3; i += 1) fxs.push(await createReleasedJob(run, vendor, staff));
      const outs = await Promise.all(fxs.map((fx) => settle(submitted(fx, lines(10, 20, 30, 40)))));
      noUnexpected(...outs);
      expect(outs.map((o) => (o.kind === 'ok' ? 'ok' : `${o.kind}:${(o as { message?: string }).message}`))).toEqual(['ok', 'ok', 'ok']);
    }
  });

  it('routing: subtotal over $1,000 → GB_QUOTA_MGR', async (ctx) => {
    if (!mgrProcess) {
      ctx.skip('GB_QUOTA_MGR is not seeded on this DB (scripts/seed-quotation-manager-workflow.ts not run) — manager routing not testable');
      return;
    }
    const fx = await createReleasedJob(run, vendor, staff);
    await submitted(fx, lines(600, 500));
    const pool = await getPool();
    const r = await pool.request().input('o', String(fx.quotationId)).query(`
      SELECT p.process_key FROM fc_workflow_instances i JOIN fc_workflow_processes p ON p.id = i.process_id
      WHERE i.object_type = 'QUOTATION' AND i.object_id = @o AND i.status = 'pending'`);
    expect(r.recordset[0]?.process_key).toBe('GB_QUOTA_MGR');
  });
});
