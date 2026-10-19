import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FORBIDDEN_VENDOR_KEYS } from '@/lib/vendorPortal/dto';

type Call = { sql: string; inputs: Record<string, unknown> };
type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  calls: [] as Call[],
  /** First matching [needle, rows] wins; unmatched queries return []. */
  fixtures: [] as Array<[string, Row[]]>,
}));

function makeRequest() {
  const inputs: Record<string, unknown> = {};
  const req = {
    input(name: string, _t: unknown, v: unknown) {
      inputs[name] = v;
      return req;
    },
    async query(q: string) {
      state.calls.push({ sql: q, inputs });
      const hit = state.fixtures.find(([needle]) => q.includes(needle));
      return { recordset: hit ? hit[1] : [], rowsAffected: [1] };
    },
  };
  return req;
}
const makeExecutor = () => ({ request: () => makeRequest() });

vi.mock('@/lib/db', () => ({
  sql: { NVarChar: (n: number) => `NVarChar(${n})`, Int: 'Int', Bit: 'Bit' },
  getPool: vi.fn(async () => makeExecutor()),
  getReadPool: vi.fn(async () => makeExecutor()),
}));

import {
  MAX_PAGE,
  PAGE_SIZE,
  approvedSubtotalOnJob,
  getVendorJob,
  getVendorKpis,
  listVendorJobs,
  lockQuotationForVendor,
  recentLineDescriptions,
} from './repository';

const VENDOR = 'vendor-A';
const JOB = 'wj-1';

const JOB_ROW: Row = {
  id: JOB, job_status: 'ONGOING', completed_at: null, vehicle_number: 'SGP1234A', vehicle_model: 'Corolla',
  job_ref: 'CRSVC00037', job_scope: 'Fallback scope', remarks: 'Engine knocking, owner 9123 4567 / a@b.com',
  workshop_scopes: JSON.stringify([
    { workshop: 'ABC Motor', scope: 'Bumper repair, call +65 6123 4567', photos: ['/uploads/p2.jpg', 'https://evil.example/x.jpg'] },
    { workshop: 'ABC Motor', scope: 'Returning of Vehicle' },
  ]),
  photo_urls: JSON.stringify([
    '/api/uploads/p1.jpg', 'javascript:alert(1)', 'https://evil.example/a.png', '/uploads/voucher.pdf', '//evil/x',
  ]),
  customer_name: 'ACME Pte Ltd',
};
const QUOTE_ROW: Row = {
  id: 7, quotation_ref: 'Q-1', kind: 'ORIGINAL', status: 'APPROVED', revision: 2, subtotal: 900, tax_amount: 81,
  total_amount: 981, rejection_reason: null, submitted_at: '2026-10-01T02:00:00Z',
  authorised_at: '2026-10-01T05:00:00Z', released_at: '2026-10-01T01:00:00Z',
  draft_json: '[{"itemType":"labor","description":"Paint","quantity":2,"unitPrice":null}]',
  // Hostile extra columns: must never reach the DTO.
  markup_factor: 1.3, customer_total: 1170, approved_by: 99, assigned_approver: 98, customer_name: 'ACME',
};
const ITEM_ROW: Row = {
  quotation_id: 7, item_type: 'material', description: 'Bumper', quantity: 1, unit_price: 900, total_price: 900,
  sort_order: 0, markup_factor: 1.5, customer_unit_price: 1350, customer_total: 1350,
};
const REVISION_ROWS: Row[] = [
  { quotation_id: 7, revision: 2, action: 'SUBMIT', created_at: '2026-10-01T02:00:00Z', display_name: 'Ahmad', email: 'ahmad@vendor.sg' },
  { quotation_id: 7, revision: 1, action: 'DRAFT', created_at: '2026-10-01T01:30:00Z', display_name: 'Ahmad' },
];
const WORKFLOW_ROWS: Row[] = [
  { action: 'START', comment: 'started', created_at: '2026-10-01T02:00:01Z', actor_name: 'Carol' },
  { action: 'CANCEL', comment: 'Amended', created_at: '2026-10-01T02:30:00Z', actor_name: 'System' },
  { action: 'REJECT', comment: 'Too pricey, ask ben@goldbell.com or 81234567', created_at: '2026-10-01T03:00:00Z', actor_name: 'carol@goldbell.com', email: 'carol@goldbell.com' },
  { action: 'APPROVE', comment: 'ok internal note', created_at: '2026-10-01T05:00:00Z', actor_name: 'Ben Tan' },
];

function seedDetailFixtures() {
  state.fixtures.push(
    ['wj.id = @jobId AND wj.vendor_id = @vendorId', [JOB_ROW]],
    ['FROM quotation_items qi', [ITEM_ROW]],
    ['FROM quotation_revisions r', REVISION_ROWS],
    ['FROM fc_workflow_actions a', WORKFLOW_ROWS],
    ['q.quotation_ref', [QUOTE_ROW]],
  );
}

