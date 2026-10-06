import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ requireModuleAction: vi.fn(), getPool: vi.fn(), logActionAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/lib/db', () => ({ getPool: m.getPool, sql: { Int: 'int', NVarChar: () => 'nvarchar' } }));
import { POST } from './route';

const req = (body?: unknown) => new NextRequest('http://localhost/x', { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const params = Promise.resolve({ id: '5' });

function poolWith(rowsAffected: number) {
  const calls: { q: string; inputs: Record<string, unknown> }[] = [];
  const pool = { request: () => { const inputs: Record<string, unknown> = {}; const r = { input(n: string, _t: unknown, v?: unknown) { inputs[n] = v === undefined ? _t : v; return r; }, query: async (q: string) => { calls.push({ q, inputs }); return { rowsAffected: [rowsAffected], recordset: [] }; } }; return r; } };
  return { pool, calls };
}

describe('POST /api/runner/submissions/deltas/[id]/reject', () => {
  beforeEach(() => { vi.clearAllMocks(); m.requireModuleAction.mockResolvedValue({ userId: 3, email: 'f@gb.com' }); });

  it('rejects a PENDING delta with a reason', async () => {
    const { pool, calls } = poolWith(1);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req({ reason: 'not justified' }), { params });
    expect(res.status).toBe(200);
    expect(m.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'incentives', 'ccr-reject', expect.anything());
    expect(calls[0].q).toMatch(/approval_status = 'REJECTED'/);
    expect(calls[0].q).toMatch(/rejection_reason = @reason/);
    expect(calls[0].q).toMatch(/WHERE id = @id AND approval_status = 'PENDING'/);
    expect(calls[0].inputs).toMatchObject({ id: 5, uid: 3, reason: 'not justified' });
    expect(m.logActionAudit).toHaveBeenCalled();
  });

  it('400 when the reason is missing', async () => {
    expect((await POST(req({}), { params })).status).toBe(400);
  });

  it('409 when not PENDING', async () => {
    m.getPool.mockResolvedValue(poolWith(0).pool);
    expect((await POST(req({ reason: 'no' }), { params })).status).toBe(409);
  });

  it('400 on a bad id', async () => {
    expect((await POST(req({ reason: 'no' }), { params: Promise.resolve({ id: 'x' }) })).status).toBe(400);
  });

  it('500 with a generic message (and a log line) when the database fails', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.getPool.mockRejectedValue(new Error('login failed for user WriteUser'));
    const res = await POST(req({ reason: 'no' }), { params });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'Reject failed' });
    expect(err).toHaveBeenCalledWith(expect.stringContaining('delta reject'), expect.any(Error));
    err.mockRestore();
  });
});
