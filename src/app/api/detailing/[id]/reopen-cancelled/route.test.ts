import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return {
    AuthError,
    requireModuleAction: vi.fn(),
    getPool: vi.fn(),
    todaySg: vi.fn(() => '2026-07-31'),
    logActionAudit: vi.fn(async () => undefined),
    recordJobMove: vi.fn(async () => undefined),
    recordJobAction: vi.fn(async () => undefined),
    resolveActorName: vi.fn(async () => 'Cee Cee'),
    autoTagAfterSave: vi.fn(async () => {}),
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar', Int: 'Int' },
}));
vi.mock('@/server/claims/earlyJobTagging', () => ({ autoTagAfterSave: m.autoTagAfterSave }));
vi.mock('@/lib/sgTime', () => ({ todaySg: m.todaySg }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/server/detailing/carryForward', () => ({ recordJobMove: m.recordJobMove }));
vi.mock('@/server/detailing/jobActions', () => ({
  recordJobAction: m.recordJobAction,
  resolveActorName: m.resolveActorName,
}));

import { POST } from './route';

const JOB_ID = 'job-1';
const params = Promise.resolve({ id: JOB_ID });
const USER = { userId: 7, email: 'cce@example.com', role: 'cce', roles: ['cce'], branchId: null };
const TODAY = '2026-07-31';

/** Chainable mssql pool mock. Each queued step supplies one query's result and
 *  records the SQL text plus the inputs it was bound with. */
function makePool(steps: Array<{ recordset?: unknown[]; rowsAffected?: number[] }>) {
  const calls: Array<{ sql: string; inputs: Record<string, unknown> }> = [];
  let i = 0;
  const pool = {
    request: vi.fn(() => {
      const inputs: Record<string, unknown> = {};
      const c: { input: (k: string, t: unknown, v?: unknown) => typeof c; query: (q: string) => Promise<unknown> } = {
        input: (k: string, _t: unknown, v?: unknown) => {
          inputs[k] = v;
          return c;
        },
        query: async (q: string) => {
          calls.push({ sql: q, inputs });
          const step = steps[i++] ?? {};
          return { recordset: step.recordset ?? [], rowsAffected: step.rowsAffected ?? [1] };
        },
      };
      return c;
    }),
  };
  return { pool, calls };
}

function req(body: unknown = {}) {
  return new NextRequest(`http://localhost/api/detailing/${JOB_ID}/reopen-cancelled`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** The three queries the happy path runs, in order. */
function happyPathSteps() {
  return [
    { recordset: [{ status: 'CANCELLED', vehicle_number: 'SBA1234A', time_slot: '0930', job_date: '2026-07-20' }] },
    { recordset: [{ next_order: 4 }] },
    { rowsAffected: [1] },
  ];
}

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue(USER);
  m.todaySg.mockReturnValue(TODAY);
});

describe('POST /api/detailing/[id]/reopen-cancelled — authorization', () => {
  it('propagates the AuthError status when the action is not permitted', async () => {
    m.requireModuleAction.mockRejectedValueOnce(new m.AuthError('Insufficient permissions', 403));
    const res = await POST(req(), { params });
    expect(res.status).toBe(403);
    expect(m.getPool).not.toHaveBeenCalled();
  });

  it('401s when unauthenticated', async () => {
    m.requireModuleAction.mockRejectedValueOnce(new m.AuthError('Not authenticated', 401));
    const res = await POST(req(), { params });
    expect(res.status).toBe(401);
  });

  it('gates on the reopen-cancelled action key with the legacy role allowlist', async () => {
    const { pool } = makePool(happyPathSteps());
    m.getPool.mockResolvedValue(pool);
    await POST(req(), { params });
    expect(m.requireModuleAction).toHaveBeenCalledWith(
      expect.anything(),
      'detailing',
      'reopen-cancelled',
      { legacyRoles: ['super_admin', 'branch_manager', 'cce', 'customer_service'] },
    );
  });
});

describe('POST /api/detailing/[id]/reopen-cancelled — state guards', () => {
  it('404s when the job does not exist', async () => {
    const { pool } = makePool([{ recordset: [] }]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req(), { params });
    expect(res.status).toBe(404);
    expect(m.recordJobAction).not.toHaveBeenCalled();
  });

  it('409s when the job is not cancelled', async () => {
    const { pool } = makePool([
      { recordset: [{ status: 'PENDING', vehicle_number: 'SBA1234A', time_slot: '0930', job_date: '2026-07-20' }] },
    ]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req(), { params });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ success: false });
    expect(m.recordJobMove).not.toHaveBeenCalled();
  });

  it('409s when another CCE won the race (update matched no row)', async () => {
    const { pool } = makePool([
      { recordset: [{ status: 'CANCELLED', vehicle_number: 'SBA1234A', time_slot: '0930', job_date: '2026-07-20' }] },
      { recordset: [{ next_order: 1 }] },
      { rowsAffected: [0] },
    ]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req(), { params });
    expect(res.status).toBe(409);
    expect(m.recordJobAction).not.toHaveBeenCalled();
  });

  it('400s on an over-long reason', async () => {
    const { pool } = makePool(happyPathSteps());
    m.getPool.mockResolvedValue(pool);
    const res = await POST(req({ reason: 'x'.repeat(501) }), { params });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/detailing/[id]/reopen-cancelled — transition', () => {
  it('moves the job to PENDING / WAITLIST / today and returns the new placement', async () => {
    const { pool, calls } = makePool(happyPathSteps());
    m.getPool.mockResolvedValue(pool);

    const res = await POST(req(), { params });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { id: JOB_ID, vehicleNumber: 'SBA1234A', status: 'PENDING', timeSlot: 'WAITLIST', jobDate: TODAY },
    });

    const update = calls.find((c) => c.sql.includes('UPDATE fc_detailing_jobs'));
    expect(update).toBeDefined();
    expect(update!.inputs).toMatchObject({ id: JOB_ID, status: 'PENDING', slot: 'WAITLIST', d: TODAY });
    // Race guard — the update only applies while the row is still cancelled.
    expect(update!.sql).toContain("status = 'CANCELLED'");
  });

  it('re-dates the job so the Wait List aging badge restarts', async () => {
    const { pool, calls } = makePool(happyPathSteps());
    m.getPool.mockResolvedValue(pool);
    await POST(req(), { params });

    const update = calls.find((c) => c.sql.includes('UPDATE fc_detailing_jobs'))!;
    expect(update.sql).toContain('job_date = @d');
    expect(update.inputs.d).toBe(TODAY);
    // Appended to the tail of today's wait list, not the head.
    expect(update.inputs.ord).toBe(4);
  });

  it('records the move, the history action and the audit entry', async () => {
    const { pool } = makePool(happyPathSteps());
    m.getPool.mockResolvedValue(pool);
    await POST(req(), { params });

    expect(m.recordJobMove).toHaveBeenCalledWith(pool, {
      jobId: JOB_ID,
      fromDate: '2026-07-20',
      fromSlot: '0930',
      toDate: TODAY,
      toSlot: 'WAITLIST',
      reason: 'REOPENED',
      movedBy: USER.email,
    });
    expect(m.recordJobAction).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: JOB_ID,
        action: 'JOB_REOPENED',
        actorEmail: USER.email,
        actorName: 'Cee Cee',
        detail: `0930 · 2026-07-20 → WAITLIST · ${TODAY}`,
      }),
    );
    expect(m.logActionAudit).toHaveBeenCalledWith(
      USER,
      expect.objectContaining({
        action: 'UPDATE',
        module: 'detailing',
        recordTable: 'fc_detailing_jobs',
        recordId: JOB_ID,
        fieldName: 'status',
        oldValue: 'CANCELLED',
        newValue: 'PENDING',
      }),
    );
  });

  it('carries a supplied reason into the history line', async () => {
    const { pool } = makePool(happyPathSteps());
    m.getPool.mockResolvedValue(pool);
    await POST(req({ reason: 'Customer re-booked' }), { params });
    expect(m.recordJobAction).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'Customer re-booked' }),
    );
  });

  it('still succeeds when the history row fails to write', async () => {
    const { pool } = makePool(happyPathSteps());
    m.getPool.mockResolvedValue(pool);
    m.recordJobAction.mockRejectedValueOnce(new Error('table gone'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await POST(req(), { params });
    expect(res.status).toBe(200);
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });
});

describe('POST /api/detailing/[id]/reopen-cancelled - Early Job', () => {
  it('re-runs auto-tag after the reopen so a cancel-untagged job gets its tag back', async () => {
    const { pool } = makePool(happyPathSteps());
    m.getPool.mockResolvedValue(pool);
    expect((await POST(req(), { params })).status).toBe(200);
    expect(m.autoTagAfterSave).toHaveBeenCalledWith(JOB_ID, { userId: 7, email: 'cce@example.com' });
  });

  it('does not run when the reopen lost the race', async () => {
    const steps = happyPathSteps();
    steps[2] = { rowsAffected: [0] };
    const { pool } = makePool(steps);
    m.getPool.mockResolvedValue(pool);
    await POST(req(), { params });
    expect(m.autoTagAfterSave).not.toHaveBeenCalled();
  });
});
