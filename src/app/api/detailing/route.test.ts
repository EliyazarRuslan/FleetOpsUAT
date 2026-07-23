import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  getReadPool: vi.fn(),
  getPool: vi.fn(),
  filterEditableFields: vi.fn(),
  canEditField: vi.fn(),
  syncDetailingToWorkshop: vi.fn(),
  pushDetailingAdded: vi.fn(),
  logPatchAudit: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: { VarChar: () => 'VarChar', NVarChar: 'NVarChar', Int: 'Int' },
}));
vi.mock('@/server/audit', () => ({ logPatchAudit: m.logPatchAudit }));
vi.mock('@/server/fieldPermissions', () => ({
  filterEditableFields: m.filterEditableFields,
  canEditField: m.canEditField,
  canViewModule: vi.fn(async () => true),
  canCreateInModule: vi.fn(async () => true),
}));
vi.mock('@/server/sync/detailingToWorkshop', () => ({ syncDetailingToWorkshop: m.syncDetailingToWorkshop }));
vi.mock('@/server/events', () => ({
  pushDetailingAdded: m.pushDetailingAdded,
  pushBreakdownNew: vi.fn(),
  pushRunnerUpdate: vi.fn(),
}));

import { POST, PATCH } from './route';

function makePool(rowsList: unknown[][] = []) {
  let i = 0;
  return {
    request: vi.fn(() => {
      const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
        input: vi.fn(() => c),
        query: vi.fn(async () => ({ recordset: rowsList[i++] || [] })),
      };
      return c;
    }),
  };
}

function postReq(body: unknown) {
  return new NextRequest('http://localhost/api/detailing', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function patchReq(body: unknown) {
  return new NextRequest('http://localhost/api/detailing', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const FUTURE_DATE = '2099-01-01';

beforeEach(() => {
  vi.clearAllMocks();
  m.getUserFromRequest.mockResolvedValue({ userId: 1, email: 'u@x.com', role: 'manager' });
  m.syncDetailingToWorkshop.mockResolvedValue(undefined);
});

describe('POST /api/detailing', () => {
  it('401 unauthenticated', async () => {
    m.getUserFromRequest.mockResolvedValueOnce(null);
    const res = await POST(postReq({ date: FUTURE_DATE, timeSlot: '0930' }));
    expect(res.status).toBe(401);
  });

  it('400 missing date', async () => {
    const res = await POST(postReq({ timeSlot: '0930' }));
    expect(res.status).toBe(400);
  });

  it('400 missing timeSlot', async () => {
    const res = await POST(postReq({ date: FUTURE_DATE }));
    expect(res.status).toBe(400);
  });

  it('409 duplicate vehicle on same day', async () => {
    m.getPool.mockResolvedValue(
      makePool([[{ id: 'EXISTING-1', time_slot: '0930', status: 'OPEN' }]]),
    );
    const res = await POST(postReq({ date: FUTURE_DATE, timeSlot: '0930', vehicleNumber: 'SBA1234X' }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe('DUPLICATE_JOB');
    expect(body.existingId).toBe('EXISTING-1');
  });

  it('201 happy path — fires pushDetailingAdded with effectiveSlot', async () => {
    m.getPool.mockResolvedValue(
      makePool([
        [], // dup miss
        [{ cnt: 0 }], // count
        [{ next_order: 1 }], // next slot_order
        [], // INSERT
      ]),
    );
    const res = await POST(
      postReq({ date: FUTURE_DATE, timeSlot: '0930', vehicleNumber: 'SBA1234X', company: 'Acme' }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.movedToWaitlist).toBe(false);
    expect(body.data.effectiveSlot).toBe('0930');
    expect(m.pushDetailingAdded).toHaveBeenCalledWith(
      expect.objectContaining({
        timeSlot: '0930',
        effectiveSlot: '0930',
        movedToWaitlist: false,
        vehicleNumber: 'SBA1234X',
      }),
    );
  });

  it('201 with movedToWaitlist=true when slot is full', async () => {
    m.getPool.mockResolvedValue(
      makePool([
        [], // dup miss
        [{ cnt: 9 }], // 0930 limit hit → waitlist
        [{ next_order: 5 }],
        [],
      ]),
    );
    const res = await POST(postReq({ date: FUTURE_DATE, timeSlot: '0930', vehicleNumber: 'SBA9999X' }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.data.movedToWaitlist).toBe(true);
    expect(body.data.effectiveSlot).toBe('WAITLIST');
  });

  it('201 with sendToWorkshop fires syncDetailingToWorkshop', async () => {
    m.getPool.mockResolvedValue(
      makePool([
        [], [{ cnt: 0 }], [{ next_order: 1 }], [],
      ]),
    );
    const res = await POST(
      postReq({
        date: FUTURE_DATE,
        timeSlot: '1130',
        vehicleNumber: 'SBA0001X',
        sendToWorkshop: true,
      }),
    );
    expect(res.status).toBe(201);
    expect(m.syncDetailingToWorkshop).toHaveBeenCalledTimes(1);
  });

  it('WAITLIST timeSlot bypasses dup check', async () => {
    m.getPool.mockResolvedValue(makePool([[{ next_order: 1 }], []]));
    const res = await POST(
      postReq({ date: FUTURE_DATE, timeSlot: 'WAITLIST', vehicleNumber: 'SBA1234X' }),
    );
    expect(res.status).toBe(201);
  });
});

describe('PATCH /api/detailing — replacementDecision validation', () => {
  beforeEach(() => {
    m.filterEditableFields.mockResolvedValue({ allowed: {}, denied: [] });
    m.canEditField.mockResolvedValue(true);
    m.logPatchAudit.mockResolvedValue(undefined);
  });

  it('400 rejects an unrecognised decision value', async () => {
    const res = await PATCH(patchReq({ id: 'job-1', replacementDecision: 'MAYBE' }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Invalid replacement decision');
    // Rejected before touching permissions or the DB.
    expect(m.getPool).not.toHaveBeenCalled();
  });

  it("accepts 'NEEDED' and writes replacement_decision", async () => {
    const captured: string[] = [];
    const pool = {
      request: vi.fn(() => {
        const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
          input: vi.fn(() => c),
          query: vi.fn(async (q: string) => {
            captured.push(q);
            return { recordset: [] };
          }),
        };
        return c;
      }),
    };
    m.getPool.mockResolvedValue(pool);
    const res = await PATCH(patchReq({ id: 'job-1', replacementDecision: 'NEEDED' }));
    expect(res.status).toBe(200);
    expect(captured.some((q) => q.includes('replacement_decision'))).toBe(true);
  });

  it("accepts '' to clear the decision", async () => {
    const pool = makePool([[]]);
    m.getPool.mockResolvedValue(pool);
    const res = await PATCH(patchReq({ id: 'job-1', replacementDecision: '' }));
    expect(res.status).toBe(200);
  });
});
