import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  query: vi.fn(), schema: vi.fn(), state: vi.fn(), open: vi.fn(), route: vi.fn(), lock: vi.fn(),
}));
vi.mock('@/lib/db', () => {
  const request = () => {
    const r = { input: () => r, query: m.query };
    return r;
  };
  return {
    getPool: vi.fn(async () => ({ request })), getReadPool: vi.fn(async () => ({ request })), getLockPool: vi.fn(),
    sql: { Int: 'Int' },
  };
});
vi.mock('./schema', () => ({ hasVendorPortalSchema: m.schema }));
vi.mock('@/server/workflow/repository', () => ({ getOpenInstanceForObject: m.open }));
vi.mock('./lifecycle.core', () => ({
  routeForApproval: m.route,
  resolveInitiator: (known: number | null) => known ?? (process.env.VENDOR_PORTAL_SYSTEM_USER_ID ? Number(process.env.VENDOR_PORTAL_SYSTEM_USER_ID) : null),
}));
vi.mock('./lifecycle.sql', async () => {
  const { QuoteLockBusy } = await import('./lifecycle.lock');
  return { QuoteLockBusy, readExec: vi.fn(async () => () => ({})), readQuoteState: m.state, withQuoteLock: m.lock };
});

import { QuoteLockBusy } from './lifecycle.lock';
import { reconcileVendorApprovals, resetReconcileWarnings, routeStuckVendorQuote } from './reconcile';

const row = (id: number, kind = 'ORIGINAL') => ({ id, vendor_id: 'v1', workshop_job_id: `wj-${id}`, kind });
const pending = (id: number, kind: 'ORIGINAL' | 'SUPPLEMENTARY' = 'ORIGINAL') => ({
  status: 'PENDING', revision: 2, kind, workshopJobId: `wj-${id}`, subtotal: 900, initiator: 7,
});

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.clearAllMocks();
  m.schema.mockResolvedValue(true);
  m.query.mockResolvedValue({ recordset: [row(1)] });
  m.state.mockImplementation(async (_e: unknown, _v: string, id: number) => pending(id));
  m.open.mockResolvedValue(null);
  m.route.mockResolvedValue(undefined);
  m.lock.mockImplementation(async (_id: number, fn: () => Promise<unknown>) => fn());
  vi.spyOn(console, 'error').mockImplementation(() => {});
  resetReconcileWarnings();
});

