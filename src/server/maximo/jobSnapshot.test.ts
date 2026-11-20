import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;

const m = vi.hoisted(() => ({
  jobRows: [] as Row[],
  quoteRows: [] as Row[],
  calls: [] as { sql: string; inputs: Record<string, unknown> }[],
  getReadPool: vi.fn(),
  getPool: vi.fn(),
}));

const pool = {
  request: () => {
    const inputs: Record<string, unknown> = {};
    const r = {
      input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return r; },
      query: async (q: string) => {
        m.calls.push({ sql: q, inputs });
        return { recordset: /FROM quotations q/.test(q) ? m.quoteRows : m.jobRows };
      },
    };
    return r;
  },
};

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int', MAX: -1 },
}));

import { loadJobSnapshot } from './jobSnapshot';

const job = (over: Row = {}): Row => ({
  workshop_name: 'Ace Motors', vendor_name: 'Ace Pte Ltd', vehicle_number: 'SBA1234A',
  work_order_number: '  ', repair_type: 'Accident', status: 'IN_PROGRESS', mileage_in: 12345, ...over,
});

const quote = (over: Row = {}): Row => ({
  id: 7, quotation_ref: 'Q-7', kind: 'original', subtotal: '100.10', tax_amount: '9.01', total_amount: '109.11',
  approved_at: new Date('2026-11-01T10:00:00'), sig: '1|100.10|109.11|7|1', sum_subtotal: '100.10', sum_total: '109.11', ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.jobRows = [job()];
  m.quoteRows = [];
  m.calls = [];
  m.getReadPool.mockResolvedValue(pool);
});

describe('loadJobSnapshot', () => {
  it('returns null for an unknown job and skips the quotation query', async () => {
    m.jobRows = [];
    expect(await loadJobSnapshot('nope')).toBeNull();
    expect(m.calls).toHaveLength(1);
  });

  it('maps the job columns and trims a blank work order number to null', async () => {
    const s = await loadJobSnapshot('job-1');
    expect(s).toMatchObject({
      workshopJobId: 'job-1', plate: 'SBA1234A', workshopName: 'Ace Motors', vendorName: 'Ace Pte Ltd',
      repairType: 'Accident', jobStatus: 'IN_PROGRESS', mileageIn: 12345, existingWoNumber: null,
      approved: [], sig: null, subtotal: null, total: null,
    });
  });

  it('keeps a typed work order number trimmed and null plate/vendor as null', async () => {
    m.jobRows = [job({ work_order_number: ' WO123 ', vehicle_number: null, vendor_name: null })];
    const s = await loadJobSnapshot('job-1');
    expect(s).toMatchObject({ existingWoNumber: 'WO123', plate: null, vendorName: null });
  });

  it('maps kind and takes sig and sums from the first row unchanged', async () => {
    m.quoteRows = [quote({ kind: 'supplementary', id: 8 }), quote({ kind: 'weird', approved_at: null })];
    const s = await loadJobSnapshot('job-1');
    expect(s?.approved.map((a) => a.kind)).toEqual(['SUPPLEMENTARY', 'ORIGINAL']);
    expect(s?.approved[0]).toMatchObject({ id: 8, ref: 'Q-7', subtotal: '100.10', tax: '9.01', total: '109.11' });
    expect(s?.approved[1].approvedAt).toBeNull();
    expect(s).toMatchObject({ sig: '1|100.10|109.11|7|1', subtotal: '100.10', total: '109.11' });
  });

  it('reads on the read pool and renders money as text in SQL', async () => {
    m.quoteRows = [quote()];
    await loadJobSnapshot('job-1');
    expect(m.getReadPool).toHaveBeenCalled();
    expect(m.getPool).not.toHaveBeenCalled();
    const q = m.calls[1].sql;
    expect(q).toContain("q.status = 'APPROVED'");
    expect(q).toContain('ORDER BY q.approved_at, q.id');
    expect(q).toContain('CONVERT(VARCHAR(24), CAST(q.subtotal AS DECIMAL(12,2)))');
    expect(m.calls[1].inputs.id).toBe('job-1');
  });
});
