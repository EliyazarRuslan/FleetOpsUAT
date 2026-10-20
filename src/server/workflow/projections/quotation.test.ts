import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ProjectionContext } from './index';

const m = vi.hoisted(() => ({ hasVendorPortalSchema: vi.fn() }));

vi.mock('@/server/vendorPortal/schema', () => ({
  hasVendorPortalSchema: m.hasVendorPortalSchema,
}));

vi.mock('@/lib/db', () => ({
  sql: { Int: 'Int', NVarChar: (n: number) => `NVarChar(${n})` },
}));

import { quotationProjector } from './quotation';

/** The legacy batches, verbatim from before the vendor-portal change. */
const LEGACY_APPROVE = `
      UPDATE quotations
      SET status = 'APPROVED', approved_by = @approvedBy, approved_at = SYSDATETIME(),
          rejection_reason = NULL, updated_at = SYSDATETIME()
      WHERE id = @qid AND status = 'PENDING';

      UPDATE wj
      SET wj.quotation_status = 'APPROVED', wj.quotation_amount = q.total_amount
      FROM workshop_jobs wj
      INNER JOIN quotations q ON q.workshop_job_id = wj.id
      WHERE q.id = @qid;
    `;

const LEGACY_REJECT = `
      UPDATE quotations
      SET status = 'REJECTED', rejection_reason = @reason, rejected_by = @rejectedBy,
          updated_at = SYSDATETIME()
      WHERE id = @qid AND status = 'PENDING';

      UPDATE wj
      SET wj.quotation_status = 'REJECTED'
      FROM workshop_jobs wj
      INNER JOIN quotations q ON q.workshop_job_id = wj.id
      WHERE q.id = @qid;
    `;

function fakeRequest() {
  const inputs: Record<string, unknown> = {};
  const queries: string[] = [];
  const req = {
    input: vi.fn((name: string, _type: unknown, value: unknown) => {
      inputs[name] = value;
      return req;
    }),
    query: vi.fn(async (text: string) => {
      queries.push(text);
      return { recordset: [], rowsAffected: [1, 1] };
    }),
  };
  return { req, inputs, queries };
}

function makeCtx(req: unknown, overrides: Partial<ProjectionContext> = {}): ProjectionContext {
  return {
    request: req as ProjectionContext['request'],
    actorUserId: 7,
    reason: 'Too expensive',
    ...overrides,
  };
}