beforeEach(() => {
  state.calls.length = 0;
  state.fixtures.length = 0;
});

describe('vendor scoping (every query of every export)', () => {
  const invocations: Array<[string, () => Promise<unknown>]> = [
    ['listVendorJobs', () => listVendorJobs(VENDOR, { bucket: 'ACTION', page: 1 })],
    ['getVendorKpis', () => getVendorKpis(VENDOR)],
    ['getVendorJob', () => getVendorJob(VENDOR, JOB)],
    ['lockQuotationForVendor', () => lockQuotationForVendor(makeExecutor() as never, VENDOR, 7)],
    ['approvedSubtotalOnJob', () => approvedSubtotalOnJob(VENDOR, JOB)],
    ['approvedSubtotalOnJob(tx request)', () => approvedSubtotalOnJob(VENDOR, JOB, makeRequest() as never)],
    ['recentLineDescriptions', () => recentLineDescriptions(VENDOR)],
  ];

  it.each(invocations)('%s filters by @vendorId bound to the argument', async (_name, run) => {
    seedDetailFixtures();
    await run();
    expect(state.calls.length).toBeGreaterThan(0);
    for (const call of state.calls) {
      expect(call.sql).toContain('@vendorId');
      expect(call.sql).toMatch(/vendor_id = @vendorId/);
      expect(call.inputs.vendorId).toBe(VENDOR);
    }
  });

  it('getVendorJob issues the full detail fan-out, all scoped', async () => {
    seedDetailFixtures();
    await getVendorJob(VENDOR, JOB);
    expect(state.calls).toHaveLength(5);
    for (const call of state.calls) expect(call.inputs.jobId).toBe(JOB);
  });
});

