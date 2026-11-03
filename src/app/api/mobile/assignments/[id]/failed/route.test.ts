import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getPool: vi.fn(),
  recordFailedVisit: vi.fn(async () => undefined),
  autoTagAfterSave: vi.fn(async () => {}),
  updateMany: vi.fn(async () => ({})),
}));

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: { NVarChar: Object.assign(() => 'NVarChar', { MAX: 'MAX' }), VarChar: () => 'VarChar' },
}));
vi.mock('@/server/db', () => ({ db: { mobileDispatch: { updateMany: m.updateMany } } }));
vi.mock('@/server/claims/failedVisitClaim', () => ({ recordFailedVisit: m.recordFailedVisit }));
vi.mock('@/server/claims/earlyJobTagging', () => ({ autoTagAfterSave: m.autoTagAfterSave }));

import { POST } from './route';

const PAIR = { seq: 1, workshop: 'GBS', scope: 'Open Rental', ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com' };
const req = () => new NextRequest('http://localhost/api/mobile/assignments/job-1/failed', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason: 'no show' }),
});
const params = Promise.resolve({ id: 'job-1' });

function pool(scopes: unknown[]) {
  let first = true;
  return {
    request: vi.fn(() => {
      const c: Record<string, unknown> = {};
      c.input = vi.fn(() => c);
      c.query = vi.fn(async () => {
        if (first) { first = false; return { recordset: [{ workshop_scopes: JSON.stringify(scopes) }] }; }
        return { recordset: [] };
      });
      return c;
    }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'ravi@x.com', fullName: 'Ravi Kumar' });
});

describe('POST /api/mobile/assignments/[id]/failed - Early Job (R6)', () => {
  it('runs auto-tag once the whole job flips to FAILED', async () => {
    m.getPool.mockResolvedValue(pool([PAIR]));
    expect((await POST(req(), { params })).status).toBe(200);
    expect(m.autoTagAfterSave).toHaveBeenCalledWith('job-1', { userId: null, email: 'ravi@x.com', name: 'Ravi Kumar' });
  });

  it('does not run when another visit is still open', async () => {
    m.getPool.mockResolvedValue(pool([PAIR, { seq: 2, workshop: 'GBS', scope: 'Return' }]));
    await POST(req(), { params });
    expect(m.autoTagAfterSave).not.toHaveBeenCalled();
  });
});