/** Split a batch into its statements (trimmed, non-empty). */
function statements(batch: string): string[] {
  return batch.split(';').map((s) => s.trim()).filter(Boolean);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('quotationProjector — legacy DB (no vendor-portal schema)', () => {
  beforeEach(() => m.hasVendorPortalSchema.mockResolvedValue(false));

  it('approve runs exactly the legacy batch with the same parameters', async () => {
    const { req, inputs, queries } = fakeRequest();
    await quotationProjector.onComplete!('approved', '42', makeCtx(req));

    expect(queries).toEqual([LEGACY_APPROVE]);
    expect(inputs).toEqual({ qid: 42, approvedBy: 7 });
    expect(queries[0]).not.toMatch(/authorised_at|vendor_id|kind|wj\.status/);
  });

  it('reject runs exactly the legacy batch with the same parameters', async () => {
    const { req, inputs, queries } = fakeRequest();
    await quotationProjector.onComplete!('rejected', '42', makeCtx(req));

    expect(queries).toEqual([LEGACY_REJECT]);
    expect(inputs).toEqual({ qid: 42, rejectedBy: 7, reason: 'Too expensive' });
  });

  it('probes the schema on the engine transaction request, not a new connection', async () => {
    const { req } = fakeRequest();
    await quotationProjector.onComplete!('approved', '42', makeCtx(req));

    const executor = m.hasVendorPortalSchema.mock.calls[0][0] as { request: () => unknown };
    expect(executor.request()).toBe(req);
  });

  it('ignores non-numeric ids and non-terminal statuses', async () => {
    const { req, queries } = fakeRequest();
    await quotationProjector.onComplete!('approved', 'abc', makeCtx(req));
    await quotationProjector.onComplete!('pending' as never, '42', makeCtx(req));
    expect(queries).toEqual([]);
    expect(m.hasVendorPortalSchema).not.toHaveBeenCalled();
  });
});

describe('quotationProjector — vendor-portal schema present', () => {
  beforeEach(() => m.hasVendorPortalSchema.mockResolvedValue(true));

  async function approve() {
    const { req, inputs, queries } = fakeRequest();
    await quotationProjector.onComplete!('approved', '42', makeCtx(req));
    expect(queries).toHaveLength(1);
    return { inputs, stmts: statements(queries[0]) };
  }

  async function reject() {
    const { req, inputs, queries } = fakeRequest();
    await quotationProjector.onComplete!('rejected', '42', makeCtx(req));
    expect(queries).toHaveLength(1);
    return { inputs, stmts: statements(queries[0]) };
  }

  it('approve keeps the PENDING guard on the first statement and updates the job last', async () => {
    const { inputs, stmts } = await approve();
    expect(inputs).toEqual({ qid: 42, approvedBy: 7 });
    expect(stmts).toHaveLength(2);
    expect(stmts[0]).toMatch(/^UPDATE quotations/);
    expect(stmts[0]).toMatch(/WHERE id = @qid AND status = 'PENDING'$/);
    expect(stmts[1]).toMatch(/^UPDATE wj/);
    expect(stmts[1]).toMatch(/FROM workshop_jobs wj/);
  });

  it('the job update only applies when the quotation row really became APPROVED / REJECTED', async () => {
    expect((await approve()).stmts[1]).toMatch(/WHERE q\.id = @qid AND q\.status = 'APPROVED'$/);
    expect((await reject()).stmts[1]).toMatch(/WHERE q\.id = @qid AND q\.status = 'REJECTED'$/);
  });

  it('approve sets authorised_at only for vendor quotes', async () => {
    const { stmts } = await approve();
    expect(stmts[0]).toMatch(
      /authorised_at = CASE WHEN vendor_id IS NOT NULL THEN SYSDATETIME\(\) ELSE authorised_at END/,
    );
    expect(stmts[0]).toMatch(/approved_by = @approvedBy, approved_at = SYSDATETIME\(\)/);
    expect(stmts[0]).toMatch(/rejection_reason = NULL/);
  });

  it('approve moves a vendor job from CHECK_IN/PENDING/ADDITIONAL_QUOTE to ONGOING', async () => {
    const { stmts } = await approve();
    expect(stmts[1]).toMatch(/wj\.quotation_status = 'APPROVED'/);
    expect(stmts[1]).toMatch(
      /WHEN q\.vendor_id IS NOT NULL AND wj\.status IN \('CHECK_IN', 'PENDING', 'ADDITIONAL_QUOTE'\)\s+THEN 'ONGOING' ELSE wj\.status END/,
    );
  });

  it('approve sums the APPROVED vendor quotations on the job (original + supplementary)', async () => {
    const { stmts } = await approve();
    expect(stmts[1]).toMatch(
      /ELSE COALESCE\(\s*\(SELECT SUM\(a\.total_amount\) FROM quotations a\s+WHERE a\.workshop_job_id = wj\.id AND a\.status = 'APPROVED' AND a\.vendor_id IS NOT NULL\),\s*q\.total_amount\) END/,
    );
  });

  it('approve keeps the legacy latest-total amount for a staff-entered (non-vendor) quote', async () => {
    const { stmts } = await approve();
    expect(stmts[1]).toMatch(/wj\.quotation_amount = CASE\s+WHEN q\.vendor_id IS NULL THEN q\.total_amount/);
  });

  it('reject keeps the PENDING guard first and the job update last', async () => {
    const { inputs, stmts } = await reject();
    expect(inputs).toEqual({ qid: 42, rejectedBy: 7, reason: 'Too expensive' });
    expect(stmts).toHaveLength(2);
    expect(stmts[0]).toMatch(/^UPDATE quotations/);
    expect(stmts[0]).toMatch(/rejection_reason = @reason, rejected_by = @rejectedBy/);
    expect(stmts[0]).toMatch(/WHERE id = @qid AND status = 'PENDING'$/);
    expect(stmts[1]).toMatch(/^UPDATE wj/);
  });

  it('reject of a SUPPLEMENTARY leaves quotation_status alone; ORIGINAL/legacy still REJECTED', async () => {
    const { stmts } = await reject();
    expect(stmts[1]).toMatch(
      /wj\.quotation_status = CASE\s+WHEN q\.kind = 'SUPPLEMENTARY' THEN wj\.quotation_status ELSE 'REJECTED' END/,
    );
  });

  it('reject of a vendor SUPPLEMENTARY puts an ADDITIONAL_QUOTE job back to ONGOING', async () => {
    const { stmts } = await reject();
    expect(stmts[1]).toMatch(
      /WHEN q\.kind = 'SUPPLEMENTARY' AND q\.vendor_id IS NOT NULL AND wj\.status = 'ADDITIONAL_QUOTE'\s+THEN 'ONGOING' ELSE wj\.status END/,
    );
    expect(stmts[1]).not.toMatch(/authorised_at/);
  });

  it('propagates query failures so the engine transaction rolls back', async () => {
    const { req } = fakeRequest();
    req.query.mockRejectedValueOnce(new Error('deadlock'));
    await expect(quotationProjector.onComplete!('approved', '42', makeCtx(req))).rejects.toThrow('deadlock');
  });
});