describe('reconcileVendorApprovals', () => {
  it('no-ops until the vendor portal schema exists', async () => {
    m.schema.mockResolvedValue(false);
    expect(await reconcileVendorApprovals()).toEqual({ scanned: 0, routed: 0, skipped: 0, failed: 0 });
    expect(m.query).not.toHaveBeenCalled();
  });

  it('selects PENDING vendor quotes without an open instance, older than 2 min, batch ≤ 50', async () => {
    await reconcileVendorApprovals();
    const sqlText = String(m.query.mock.calls[0][0]);
    expect(sqlText).toMatch(/TOP 50/);
    expect(sqlText).toMatch(/q\.status = 'PENDING' AND q\.vendor_id IS NOT NULL/);
    expect(sqlText).toMatch(/updated_at < DATEADD\(MINUTE, -@minAge, GETDATE\(\)\)/);
    expect(sqlText).toMatch(/NOT EXISTS[\s\S]*fc_workflow_instances[\s\S]*status = 'pending'/);
  });

  it('routes an eligible quote under its lock (timeout 0) with the lifecycle routing rule', async () => {
    const res = await reconcileVendorApprovals();
    expect(res).toEqual({ scanned: 1, routed: 1, skipped: 0, failed: 0 });
    expect(m.lock).toHaveBeenCalledWith(1, expect.any(Function), 0, null);
    expect(m.state).toHaveBeenCalledWith(expect.any(Function), 'v1', 1);
    expect(m.open).toHaveBeenCalledWith('QUOTATION', '1');
    expect(m.route).toHaveBeenCalledWith({
      vendorId: 'v1', quotationId: 1, workshopJobId: 'wj-1', kind: 'ORIGINAL', subtotal: 900, initiator: 7,
    });
  });

  it('takes the job lock too for a SUPPLEMENTARY quote', async () => {
    m.query.mockResolvedValue({ recordset: [row(4, 'SUPPLEMENTARY')] });
    m.state.mockResolvedValue(pending(4, 'SUPPLEMENTARY'));
    await reconcileVendorApprovals();
    expect(m.lock).toHaveBeenCalledWith(4, expect.any(Function), 0, 'wj-4');
  });

  it('skips a busy lock, and anything that changed or got an approval meanwhile', async () => {
    m.query.mockResolvedValue({ recordset: [row(1), row(2), row(3)] });
    m.lock.mockImplementation(async (id: number, fn: () => Promise<unknown>) => {
      if (id === 1) throw new QuoteLockBusy();
      return fn();
    });
    m.state.mockImplementation(async (_e: unknown, _v: string, id: number) => (id === 2 ? { ...pending(2), status: 'APPROVED' } : pending(id)));
    m.open.mockImplementation(async (_t: string, id: string) => (id === '3' ? { id: 55 } : null));
    expect(await reconcileVendorApprovals()).toEqual({ scanned: 3, routed: 0, skipped: 3, failed: 0 });
    expect(m.route).not.toHaveBeenCalled();
  });

  it('no initiator even after the system-user fallback: skipped, and logged once per quotation per process', async () => {
    vi.stubEnv('VENDOR_PORTAL_SYSTEM_USER_ID', '');
    try {
      m.query.mockResolvedValue({ recordset: [row(1), row(2)] });
      m.state.mockImplementation(async (_e: unknown, _v: string, id: number) => ({ ...pending(id), initiator: null }));
      expect(await reconcileVendorApprovals()).toEqual({ scanned: 2, routed: 0, skipped: 2, failed: 0 });
      await reconcileVendorApprovals();
      await reconcileVendorApprovals();
      expect(m.route).not.toHaveBeenCalled();
      const logs = vi.mocked(console.error).mock.calls.filter((c) => String(c[0]).includes('no initiator'));
      expect(logs.map((c) => c[1])).toEqual([1, 2]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('routes with the system user when it is configured', async () => {
    vi.stubEnv('VENDOR_PORTAL_SYSTEM_USER_ID', '99');
    try {
      m.state.mockImplementation(async (_e: unknown, _v: string, id: number) => ({ ...pending(id), initiator: null }));
      expect(await reconcileVendorApprovals()).toMatchObject({ routed: 1 });
      expect(m.route).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('survives one failure and carries on with the rest', async () => {
    m.query.mockResolvedValue({ recordset: [row(1), row(2)] });
    m.state.mockImplementation(async (_e: unknown, _v: string, id: number) => {
      if (id === 1) throw new Error('read failed');
      return pending(id);
    });
    expect(await reconcileVendorApprovals()).toEqual({ scanned: 2, routed: 1, skipped: 0, failed: 1 });
    expect(m.route).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalled();
  });

  it('never throws when the candidate query fails', async () => {
    m.query.mockRejectedValue(new Error('db down'));
    await expect(reconcileVendorApprovals()).resolves.toEqual({ scanned: 0, routed: 0, skipped: 0, failed: 0 });
    expect(console.error).toHaveBeenCalled();
  });
});

describe('routeStuckVendorQuote (staff legacy approve/reject fallback)', () => {
  it('false for a legacy quote (no vendor) and before the schema exists — nothing routed', async () => {
    m.query.mockResolvedValue({ recordset: [{ id: 12, vendor_id: null, workshop_job_id: 'wj-1', kind: 'ORIGINAL' }] });
    expect(await routeStuckVendorQuote(12)).toBe(false);
    m.schema.mockResolvedValue(false);
    expect(await routeStuckVendorQuote(12)).toBe(false);
    expect(m.route).not.toHaveBeenCalled();
  });

  it('true for a vendor quote: routed under its lock with the lifecycle rule', async () => {
    m.query.mockResolvedValue({ recordset: [row(12)] });
    expect(await routeStuckVendorQuote(12)).toBe(true);
    expect(m.lock).toHaveBeenCalledWith(12, expect.any(Function), 0, null);
    expect(m.route).toHaveBeenCalledWith(expect.objectContaining({ vendorId: 'v1', quotationId: 12 }));
  });

  it('still true (best effort) when the routing itself fails or the lock is busy', async () => {
    m.query.mockResolvedValue({ recordset: [row(12)] });
    m.lock.mockRejectedValueOnce(new Error('boom'));
    expect(await routeStuckVendorQuote(12)).toBe(true);
    m.lock.mockRejectedValueOnce(new QuoteLockBusy());
    expect(await routeStuckVendorQuote(12)).toBe(true);
  });
});

describe('kill switch', () => {
  it('portal off → the reconciler pass is a no-op', async () => {
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    expect(await reconcileVendorApprovals()).toEqual({ scanned: 0, routed: 0, skipped: 0, failed: 0 });
    expect(m.query).not.toHaveBeenCalled();
    expect(m.route).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});