describe('getVendorJob', () => {
  it("returns null (and stops) when the job is not this vendor's", async () => {
    expect(await getVendorJob(VENDOR, 'someone-elses')).toBeNull();
    expect(state.calls).toHaveLength(1);
  });

  it('never leaks markup / customer / approver keys', async () => {
    seedDetailFixtures();
    const detail = await getVendorJob(VENDOR, JOB);
    expect(detail).not.toBeNull();
    const json = JSON.stringify(detail);
    expect(json).not.toMatch(FORBIDDEN_VENDOR_KEYS);
    expect(json).not.toContain('ACME');
    expect(detail!.quotations[0].lines[0]).toEqual({
      itemType: 'material', description: 'Bumper', quantity: 1, unitPrice: 900, totalPrice: 900,
    });
    expect(detail!.approvedSubtotal).toBe(900);
  });

  it('builds a sorted timeline without START/CANCEL/DRAFT rows or emails', async () => {
    seedDetailFixtures();
    const { timeline } = (await getVendorJob(VENDOR, JOB))!;
    expect(timeline.map((e) => e.kind)).toEqual(['RELEASED', 'SUBMITTED', 'REJECTED', 'APPROVED', 'AUTHORISED']);
    expect(JSON.stringify(timeline)).not.toMatch(/@/);
    const submitted = timeline.find((e) => e.kind === 'SUBMITTED')!;
    expect(submitted).toMatchObject({ actor: 'Ahmad', revision: 2 });
    const rejected = timeline.find((e) => e.kind === 'REJECTED')!;
    expect(rejected.actor).toBeNull();
    expect(rejected.note).toBe('Too pricey, ask [hidden] or [phone hidden]');
    expect(timeline.find((e) => e.kind === 'APPROVED')).toMatchObject({ actor: 'Ben Tan', note: null });
    const at = timeline.map((e) => e.at);
    expect([...at].sort()).toEqual(at);
  });

  it('shows per instance only its REJECT or the final APPROVE that completed it (intermediate steps collapsed)', async () => {
    seedDetailFixtures();
    await getVendorJob(VENDOR, JOB);
    const wf = state.calls.find((c) => c.sql.includes('FROM fc_workflow_actions a'))!.sql;
    expect(wf).not.toContain("a.action IN ('APPROVE', 'REJECT')");
    expect(wf).toContain("a.action = 'REJECT'");
    expect(wf).toMatch(/a\.action = 'APPROVE' AND i\.status = 'approved' AND a\.id = \(\s*SELECT MAX\(f\.id\) FROM fc_workflow_actions f WHERE f\.instance_id = i\.id AND f\.action = 'APPROVE'/);
  });

  it("returns the vendor's own draft lines so autosave survives a device switch", async () => {
    seedDetailFixtures();
    const detail = (await getVendorJob(VENDOR, JOB))!;
    expect(detail.quotations[0].draft).toEqual([{ itemType: 'labor', description: 'Paint', quantity: 2, unitPrice: null }]);
    const q = state.calls.find((c) => c.sql.includes('q.quotation_ref'))!.sql;
    expect(q).toContain('q.draft_json');
    expect(q).toMatch(/q\.vendor_id = @vendorId/);
  });

  it('keeps only safe, non-PDF upload photos and the CCR scope/remarks', async () => {
    seedDetailFixtures();
    const detail = (await getVendorJob(VENDOR, JOB))!;
    expect(detail.photoUrls).toEqual(['/api/uploads/p1.jpg', '/uploads/p2.jpg']);
    expect(detail.ccrScope).toBe('Bumper repair, call [phone hidden]');
    expect(detail.ccrRemarks).toBe('Engine knocking, owner [phone hidden] / [hidden]');
    expect(detail.vehicleNumber).toBe('SGP1234A');
    expect(detail.jobRef).toBe('CRSVC00037');
  });
});

describe('listVendorJobs', () => {
  it('pages 50 at a time: page 3 → OFFSET 100; page clamps to ≥ 1', async () => {
    await listVendorJobs(VENDOR, { bucket: 'HISTORY', page: 3 });
    expect(state.calls[0].inputs.off).toBe(100);
    expect(state.calls[0].sql).toContain(`FETCH NEXT ${PAGE_SIZE} ROWS ONLY`);
    expect(state.calls[0].sql).toContain('COUNT(*) OVER()');
    await listVendorJobs(VENDOR, { bucket: 'HISTORY', page: -4 });
    expect(state.calls[1].inputs.off).toBe(0);
  });

  it('clamps page to at most MAX_PAGE', async () => {
    await listVendorJobs(VENDOR, { bucket: 'HISTORY', page: 1e9 });
    expect(state.calls[0].inputs.off).toBe((MAX_PAGE - 1) * PAGE_SIZE);
  });

  it('takes jobRef from the latest runner token, not MAX()', async () => {
    await listVendorJobs(VENDOR, { bucket: 'ACTION', page: 1 });
    expect(state.calls[0].sql).toContain('ORDER BY t.created_at DESC');
    expect(state.calls[0].sql).not.toContain('MAX(t.job_ref)');
  });

  it.each([
    ['ACTION', "lo.status IN ('AWAITING_VENDOR', 'REJECTED', 'WITHDRAWN')"],
    ['PENDING', 'pq.id IS NOT NULL'],
    ['AUTHORISED', "lo.status = 'APPROVED'"],
    ['HISTORY', "wj.status = 'COMPLETED'"],
  ] as const)('bucket %s maps to its status predicate', async (bucket, predicate) => {
    await listVendorJobs(VENDOR, { bucket, page: 1 });
    expect(state.calls[0].sql).toContain(predicate);
  });

  it('a REJECTED / WITHDRAWN latest supplementary (none PENDING) is ACTION, not AUTHORISED', async () => {
    await listVendorJobs(VENDOR, { bucket: 'ACTION', page: 1 });
    await listVendorJobs(VENDOR, { bucket: 'AUTHORISED', page: 1 });
    const [action, authorised] = state.calls.map((c) => c.sql);
    expect(action).toContain("q.kind = 'SUPPLEMENTARY'");
    expect(action).toContain(") ls");
    expect(action).toContain("OR (lo.status = 'APPROVED' AND ls.status IN ('REJECTED', 'WITHDRAWN'))");
    expect(authorised).toContain("AND (ls.id IS NULL OR NOT (ls.status IN ('REJECTED', 'WITHDRAWN')))");
  });

  it('an ACTION row for a rejected supplementary points at that supplementary', async () => {
    state.fixtures.push(['OFFSET @off', [{
      id: JOB, job_status: 'ONGOING', vehicle_number: 'SGP1A', vehicle_model: null, job_ref: null,
      lo_id: 7, lo_status: 'APPROVED', lo_released_at: '2026-10-01T01:00:00Z', lo_authorised_at: '2026-10-01T05:00:00Z',
      pq_id: null, pq_status: null, pq_released_at: null, pq_authorised_at: null,
      ls_id: 11, ls_status: 'REJECTED', ls_authorised_at: null,
      updated: '2026-10-02T00:00:00Z', total_count: 1,
    }]]);
    const { rows } = await listVendorJobs(VENDOR, { bucket: 'ACTION', page: 1 });
    expect(rows[0]).toMatchObject({ quotationId: 11, quotationStatus: 'REJECTED', releasedAt: '2026-10-01T01:00:00.000Z' });
  });

  it('an approved supplementary keeps the row on the original', async () => {
    state.fixtures.push(['OFFSET @off', [{
      id: JOB, job_status: 'ONGOING', vehicle_number: 'SGP1A', lo_id: 7, lo_status: 'APPROVED',
      lo_authorised_at: '2026-10-01T05:00:00Z', pq_id: null, ls_id: 11, ls_status: 'APPROVED', updated: '2026-10-02T00:00:00Z',
    }]]);
    const { rows } = await listVendorJobs(VENDOR, { bucket: 'AUTHORISED', page: 1 });
    expect(rows[0]).toMatchObject({ quotationId: 7, quotationStatus: 'APPROVED' });
  });

  it('rejects an unknown bucket without querying', async () => {
    await expect(listVendorJobs(VENDOR, { bucket: 'ALL' as never, page: 1 })).rejects.toThrow();
    expect(state.calls).toHaveLength(0);
  });

  it('maps rows, preferring the pending quotation, with the total', async () => {
    state.fixtures.push(['OFFSET @off', [{
      id: JOB, job_status: 'ADDITIONAL_QUOTE', vehicle_number: 'SGP1A', vehicle_model: null, job_ref: null,
      lo_id: 7, lo_status: 'APPROVED', lo_released_at: '2026-10-01T01:00:00Z', lo_authorised_at: '2026-10-01T05:00:00Z',
      pq_id: 9, pq_status: 'PENDING', pq_released_at: null, pq_authorised_at: null,
      updated: '2026-10-02T00:00:00Z', total_count: 61,
    }]]);
    const { rows, total } = await listVendorJobs(VENDOR, { bucket: 'PENDING', page: 1 });
    expect(total).toBe(61);
    expect(rows[0]).toMatchObject({
      workshopJobId: JOB, quotationId: 9, quotationStatus: 'PENDING', statusLabel: 'Waiting for approval',
      releasedAt: '2026-10-01T01:00:00.000Z', updatedAt: '2026-10-02T00:00:00.000Z',
    });
  });
});

describe('getVendorKpis', () => {
  it('maps counts and rounds the 90-day average approval time', async () => {
    state.fixtures.push(
      ['awaiting_quote', [{ awaiting_quote: 2, pending_approval: 1, authorised: 4 }]],
      ['avg_hours', [{ avg_hours: 5.4567 }]],
    );
    expect(await getVendorKpis(VENDOR)).toEqual({
      awaitingQuote: 2, pendingApproval: 1, authorised: 4, avgApprovalHours: 5.5,
    });
    expect(state.calls.find((c) => c.sql.includes('avg_hours'))!.sql).toContain('DATEADD(DAY, -90');
  });

  it('null average when nothing was authorised', async () => {
    expect((await getVendorKpis(VENDOR)).avgApprovalHours).toBeNull();
  });
});

describe('lockQuotationForVendor', () => {
  it('locks with UPDLOCK and binds both id and vendorId', async () => {
    state.fixtures.push(['UPDLOCK', [{
      id: 7, workshop_job_id: JOB, vendor_id: VENDOR, kind: 'SUPPLEMENTARY', status: 'PENDING',
      revision: 3, subtotal: '400.50', released_by: null,
    }]]);
    const locked = await lockQuotationForVendor(makeExecutor() as never, VENDOR, 7);
    expect(state.calls[0].sql).toMatch(/WITH \(UPDLOCK, HOLDLOCK\)/);
    expect(state.calls[0].sql).toContain('q.id = @id AND q.vendor_id = @vendorId AND wj.vendor_id = @vendorId');
    expect(state.calls[0].sql).toContain('INNER JOIN workshop_jobs wj ON wj.id = q.workshop_job_id');
    expect(state.calls[0].inputs).toEqual({ vendorId: VENDOR, id: 7 });
    expect(locked).toEqual({
      id: 7, workshopJobId: JOB, vendorId: VENDOR, kind: 'SUPPLEMENTARY', status: 'PENDING',
      revision: 3, subtotal: 400.5, releasedBy: null,
    });
  });

  it("returns null for another vendor's quotation", async () => {
    expect(await lockQuotationForVendor(makeExecutor() as never, VENDOR, 8)).toBeNull();
  });
});

describe('approvedSubtotalOnJob / recentLineDescriptions', () => {
  it('sums APPROVED subtotals on the job', async () => {
    state.fixtures.push(['ISNULL(SUM(q.subtotal), 0)', [{ total: 1300.004 }]]);
    expect(await approvedSubtotalOnJob(VENDOR, JOB)).toBe(1300);
    expect(state.calls[0].sql).toContain("q.status = 'APPROVED'");
    expect(state.calls[0].inputs.jobId).toBe(JOB);
  });

  it('returns up to 20 recent descriptions', async () => {
    state.fixtures.push(['TOP 20', [{ description: 'Bumper' }, { description: 'Labour' }]]);
    expect(await recentLineDescriptions(VENDOR)).toEqual(['Bumper', 'Labour']);
  });
});
