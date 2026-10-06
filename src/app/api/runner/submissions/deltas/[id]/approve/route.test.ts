import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ requireModuleAction: vi.fn(), getPool: vi.fn(), logActionAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/lib/db', () => ({ getPool: m.getPool, sql: { Int: 'int', NVarChar: () => 'nvarchar' } }));
import { POST } from './route';

const req = () => new NextRequest('http://localhost/x', { method: 'POST' });
const params = Promise.resolve({ id: '5' });

function poolWith(rowsAffected: number) {
  const calls: { q: string; inputs: Record<string, unknown> }[] = [];
  const pool = { request: () => { const inputs: Record<string, unknown> = {}; const r = { input(n: string, _t: unknown, v?: unknown) { inputs[n] = v === undefined ? _t : v; return r; }, query: async (q: string) => { calls.push({ q, inputs }); return { rowsAffected: [rowsAffected], recordset: [] }; } }; return r; } };
  return { pool, calls };
}

describe('POST /api/runner/submissions/deltas/[id]/approve', () => {
  beforeEach(() => { vi.clearAllMocks(); m.requireModuleAction.mockResolvedValue({ userId: 3, email: 'f@gb.com' }); });

  it('approves a PENDING delta', async () => {
    const { pool, calls } = poolWith(1);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req(), { params });
    expect(res.status).toBe(200);
    expect(m.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'incentives', 'ccr-approve', expect.anything());
    expect(calls[0].q).toMatch(/UPDATE fc_runner_submission_deltas/);
    expect(calls[0].q).toMatch(/approval_status = 'APPROVED'/);
    expect(calls[0].q).toMatch(/WHERE id = @id AND approval_status = 'PENDING'/);
    expect(calls[0].inputs).toMatchObject({ id: 5, uid: 3 });
    expect(m.logActionAudit).toHaveBeenCalled();
  });

  it('409 when not PENDING', async () => {
    m.getPool.mockResolvedValue(poolWith(0).pool);
    expect((await POST(req(), { params })).status).toBe(409);
  });

  it('400 on a bad id', async () => {
    expect((await POST(req(), { params: Promise.resolve({ id: 'x' }) })).status).toBe(400);
  });

  it('500 with a generic message (and a log line) when the database fails', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.getPool.mockRejectedValue(new Error('login failed for user WriteUser'));
    const res = await POST(req(), { params });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'Approve failed' });
    expect(err).toHaveBeenCalledWith(expect.stringContaining('delta approve'), expect.any(Error));
    err.mockRestore();
  });
});
