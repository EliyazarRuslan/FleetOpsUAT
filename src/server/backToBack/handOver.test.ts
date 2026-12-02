import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A ledger row as the walk sees it: b job → source, with its status / how it closed. */
interface Row { source: string; status: 'OPEN' | 'CLOSED' | 'UNDONE'; how?: 'SWAP' | 'SEPARATE' | 'CHAINED' }
const m = vi.hoisted(() => ({ hasTable: vi.fn(), rows: new Map<string, Row>(), findJobVoucher: vi.fn(), queries: [] as string[] }));
vi.mock('./schema', () => ({ hasBackToBackTable: m.hasTable }));
vi.mock('@/server/jobMarking/ensureJobVoucher', () => ({ findJobVoucher: m.findJobVoucher }));
vi.mock('@/lib/db', () => ({ sql: { NVarChar: (n: number) => `NVarChar(${n})` } }));

import { backToBackHandOverJob, backToBackHandOverVoucherId } from './handOver';

/** Applies the query's status filter to the fake row, the way SQL Server would. */
function matches(text: string, row: Row): boolean {
  if (text.includes("closed_how = 'CHAINED'")) return row.status === 'CLOSED' && row.how === 'CHAINED';
  if (text.includes("status <> 'UNDONE'")) return row.status !== 'UNDONE';
  throw new Error(`unexpected filter: ${text}`);
}

const exec = {
  request: () => {
    let job = '';
    const req = {
      input: (_n: string, _t: unknown, v: string) => { job = v; return req; },
      query: async (text: string) => {
        m.queries.push(text);
        const row = m.rows.get(job);
        return { recordset: row && matches(text, row) ? [{ source_job_id: row.source }] : [] };
      },
    };
    return req;
  },
} as never;

const open = (source: string): Row => ({ source, status: 'OPEN' });
const closed = (source: string, how: Row['how']): Row => ({ source, status: 'CLOSED', how });

beforeEach(() => {
  vi.clearAllMocks();
  m.hasTable.mockResolvedValue(true);
  m.rows = new Map();
  m.queries = [];
});

describe('backToBackHandOverJob', () => {
  it('B job → its parent (R) job, open or closed (not undone); a normal job → null', async () => {
    m.rows.set('B', open('R'));
    expect(await backToBackHandOverJob(exec, 'B')).toBe('R');
    m.rows.set('B', closed('R', 'SWAP'));
    expect(await backToBackHandOverJob(exec, 'B')).toBe('R');
    m.rows.set('B', { source: 'R', status: 'UNDONE' });
    expect(await backToBackHandOverJob(exec, 'B')).toBeNull();
    expect(await backToBackHandOverJob(exec, 'N')).toBeNull();
  });

  it('a chain climbs only through rows closed CHAINED, to the job A first went out on', async () => {
    m.rows.set('C', open('B')).set('B', closed('R', 'CHAINED'));
    expect(await backToBackHandOverJob(exec, 'C')).toBe('R');
    expect(m.queries[0]).toContain("status <> 'UNDONE'");
    expect(m.queries[1]).toContain("status = 'CLOSED' AND closed_how = 'CHAINED'");
  });

  it('stops at a row closed SWAP / SEPARATE (or still open): an older A is never inherited', async () => {
    for (const above of [closed('R', 'SWAP'), closed('R', 'SEPARATE'), open('R')]) {
      m.rows.set('C', open('B')).set('B', above);
      expect(await backToBackHandOverJob(exec, 'C')).toBe('B');
    }
  });

  it('a loop stops (no endless walk)', async () => {
    m.rows.set('B', open('R')).set('R', closed('B', 'CHAINED'));
    expect(await backToBackHandOverJob(exec, 'B')).toBe('R');
    expect(m.queries.length).toBeLessThanOrEqual(3);
  });

  it('table missing → null, no ledger read', async () => {
    m.hasTable.mockResolvedValue(false);
    expect(await backToBackHandOverJob(exec, 'B')).toBeNull();
    expect(m.queries).toHaveLength(0);
  });
});

describe('backToBackHandOverVoucherId', () => {
  it("the parent job's exchange voucher", async () => {
    m.rows.set('B', open('R'));
    m.findJobVoucher.mockResolvedValue({ id: 35, voucherNo: 'VF-000035', voucherType: 'exchange-passenger', status: 'DRAFT' });
    expect(await backToBackHandOverVoucherId(exec, 'B')).toBe(35);
    expect(m.findJobVoucher).toHaveBeenCalledWith('R', 'exchange');
  });

  it('no parent or no voucher → null', async () => {
    expect(await backToBackHandOverVoucherId(exec, 'N')).toBeNull();
    expect(m.findJobVoucher).not.toHaveBeenCalled();
    m.rows.set('B', open('R'));
    m.findJobVoucher.mockResolvedValue(null);
    expect(await backToBackHandOverVoucherId(exec, 'B')).toBeNull();
  });
});
