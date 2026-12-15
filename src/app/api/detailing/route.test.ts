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
  pushJobUpdated: vi.fn(),
  logPatchAudit: vi.fn(),
  logActionAudit: vi.fn(),
  requirePrincipalAction: vi.fn(),
  sgMinutesOfDay: vi.fn(),
  recordFailedVisit: vi.fn(),
  ensureLaneRankColumn: vi.fn(async () => true),
  autoTagAfterSave: vi.fn(async () => {}),
  releaseToVendor: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getUserFromRequest: m.getUserFromRequest,
  AuthError: class AuthError extends Error {
    constructor(message: string, public status: number) { super(message); }
  },
}));
vi.mock('@/lib/maximoDb', () => ({ maximoDbState: () => ({ kind: 'unset' }), getMaximoDbPool: vi.fn() }));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: { VarChar: () => 'VarChar', NVarChar: Object.assign(() => 'NVarChar', { toString: () => 'NVarChar' }), Int: 'Int' },
}));
vi.mock('@/server/audit', () => ({ logPatchAudit: m.logPatchAudit, logActionAudit: m.logActionAudit }));
vi.mock('@/server/accessControl', () => ({ requirePrincipalAction: m.requirePrincipalAction }));
vi.mock('@/server/claims/failedVisitClaim', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/claims/failedVisitClaim')>()),
  recordFailedVisit: m.recordFailedVisit,
}));
vi.mock('@/lib/sgTime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/sgTime')>();
  m.sgMinutesOfDay.mockImplementation(actual.sgMinutesOfDay);
  return { ...actual, sgMinutesOfDay: m.sgMinutesOfDay };
});
vi.mock('@/server/fieldPermissions', () => ({
  filterEditableFields: m.filterEditableFields,
  canEditField: m.canEditField,
  canViewModule: vi.fn(async () => true),
  canCreateInModule: vi.fn(async () => true),
}));
vi.mock('@/server/detailing/laneRankColumn', () => ({
  ensureLaneRankColumn: m.ensureLaneRankColumn,
  laneRankColumnKnown: () => true,
}));
vi.mock('@/server/claims/earlyJobTagging', () => ({ autoTagAfterSave: m.autoTagAfterSave }));
vi.mock('@/server/sync/detailingToWorkshop', () => ({ syncDetailingToWorkshop: m.syncDetailingToWorkshop }));
vi.mock('@/server/vendorPortal/release', () => ({ releaseToVendor: m.releaseToVendor }));
vi.mock('@/server/events', () => ({
  pushDetailingAdded: m.pushDetailingAdded,
  pushJobUpdated: m.pushJobUpdated,
  pushBreakdownNew: vi.fn(),
  pushRunnerUpdate: vi.fn(),
}));

import { GET, POST, PATCH, DELETE } from './route';
import { todaySg } from '@/lib/sgTime';
import { AuthError } from '@/lib/auth';

function makePool(rowsList: unknown[][] = []) {
  let i = 0;
  return {
    request: vi.fn(() => {
      const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
        input: vi.fn(() => c),
        query: vi.fn(async () => ({ recordset: rowsList[i++] || [], rowsAffected: [1] })),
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
  m.releaseToVendor.mockResolvedValue({ kind: 'RELEASED', quotationId: 1, vendorId: 'v-1' });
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

  it('accepts the untimed rail lanes as a create target, uncapped', async () => {
    for (const slot of ['RETURNS', 'TEST_DRIVE']) {
      vi.clearAllMocks();
      m.getUserFromRequest.mockResolvedValue({ userId: 1, email: 'u@x.com', role: 'manager' });
      // No capacity row is consulted for an uncapped lane, so the job must land
      // in the lane it was created in rather than being bounced to WAITLIST.
      m.getPool.mockResolvedValue(makePool([[], [{ next_order: 1 }], []]));
      const res = await POST(postReq({ date: FUTURE_DATE, timeSlot: slot, vehicleNumber: 'SBA4242X' }));
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.data).toMatchObject({ effectiveSlot: slot, movedToWaitlist: false });
    }
  });
});

describe('POST /api/detailing — job_pic default', () => {
  /** Pool that records the SQL of every query it runs. */
  function capturingPool(rowsList: unknown[][], sink: string[]) {
    let i = 0;
    return {
      request: vi.fn(() => {
        const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
          input: vi.fn(() => c),
          query: vi.fn(async (q: string) => { sink.push(q); return { recordset: rowsList[i++] || [] }; }),
        };
        return c;
      }),
    };
  }

  it("defaults job_pic to the creator's display name when the payload omits it", async () => {
    const queries: string[] = [];
    m.getPool.mockResolvedValue(
      capturingPool(
        [
          [], // dup miss
          [{ cnt: 0 }], // slot count
          [{ full_name: 'Priya Nair' }], // creator lookup
          [{ next_order: 1 }],
          [], // INSERT
        ],
        queries,
      ),
    );

    const res = await POST(postReq({ date: FUTURE_DATE, timeSlot: '0930', vehicleNumber: 'SBA7777X' }));
    expect(res.status).toBe(201);

    const insert = queries.find((q) => q.includes('INSERT INTO fc_detailing_jobs'));
    expect(insert).toContain('job_pic');
    expect(insert).toContain('@jobPicDefault');
  });

  it('leaves a supplied jobPic untouched', async () => {
    const queries: string[] = [];
    m.getPool.mockResolvedValue(
      capturingPool([[], [{ cnt: 0 }], [{ full_name: 'Priya Nair' }], [{ next_order: 1 }], []], queries),
    );

    const res = await POST(
      postReq({ date: FUTURE_DATE, timeSlot: '0930', vehicleNumber: 'SBA8888X', jobPic: 'Wei Lin' }),
    );
    expect(res.status).toBe(201);

    const insert = queries.find((q) => q.includes('INSERT INTO fc_detailing_jobs'));
    expect(insert).toContain('job_pic');
    expect(insert).not.toContain('@jobPicDefault');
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

describe('PATCH /api/detailing — CCR assignment gated on the replacement decision', () => {
  const ASSIGNED = { seq: 1, workshop: 'Ubi', scope: 'Polish', ccr: 'Aisyah' };
  const UNASSIGNED = { seq: 2, workshop: 'Ubi', scope: 'Returning of Vehicle' };

  /** Pool whose first query answers the gate SELECT with `row`. */
  function gatedPool(row: Record<string, unknown>) {
    let first = true;
    return {
      request: vi.fn(() => {
        const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
          input: vi.fn(() => c),
          query: vi.fn(async () => {
            if (first) {
              first = false;
              return { recordset: [row] };
            }
            return { recordset: [] };
          }),
        };
        return c;
      }),
    };
  }

  const stored = JSON.stringify([ASSIGNED, UNASSIGNED]);

  beforeEach(() => {
    m.canEditField.mockResolvedValue(true);
    m.logPatchAudit.mockResolvedValue(undefined);
    m.filterEditableFields.mockImplementation(async (_r, _m, raw) => ({ allowed: { ...raw }, denied: [] }));
  });

  /** Assigning a CCR to the previously unassigned return leg. */
  function assignPayload() {
    return JSON.stringify([{ ...UNASSIGNED, ccr: 'Bala' }, ASSIGNED]);
  }

  it('409 when the decision is YES and no replacement vehicle is on the job', async () => {
    m.getPool.mockResolvedValue(
      gatedPool({ workshop_scopes: stored, replacement_decision: 'NEEDED', replacement_vehicle: null }),
    );
    const res = await PATCH(patchReq({ id: 'job-1', workshopScopes: assignPayload() }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error).toMatch(/Assign a replacement vehicle first/);
  });

  it('allows the assignment once the replacement vehicle is set', async () => {
    m.getPool.mockResolvedValue(
      gatedPool({ workshop_scopes: stored, replacement_decision: 'NEEDED', replacement_vehicle: 'SBA1234X' }),
    );
    const res = await PATCH(patchReq({ id: 'job-1', workshopScopes: assignPayload() }));
    expect(res.status).toBe(200);
  });

  it('allows the assignment when the decision is NO', async () => {
    m.getPool.mockResolvedValue(
      gatedPool({ workshop_scopes: stored, replacement_decision: 'NONE', replacement_vehicle: null }),
    );
    const res = await PATCH(patchReq({ id: 'job-1', workshopScopes: assignPayload() }));
    expect(res.status).toBe(200);
  });

  it('allows the assignment when the same PATCH supplies the plate', async () => {
    m.getPool.mockResolvedValue(
      gatedPool({ workshop_scopes: stored, replacement_decision: 'NEEDED', replacement_vehicle: null }),
    );
    const res = await PATCH(
      patchReq({ id: 'job-1', workshopScopes: assignPayload(), replacementVehicle: 'SBA1234X' }),
    );
    expect(res.status).toBe(200);
  });

  it('lets a plain scope edit through on a blocked job — only new assignments are gated', async () => {
    m.getPool.mockResolvedValue(
      gatedPool({ workshop_scopes: stored, replacement_decision: 'NEEDED', replacement_vehicle: null }),
    );
    const edit = JSON.stringify([{ ...ASSIGNED, scope: 'Polish + wax' }, UNASSIGNED]);
    const res = await PATCH(patchReq({ id: 'job-1', workshopScopes: edit }));
    expect(res.status).toBe(200);
  });
});

describe('PATCH /api/detailing — FAILED auto-flip from workshop pairs', () => {
  interface CapturedCall {
    inputs: Record<string, unknown>;
    query: string;
  }

  /** Pool that answers the first query with `gateRow` and records every
   *  request's inputs + query text for assertions. */
  function capturingPool(gateRow: Record<string, unknown>, calls: CapturedCall[]) {
    let first = true;
    return {
      request: vi.fn(() => {
        const call: CapturedCall = { inputs: {}, query: '' };
        const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
          input: vi.fn((name: string, _t: unknown, value: unknown) => {
            call.inputs[name] = value;
            return c;
          }),
          query: vi.fn(async (text: string) => {
            call.query = text;
            calls.push(call);
            if (first) {
              first = false;
              return { recordset: [gateRow] };
            }
            return { recordset: [] };
          }),
        };
        return c;
      }),
    };
  }

  function statusWritten(calls: CapturedCall[]): unknown {
    const update = calls.find((c) => c.query.startsWith('UPDATE fc_detailing_jobs SET'));
    if (!update) return undefined;
    const match = update.query.match(/status = @(p\d+)/);
    return match ? update.inputs[match[1]] : undefined;
  }

  const RENTAL_PAIR = { seq: 1, workshop: 'Open Rental / Close Rental', scope: 'Open Rental' };

  beforeEach(() => {
    m.canEditField.mockResolvedValue(true);
    m.logPatchAudit.mockResolvedValue(undefined);
    m.filterEditableFields.mockImplementation(async (_r, _m, raw) => ({ allowed: { ...raw }, denied: [] }));
  });

  it('files failed-visit pay for each newly added failure', async () => {
    m.recordFailedVisit.mockResolvedValue('CLAIMED');
    const calls: CapturedCall[] = [];
    m.getPool.mockResolvedValue(capturingPool(
      { workshop_scopes: JSON.stringify([RENTAL_PAIR]), replacement_decision: null, replacement_vehicle: null, status: 'IN_PROGRESS' },
      calls,
    ));
    const failed = JSON.stringify([{
      ...RENTAL_PAIR, unsuccessful: true,
      failures: [{ ccr: 'Ravi', ccrEmail: 'ravi@goldbellcorp.com', at: '2026-08-12T03:00:00.000Z', startedAt: '2026-08-12T00:10:00.000Z' }],
    }]);
    expect((await PATCH(patchReq({ id: 'job-1', workshopScopes: failed }))).status).toBe(200);
    expect(m.recordFailedVisit).toHaveBeenCalledWith({
      jobId: 'job-1', seq: 1, ccrEmail: 'ravi@goldbellcorp.com', ccrName: 'Ravi',
      startedAt: '2026-08-12T00:10:00.000Z', failedAt: '2026-08-12T03:00:00.000Z',
      failedBy: 'u@x.com (CCE)', reason: null,
    });
  });

  it('keeps the failed CCR email and visit start on failure entries (claim eligibility identity)', async () => {
    const calls: CapturedCall[] = [];
    m.getPool.mockResolvedValue(capturingPool(
      { workshop_scopes: JSON.stringify([RENTAL_PAIR]), replacement_decision: null, replacement_vehicle: null, status: 'IN_PROGRESS' },
      calls,
    ));
    const failed = JSON.stringify([{
      ...RENTAL_PAIR, unsuccessful: true,
      failures: [{ ccr: 'Ravi', ccrEmail: 'Ravi@GoldBellCorp.com', at: '2026-08-12T03:00:00.000Z', startedAt: '2026-08-12T00:10:00.000Z', reason: 'Customer cancelled' }],
    }]);
    const res = await PATCH(patchReq({ id: 'job-1', workshopScopes: failed }));
    expect(res.status).toBe(200);
    const written = calls.flatMap((c) => Object.values(c.inputs)).find(
      (v) => typeof v === 'string' && v.includes('"failures"'),
    ) as string;
    const entry = JSON.parse(written)[0].failures[0];
    expect(entry).toMatchObject({ ccrEmail: 'ravi@goldbellcorp.com', startedAt: '2026-08-12T00:10:00.000Z' });
  });

  it('flips IN_PROGRESS → FAILED when every real pair is unsuccessful', async () => {
    const calls: CapturedCall[] = [];
    m.getPool.mockResolvedValue(capturingPool(
      { workshop_scopes: JSON.stringify([RENTAL_PAIR]), replacement_decision: null, replacement_vehicle: null, status: 'IN_PROGRESS' },
      calls,
    ));
    const failed = JSON.stringify([
      { ...RENTAL_PAIR, unsuccessful: true, failures: [{ at: '2026-08-12T03:00:00.000Z' }] },
    ]);
    const res = await PATCH(patchReq({ id: 'job-1', workshopScopes: failed }));
    expect(res.status).toBe(200);
    expect(statusWritten(calls)).toBe('FAILED');
  });

  it('does not flip while another pair is still outstanding', async () => {
    const calls: CapturedCall[] = [];
    const other = { seq: 2, workshop: 'Ubi', scope: 'Polish' };
    m.getPool.mockResolvedValue(capturingPool(
      { workshop_scopes: JSON.stringify([RENTAL_PAIR, other]), replacement_decision: null, replacement_vehicle: null, status: 'IN_PROGRESS' },
      calls,
    ));
    const oneFailed = JSON.stringify([{ ...RENTAL_PAIR, unsuccessful: true }, other]);
    const res = await PATCH(patchReq({ id: 'job-1', workshopScopes: oneFailed }));
    expect(res.status).toBe(200);
    expect(statusWritten(calls)).toBeUndefined();
  });

  it('unticking the last FAILED flag flips FAILED back to IN_PROGRESS', async () => {
    const calls: CapturedCall[] = [];
    m.getPool.mockResolvedValue(capturingPool(
      {
        workshop_scopes: JSON.stringify([{ ...RENTAL_PAIR, unsuccessful: true }]),
        replacement_decision: null,
        replacement_vehicle: null,
        status: 'FAILED',
      },
      calls,
    ));
    const res = await PATCH(patchReq({ id: 'job-1', workshopScopes: JSON.stringify([RENTAL_PAIR]) }));
    expect(res.status).toBe(200);
    expect(statusWritten(calls)).toBe('IN_PROGRESS');
  });

  it('never overrides an explicit status in the same PATCH', async () => {
    const calls: CapturedCall[] = [];
    m.getPool.mockResolvedValue(capturingPool(
      { workshop_scopes: JSON.stringify([RENTAL_PAIR]), replacement_decision: null, replacement_vehicle: null, status: 'IN_PROGRESS' },
      calls,
    ));
    const failed = JSON.stringify([{ ...RENTAL_PAIR, unsuccessful: true }]);
    const res = await PATCH(patchReq({ id: 'job-1', workshopScopes: failed, status: 'WORKSHOP' }));
    expect(res.status).toBe(200);
    expect(statusWritten(calls)).toBe('WORKSHOP');
  });

  it('never downgrades a COMPLETED job to FAILED', async () => {
    const calls: CapturedCall[] = [];
    m.getPool.mockResolvedValue(capturingPool(
      { workshop_scopes: JSON.stringify([RENTAL_PAIR]), replacement_decision: null, replacement_vehicle: null, status: 'COMPLETED' },
      calls,
    ));
    const failed = JSON.stringify([{ ...RENTAL_PAIR, unsuccessful: true }]);
    const res = await PATCH(patchReq({ id: 'job-1', workshopScopes: failed }));
    expect(res.status).toBe(200);
    expect(statusWritten(calls)).toBeUndefined();
  });
});

describe('PATCH /api/detailing — vehReplRemarks bounds', () => {
  beforeEach(() => {
    m.canEditField.mockResolvedValue(true);
    m.logPatchAudit.mockResolvedValue(undefined);
    m.filterEditableFields.mockImplementation(async (_r, _m, raw) => ({ allowed: { ...raw }, denied: [] }));
  });

  it('400 when the note exceeds the NVARCHAR(500) column width', async () => {
    m.getPool.mockResolvedValue(makePool([[]]));
    const res = await PATCH(patchReq({ id: 'job-1', vehReplRemarks: 'x'.repeat(501) }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/500 characters or fewer/);
  });

  it('accepts a note exactly at the limit', async () => {
    m.getPool.mockResolvedValue(makePool([[]]));
    const res = await PATCH(patchReq({ id: 'job-1', vehReplRemarks: 'x'.repeat(500) }));
    expect(res.status).toBe(200);
  });

  it('accepts an empty note (clearing the field)', async () => {
    m.getPool.mockResolvedValue(makePool([[]]));
    const res = await PATCH(patchReq({ id: 'job-1', vehReplRemarks: '' }));
    expect(res.status).toBe(200);
  });
});

describe('PATCH/DELETE /api/detailing — replicated breakdown case stays independent', () => {
  interface CapturedCall {
    inputs: Record<string, unknown>;
    query: string;
  }

  /** Pool that records every request's inputs + query text; each query answers
   *  with the next recordset from `rowsList` (empty when exhausted). */
  function capturingPool(calls: CapturedCall[], rowsList: unknown[][] = []) {
    let i = 0;
    return {
      request: vi.fn(() => {
        const call: CapturedCall = { inputs: {}, query: '' };
        const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
          input: vi.fn((name: string, _t: unknown, value: unknown) => {
            call.inputs[name] = value;
            return c;
          }),
          query: vi.fn(async (text: string) => {
            call.query = text;
            calls.push(call);
            return { recordset: rowsList[i++] || [] };
          }),
        };
        return c;
      }),
    };
  }

  const caseCascade = (calls: CapturedCall[]) =>
    calls.find((c) => c.query.includes('UPDATE breakdown_cases'));
  const dispatchCascade = (calls: CapturedCall[]) =>
    calls.find((c) => c.query.includes('fc_mobile_dispatches') && c.query.includes('breakdown_cases'));

  beforeEach(() => {
    m.canEditField.mockResolvedValue(true);
    m.logPatchAudit.mockResolvedValue(undefined);
    m.filterEditableFields.mockImplementation(async (_r, _m, raw) => ({ allowed: { ...raw }, denied: [] }));
  });

  // Business rule (2026-10-12): cancelling or deleting a planner job never
  // touches its breakdown case — the CCR may still be driving the car to the
  // location. Web completion keeps its pre-existing cascade (resolve the case).
  const touchesCase = (calls: CapturedCall[]) =>
    calls.some((c) => c.query.includes('breakdown_cases'));

  it('completing a job from the web resolves its replicated case and completes open dispatches', async () => {
    const calls: CapturedCall[] = [];
    m.getPool.mockResolvedValue(capturingPool(calls));
    const res = await PATCH(patchReq({ id: 'job-1', status: 'COMPLETED' }));
    expect(res.status).toBe(200);
    const bc = caseCascade(calls);
    expect(bc).toBeDefined();
    expect(bc!.query).toContain("'RESOLVED'");
    expect(bc!.query).toContain('source_detailing_job_id');
    expect(Object.values(bc!.inputs)).toContain('job-1');
    const md = dispatchCascade(calls);
    expect(md).toBeDefined();
    expect(md!.query).toContain("'COMPLETED'");
  });

  it('a non-terminal status change never touches the case', async () => {
    const calls: CapturedCall[] = [];
    m.getPool.mockResolvedValue(capturingPool(calls));
    const res = await PATCH(patchReq({ id: 'job-1', status: 'WORKSHOP' }));
    expect(res.status).toBe(200);
    expect(caseCascade(calls)).toBeUndefined();
  });

  it('moving a job to WORKSHOP releases it to its vendor as the acting user', async () => {
    m.getPool.mockResolvedValue(capturingPool([]));
    const res = await PATCH(patchReq({ id: 'job-1', status: 'WORKSHOP' }));
    expect(res.status).toBe(200);
    expect(m.releaseToVendor).toHaveBeenCalledWith({ detailingJobId: 'job-1', workshopName: null, releasedBy: 1 });
  });

  it('a release failure is logged and never fails the save', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.getPool.mockResolvedValue(capturingPool([]));
    m.releaseToVendor.mockRejectedValueOnce(new Error('vendor db down'));
    const res = await PATCH(patchReq({ id: 'job-1', status: 'WORKSHOP' }));
    expect(res.status).toBe(200);
    await new Promise((r) => setTimeout(r, 0));
    expect(spy).toHaveBeenCalledWith('[vendor-portal] release failed:', expect.any(Error));
    spy.mockRestore();
  });

  it('other status changes do not release', async () => {
    m.getPool.mockResolvedValue(capturingPool([]));
    await PATCH(patchReq({ id: 'job-1', status: 'COMPLETED' }));
    expect(m.releaseToVendor).not.toHaveBeenCalled();
  });

  it('cancelling from the row detail (PATCH status CANCELLED) leaves the case and its dispatches open', async () => {
    const calls: CapturedCall[] = [];
    m.getPool.mockResolvedValue(capturingPool(calls));
    const res = await PATCH(patchReq({ id: 'job-1', status: 'CANCELLED' }));
    expect(res.status).toBe(200);
    expect(caseCascade(calls)).toBeUndefined();
    expect(dispatchCascade(calls)).toBeUndefined();
    expect(touchesCase(calls)).toBe(false);
  });

  it('cancelling a job (DELETE / Wait List cancel) cancels only the job, never the case', async () => {
    const calls: CapturedCall[] = [];
    m.getPool.mockResolvedValue(capturingPool(calls, [[{ rows: 1 }]]));
    const res = await DELETE(patchReq({ id: 'job-1' }));
    expect(res.status).toBe(200);
    const jobUpdate = calls.find((c) => c.query.includes('UPDATE fc_detailing_jobs'));
    expect(jobUpdate?.query).toContain("'CANCELLED'");
    expect(caseCascade(calls)).toBeUndefined();
    expect(dispatchCascade(calls)).toBeUndefined();
    expect(touchesCase(calls)).toBe(false);
  });
});

describe('GET /api/detailing?id= — single job lookup', () => {
  function getReq(id: string) {
    return new NextRequest(`http://localhost/api/detailing?id=${encodeURIComponent(id)}`);
  }

  it('401 unauthenticated', async () => {
    m.getUserFromRequest.mockResolvedValueOnce(null);
    const res = await GET(getReq('job-1'));
    expect(res.status).toBe(401);
  });

  it('404 when the id matches no job', async () => {
    m.getReadPool.mockResolvedValue(makePool([[]]));
    const res = await GET(getReq('missing'));
    expect(res.status).toBe(404);
  });

  it('200 returns the board row shape plus the job date and lane', async () => {
    m.getReadPool.mockResolvedValue(
      makePool([[{
        id: 'job-1',
        vehicle_number: 'SBA1234X',
        status: 'PENDING',
        time_slot: 'BREAKDOWN',
        job_date_iso: '2026-08-10',
        agreement_no: 'N', agreement_status: 'ACTIVE', agreement_source: 'MAXIMO',
        workshop_scopes: null,
        photo_urls: null,
        checklist_photos: null,
      }]]),
    );
    const res = await GET(getReq('job-1'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.job.id).toBe('job-1');
    expect(body.data.job.vehicleNumber).toBe('SBA1234X');
    expect(body.data.job).toMatchObject({ agreementNo: 'N', agreementStatus: 'ACTIVE', agreementSource: 'MAXIMO', agreementCheckedAt: null });
    expect(body.data.jobDate).toBe('2026-08-10');
    expect(body.data.timeSlot).toBe('BREAKDOWN');
  });
});

describe('PATCH /api/detailing — past-cutoff promote override', () => {
  const TODAY = todaySg();
  const promote = (extra: Record<string, unknown> = {}) =>
    patchReq({ id: 'job-1', timeSlot: '0930', jobDate: TODAY, ...extra });

  beforeEach(() => {
    // 12:00 SGT — past the 0930 slot's 11:00 cutoff, before 1130's 14:00.
    m.sgMinutesOfDay.mockReturnValue(12 * 60);
    m.canEditField.mockResolvedValue(true);
    m.logPatchAudit.mockResolvedValue(undefined);
    m.logActionAudit.mockResolvedValue(undefined);
    m.requirePrincipalAction.mockImplementation(async (u) => u);
    m.filterEditableFields.mockImplementation(async (_r, _m, raw) => ({ allowed: { ...raw }, denied: [] }));
    m.getPool.mockResolvedValue(makePool([[]]));
  });

  it('still blocks a past-cutoff slot when no override is requested', async () => {
    const res = await PATCH(promote());
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/past today's cutoff/);
    expect(m.logActionAudit).not.toHaveBeenCalled();
  });

  it('400 when the override carries no reason', async () => {
    const res = await PATCH(promote({ overrideCutoff: true, overrideReason: '   ' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/reason/i);
  });

  it('400 when the reason exceeds 500 characters', async () => {
    const res = await PATCH(promote({ overrideCutoff: true, overrideReason: 'x'.repeat(501) }));
    expect(res.status).toBe(400);
  });

  it('403 when the user lacks the promote-past-cutoff action', async () => {
    m.requirePrincipalAction.mockRejectedValue(new AuthError('Insufficient permissions', 403));
    const res = await PATCH(promote({ overrideCutoff: true, overrideReason: 'Customer arrived late' }));
    expect(res.status).toBe(403);
    expect(m.requirePrincipalAction).toHaveBeenCalledWith(
      expect.anything(), 'detailing', 'promote-past-cutoff', { legacyRoles: ['cce'] },
    );
  });

  it('promotes and writes an audit row with the reason when permitted', async () => {
    const res = await PATCH(promote({ overrideCutoff: true, overrideReason: '  Customer arrived late  ' }));
    expect(res.status).toBe(200);
    // Override keys never reach the editable-field filter (they are not fields).
    const raw = m.filterEditableFields.mock.calls[0][2];
    expect(raw).not.toHaveProperty('overrideCutoff');
    expect(raw).not.toHaveProperty('overrideReason');
    await vi.waitFor(() => expect(m.logActionAudit).toHaveBeenCalledTimes(1));
    const [, entry] = m.logActionAudit.mock.calls[0];
    expect(entry).toMatchObject({
      action: 'UPDATE', module: 'detailing', recordTable: 'fc_detailing_jobs',
      recordId: 'job-1', fieldName: 'timeSlot', newValue: '0930',
    });
    expect(entry.summary).toContain('Customer arrived late');
    expect(entry.summary).toContain('0930 - 1000');
  });

  it('ignores the override flag when the slot is not past its cutoff', async () => {
    const res = await PATCH(patchReq({
      id: 'job-1', timeSlot: '1130', jobDate: TODAY, overrideCutoff: true, overrideReason: 'n/a',
    }));
    expect(res.status).toBe(200);
    expect(m.requirePrincipalAction).not.toHaveBeenCalled();
    expect(m.logActionAudit).not.toHaveBeenCalled();
  });
});

describe('POST /api/detailing — Duplicate into another rental lane', () => {
  const SOURCE = {
    vehicle_number: 'SLX7639T', vehicle_model: 'HIACE', username: 'Tan', contact_number: '9123',
    company: 'SHEN JIE ENGINEERING', address: '1 Road', job_scope: 'Close Rental', job_type: 'Rental',
    job_pic: 'Alice', user_email: null, remarks: null, time_slot: 'OPEN_RENTAL', replacement_vehicle: null,
    detail_id: 'CRSVC00261', job_date_iso: '2099-01-01',
    agreement_no: 'AG1', agreement_source: 'MANUAL', agreement_status: 'OPEN',
    agreement_checked_at: new Date('2026-01-01T00:00:00.123Z'),
  };

  function routedPool(dupRows: unknown[] = []) {
    const sent: { q: string; inputs: Record<string, unknown> }[] = [];
    return {
      sent,
      request: () => {
        const inputs: Record<string, unknown> = {};
        const c: Record<string, unknown> = {};
        c.input = (k: string, _t: unknown, v: unknown) => { inputs[k] = v; return c; };
        c.query = async (q: string) => {
          sent.push({ q, inputs });
          if (q.includes('job_date_iso')) return { recordset: [SOURCE] };
          if (q.includes('SELECT TOP 1 id, time_slot, status')) return { recordset: dupRows };
          if (q.includes('next_order')) return { recordset: [{ next_order: 1 }] };
          return { recordset: [], rowsAffected: [1] };
        };
        return c;
      },
    };
  }

  it('refreshes an automatic agreement when the vehicle changes after migration', async () => {
    const pool = routedPool();
    m.getPool.mockResolvedValue(pool);
    m.getReadPool.mockResolvedValue(makePool([[{ id: 'j', vehicle_number: 'S1', agreement_no: 'M', agreement_source: 'MAXIMO' }]]));
    m.filterEditableFields.mockResolvedValueOnce({ allowed: { vehicleNumber: 'S2' }, denied: [] });
    m.logPatchAudit.mockResolvedValue(undefined);
    expect((await PATCH(patchReq({ id: 'j', vehicleNumber: 'S2' }))).status).toBe(200);
    expect(pool.sent.find(row => row.q.includes('UPDATE fc_detailing_jobs'))?.q).toContain('agreement_no = @agreementNo');
    expect(propagate).toHaveBeenCalledWith('j', 'M', null);
  });

  it('omits agreement columns from legacy creates and copies', async () => {
    ready.mockResolvedValue(false);
    try {
      const pool = routedPool();
      m.getPool.mockResolvedValue(pool);
      for (const body of [{ timeSlot: 'WAITLIST', agreementNo: 'A' }, { timeSlot: 'CLOSE_RENTAL', duplicateOf: 'job-src' }]) {
        expect((await POST(postReq({ date: FUTURE_DATE, ...body }))).status).toBe(201);
      }
      expect(pool.sent.map(row => row.q).join(' ')).not.toContain('agreement_');
      const edit = await PATCH(patchReq({ id: 'j', agreementNo: 'N' }));
      expect(edit.status).toBe(409);
      expect((await edit.json()).error).toBe('Agreement is not switched on for this server yet.');
      m.filterEditableFields.mockResolvedValueOnce({ allowed: { vehicleNumber: 'S1' }, denied: [] });
      m.logPatchAudit.mockResolvedValue(undefined);
      expect((await PATCH(patchReq({ id: 'j', vehicleNumber: 'S1' }))).status).toBe(200);
      expect(pool.sent.map(row => row.q).join(' ')).not.toContain('agreement_');
    } finally { ready.mockResolvedValue(true); }
  });

  it('creates the sibling job from the source row in the chosen lane', async () => {
    const pool = routedPool();
    m.getPool.mockResolvedValue(pool);
    // Client-sent customer fields are ignored — the server copies from the source.
    const res = await POST(postReq({ date: FUTURE_DATE, timeSlot: 'CLOSE_RENTAL', duplicateOf: 'job-src', company: 'HACKED' }));
    expect(res.status).toBe(201);
    const insert = pool.sent.find((s) => s.q.startsWith('INSERT INTO fc_detailing_jobs'));
    expect(insert).toBeDefined();
    const values = Object.values(insert!.inputs);
    expect(values).toContain('SLX7639T');
    expect(values).toContain('SHEN JIE ENGINEERING');
    expect(insert?.inputs).toMatchObject({
      agreementNo: 'AG1', agreementSource: 'MANUAL', agreementStatus: 'OPEN', copiedAt: SOURCE.agreement_checked_at,
    });
    expect(values).not.toContain('HACKED');
    expect(values).toContain('CLOSE_RENTAL');
    // The same-vehicle guard only looks at the target lane.
    const guard = pool.sent.find((s) => s.q.includes('SELECT TOP 1 id, time_slot, status'));
    expect(guard?.q).toMatch(/AND time_slot = @lane/);
    expect(guard?.inputs.lane).toBe('CLOSE_RENTAL');
  });

  it('409 when the vehicle already has an open job in the target lane', async () => {
    m.getPool.mockResolvedValue(routedPool([{ id: 'EXISTING-9', time_slot: 'CLOSE_RENTAL', status: 'PENDING' }]));
    const res = await POST(postReq({ date: FUTURE_DATE, timeSlot: 'CLOSE_RENTAL', duplicateOf: 'job-src' }));
    expect(res.status).toBe(409);
  });

  it('400 when duplicating into the same lane or outside the rental section', async () => {
    m.getPool.mockResolvedValue(routedPool());
    expect((await POST(postReq({ date: FUTURE_DATE, timeSlot: 'OPEN_RENTAL', duplicateOf: 'job-src' }))).status).toBe(400);
    m.getPool.mockResolvedValue(routedPool());
    expect((await POST(postReq({ date: FUTURE_DATE, timeSlot: '0930', duplicateOf: 'job-src' }))).status).toBe(400);
  });

  it('404 when the source job does not exist', async () => {
    m.getPool.mockResolvedValue({
      request: () => ({ input() { return this; }, query: async () => ({ recordset: [] }) }),
    });
    const res = await POST(postReq({ date: FUTURE_DATE, timeSlot: 'SAFEKEEPING', duplicateOf: 'nope' }));
    expect(res.status).toBe(404);
  });
});

describe('GET /api/detailing — board counting rules', () => {
  /** Pool that answers by query text, so the test doesn't depend on query order. */
  function routingPool(calls: string[], answer: (q: string) => unknown[]) {
    return {
      request: vi.fn(() => {
        const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
          input: vi.fn(() => c),
          query: vi.fn(async (text: string) => {
            calls.push(text);
            return { recordset: answer(text) };
          }),
        };
        return c;
      }),
    };
  }

  beforeEach(() => {
    m.getUserFromRequest.mockResolvedValue({ userId: 'u1', email: 'cce@x', roles: ['cce'] });
  });

  it('day total excludes cancelled jobs and slotBooked counts every non-cancelled job per lane', async () => {
    const calls: string[] = [];
    const pool = routingPool(calls, (q) => {
      if (q.includes('COUNT(DISTINCT job_pic)')) return [{ total: 6, picCount: 2, completed: 1, cancelled: 3 }];
      if (q.includes('GROUP BY time_slot, status')) {
        return [
          { time_slot: '0930', status: 'PENDING', cnt: 2 },
          { time_slot: '0930', status: 'COMPLETED', cnt: 1 },
          { time_slot: '0930', status: 'CANCELLED', cnt: 3 },
          { time_slot: '1330', status: 'READY_RETURN', cnt: 1 },
        ];
      }
      return [];
    });
    m.getReadPool.mockResolvedValue(pool);
    m.getPool.mockResolvedValue(pool);
    const res = await GET(new NextRequest('http://localhost/api/detailing?date=2026-08-12'));
    expect(res.status).toBe(200);
    const body = await res.json();
    const summarySql = calls.find((q) => q.includes('COUNT(DISTINCT job_pic)'))!;
    // total must not count CANCELLED rows (calendar + capacity rule)
    expect(summarySql).toMatch(/SUM\(CASE WHEN status IS NULL OR status <> 'CANCELLED' THEN 1 ELSE 0 END\) AS total/);
    expect(body.data.summary.total).toBe(6);
    expect(body.data.summary.cancelled).toBe(3);
    expect(body.data.slotBooked).toEqual({ '0930': 3, '1330': 1 });
  });

  it('cancelled rows carry the canceller\'s display name and the job PIC, keeping cancelledBy', async () => {
    const calls: string[] = [];
    const pool = routingPool(calls, (q) => {
      if (q.includes("j.status = 'CANCELLED'")) {
        return [
          { id: 'C1', vehicle_number: 'SNC1A', job_pic: 'Ann', cancelled_by: 'bob@x.com', cancelled_by_name: 'Bob Tan', cancelled_at: '2026-08-12T02:00:00Z' },
          { id: 'C2', vehicle_number: 'SNC2B', job_pic: null, cancelled_by: 'Old Name', cancelled_by_name: null, cancelled_at: null, updated_at: '2026-08-11T02:00:00Z' },
        ];
      }
      return [];
    });
    m.getReadPool.mockResolvedValue(pool);
    m.getPool.mockResolvedValue(pool);
    const body = await (await GET(new NextRequest('http://localhost/api/detailing?date=2026-08-12'))).json();
    const cancelledSql = calls.find((q) => q.includes("j.status = 'CANCELLED'"))!;
    expect(cancelledSql).toMatch(/FROM users u/);
    expect(body.data.cancelled[0]).toMatchObject({ id: 'C1', cancelledBy: 'bob@x.com', cancelledByName: 'Bob Tan', jobPic: 'Ann' });
    expect(body.data.cancelled[1]).toMatchObject({ cancelledBy: 'Old Name', cancelledByName: 'Old Name', jobPic: null });
  });
});

describe('PATCH /api/detailing — slot run order on move', () => {
  /** Pool recording every query; every query answers with an empty recordset. */
  function recordingPool() {
    const sent: { q: string; inputs: Record<string, unknown> }[] = [];
    return {
      sent,
      request: () => {
        const inputs: Record<string, unknown> = {};
        const c: Record<string, unknown> = {};
        c.input = (k: string, _t: unknown, v: unknown) => { inputs[k] = v; return c; };
        c.query = async (q: string) => { sent.push({ q, inputs }); return { recordset: [] }; };
        return c;
      },
    };
  }
  const jobUpdate = (sent: { q: string; inputs: Record<string, unknown> }[]) =>
    sent.find((c) => c.q.startsWith('UPDATE fc_detailing_jobs SET'));

  beforeEach(() => {
    m.sgMinutesOfDay.mockReturnValue(6 * 60); // before every cutoff
    m.logPatchAudit.mockResolvedValue(undefined);
    m.filterEditableFields.mockImplementation(async (_r, _m, raw) => ({ allowed: { ...raw }, denied: [] }));
  });

  it('appends a job moved into another slot at the end of that slot', async () => {
    const pool = recordingPool();
    m.getPool.mockResolvedValue(pool);
    const res = await PATCH(patchReq({ id: 'job-1', timeSlot: '1130', jobDate: FUTURE_DATE }));
    expect(res.status).toBe(200);
    const update = jobUpdate(pool.sent)!;
    const slotParam = Object.entries(update.inputs).find(([, v]) => v === '1130')![0];
    const dateParam = Object.entries(update.inputs).find(([, v]) => v === FUTURE_DATE)![0];
    expect(update.q).toContain('slot_order = CASE WHEN');
    expect(update.q).toContain(`o.job_date = CONVERT(date, @${dateParam}) AND o.time_slot = @${slotParam}`);
  });

  it('a date-only reschedule keeps the slot and appends on the new day', async () => {
    const pool = recordingPool();
    m.getPool.mockResolvedValue(pool);
    await PATCH(patchReq({ id: 'job-1', jobDate: FUTURE_DATE }));
    expect(jobUpdate(pool.sent)!.q).toContain('o.time_slot = fc_detailing_jobs.time_slot');
  });

  it('leaves slot_order alone on edits that do not move the job', async () => {
    const pool = recordingPool();
    m.getPool.mockResolvedValue(pool);
    await PATCH(patchReq({ id: 'job-1', remarks: 'call first' }));
    expect(jobUpdate(pool.sent)!.q).not.toContain('slot_order');
  });

  it('a job moved into another lane (e.g. the Wait List) drops its section run order', async () => {
    const pool = recordingPool();
    m.getPool.mockResolvedValue(pool);
    await PATCH(patchReq({ id: 'job-1', timeSlot: 'WAITLIST' }));
    const update = jobUpdate(pool.sent)!;
    const slotParam = Object.entries(update.inputs).find(([, v]) => v === 'WAITLIST')![0];
    expect(update.q).toContain('lane_rank = CASE WHEN');
    expect(update.q).toContain(`ISNULL(@${slotParam}, '')`);
    expect(update.q).toContain('THEN fc_detailing_jobs.lane_rank ELSE NULL END');
  });

  it('entering Ready to return compares the section by status', async () => {
    const pool = recordingPool();
    m.getPool.mockResolvedValue(pool);
    await PATCH(patchReq({ id: 'job-1', status: 'READY_RETURN' }));
    const update = jobUpdate(pool.sent)!;
    const statusParam = Object.entries(update.inputs).find(([, v]) => v === 'READY_RETURN')![0];
    expect(update.q).toContain(`UPPER(ISNULL(@${statusParam}, '')) IN ('READY_RETURN', 'COMPLETED') THEN 'RTR'`);
  });

  it('leaves lane_rank alone on edits that cannot change the section, and when the column is missing', async () => {
    const pool = recordingPool();
    m.getPool.mockResolvedValue(pool);
    await PATCH(patchReq({ id: 'job-1', remarks: 'call first' }));
    expect(jobUpdate(pool.sent)!.q).not.toContain('lane_rank');

    m.ensureLaneRankColumn.mockResolvedValueOnce(false);
    const pool2 = recordingPool();
    m.getPool.mockResolvedValue(pool2);
    const res = await PATCH(patchReq({ id: 'job-1', timeSlot: 'TEST_DRIVE' }));
    expect(res.status).toBe(200);
    expect(jobUpdate(pool2.sent)!.q).not.toContain('lane_rank');
  });

  it('GET orders each slot by slot_order with a stable tiebreak', async () => {
    const pool = recordingPool();
    m.getReadPool.mockResolvedValue(pool);
    await GET(new NextRequest(`http://localhost/api/detailing?date=${FUTURE_DATE}`));
    expect(pool.sent[0].q).toMatch(/j\.slot_order, j\.created_at, j\.id\s*$/);
  });
});

describe('PATCH /api/detailing — Depart stamp survives a planner edit', () => {
  beforeEach(() => {
    m.canEditField.mockResolvedValue(true);
    m.logPatchAudit.mockResolvedValue(undefined);
    m.filterEditableFields.mockImplementation(async (_r, _m, raw) => ({ allowed: { ...raw }, denied: [] }));
  });

  it('keeps the stored departedAt / departedBy / departReportedAt back with the pairs', async () => {
    const written: unknown[] = [];
    const pairs = [{
      seq: 1, workshop: 'GBS', scope: 'Servicing', ccr: 'Ahmad', ccrEmail: 'ahmad@x.com',
      departedAt: '2026-10-14T00:12:00.000Z', departedBy: 'Ahmad',
      departReportedAt: '2026-10-14T00:05:00.000Z',
    }];
    const gateRow = { workshop_scopes: JSON.stringify(pairs), replacement_decision: 'NONE', replacement_vehicle: null, status: 'IN_PROGRESS' };
    m.getPool.mockResolvedValue({
      request: vi.fn(() => {
        const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
          input: vi.fn((_n: string, _t: unknown, v: unknown) => { written.push(v); return c; }),
          query: vi.fn(async () => ({ recordset: [gateRow] })),
        };
        return c;
      }),
    });
    const res = await PATCH(patchReq({ id: 'job-1', workshopScopes: JSON.stringify(pairs) }));
    expect(res.status).toBe(200);
    const json = String(written.find((v) => typeof v === 'string' && v.includes('"departedAt"')));
    expect(json).toContain('"departedAt":"2026-10-14T00:12:00.000Z"');
    expect(json).toContain('"departedBy":"Ahmad"');
    expect(json).toContain('"departReportedAt":"2026-10-14T00:05:00.000Z"');
  });
});

describe('Early Job auto-tag hooks', () => {
  beforeEach(() => {
    m.canEditField.mockResolvedValue(true);
    m.logPatchAudit.mockResolvedValue(undefined);
    m.filterEditableFields.mockImplementation(async (_r, _m, raw) => ({ allowed: { ...raw }, denied: [] }));
  });

  it('runs after a job is created', async () => {
    m.getPool.mockResolvedValue(makePool([[], [{ cnt: 0 }], [{ next_order: 1 }], []]));
    const res = await POST(postReq({ date: FUTURE_DATE, timeSlot: '0930', vehicleNumber: 'SBA1234X', jobTime: '08:45' }));
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(m.autoTagAfterSave).toHaveBeenCalledWith(data.id, { userId: 1, email: 'u@x.com' });
  });

  it('runs when Job Time, date, slot or status changes', async () => {
    m.getPool.mockResolvedValue(makePool([[]]));
    expect((await PATCH(patchReq({ id: 'job-1', jobTime: '08:45' }))).status).toBe(200);
    expect(m.autoTagAfterSave).toHaveBeenCalledWith('job-1', { userId: 1, email: 'u@x.com' });
  });

  it('skips unrelated edits', async () => {
    m.getPool.mockResolvedValue(makePool([[]]));
    await PATCH(patchReq({ id: 'job-1', remarks: 'call first' }));
    expect(m.autoTagAfterSave).not.toHaveBeenCalled();
  });

  it('runs after a cancel so the job loses its tag (R6)', async () => {
    m.getPool.mockResolvedValue(makePool([[{ rows: 1 }]]));
    const res = await DELETE(new NextRequest('http://localhost/api/detailing', {
      method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'job-1' }),
    }));
    expect(res.status).toBe(200);
    expect(m.autoTagAfterSave).toHaveBeenCalledWith('job-1', { userId: 1, email: 'u@x.com' });
  });
});

describe('PATCH /api/detailing — the Depart stamp is server-owned', () => {
  const STAMP = { departedAt: '2026-10-14T00:10:00.000Z', departedBy: 'Ravi Kumar', departReportedAt: '2026-10-14T00:05:00.000Z' };
  const PAIR = { seq: 1, workshop: 'Ubi', scope: 'Polish', ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com' };

  /** Pool: first query answers the gate SELECT; every bound value is recorded. */
  function recordingPool(storedScopes: string) {
    const values: unknown[] = [];
    let first = true;
    const pool = {
      request: vi.fn(() => {
        const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
          input: vi.fn((_n: string, _t: unknown, v: unknown) => { values.push(v); return c; }),
          query: vi.fn(async () => {
            if (first) { first = false; return { recordset: [{ workshop_scopes: storedScopes, replacement_decision: 'NONE', replacement_vehicle: null, status: 'IN_PROGRESS' }] }; }
            return { recordset: [] };
          }),
        };
        return c;
      }),
    };
    return { pool, values };
  }
  const savedScopes = (values: unknown[]) =>
    JSON.parse(String(values.find((v) => typeof v === 'string' && v.startsWith('[{')))) as Record<string, unknown>[];

  beforeEach(() => {
    m.canEditField.mockResolvedValue(true);
    m.logPatchAudit.mockResolvedValue(undefined);
    m.filterEditableFields.mockImplementation(async (_r, _m, raw) => ({ allowed: { ...raw }, denied: [] }));
  });

  it('keeps the stored stamp and ignores a client-forged one', async () => {
    const { pool, values } = recordingPool(JSON.stringify([{ ...PAIR, ...STAMP }]));
    m.getPool.mockResolvedValue(pool);
    const forged = { ...PAIR, scope: 'Polish+Wax', departedAt: '2026-10-14T00:01:00.000Z', departedBy: 'me', departReportedAt: '2026-10-14T00:00:00.000Z' };
    expect((await PATCH(patchReq({ id: 'job-1', workshopScopes: JSON.stringify([forged]) }))).status).toBe(200);
    expect(savedScopes(values)[0]).toMatchObject({ scope: 'Polish+Wax', ...STAMP });
  });

  it('restores a stamp the client dropped, and adds none to a new pair', async () => {
    const { pool, values } = recordingPool(JSON.stringify([{ ...PAIR, ...STAMP }]));
    m.getPool.mockResolvedValue(pool);
    const edit = [{ ...PAIR }, { seq: 2, workshop: 'Ubi', scope: 'New', departedAt: '2026-10-14T00:01:00.000Z' }];
    await PATCH(patchReq({ id: 'job-1', workshopScopes: JSON.stringify(edit) }));
    const saved = savedScopes(values);
    expect(saved[0]).toMatchObject(STAMP);
    expect(saved[1]).not.toHaveProperty('departedAt');
  });
});

describe('VAPT plain-text field validation', () => {
  it.each(['address', 'jobPic'])('rejects stored markup in POST %s before writes', async (field) => {
    const res = await POST(postReq({ date: FUTURE_DATE, timeSlot: '0930', vehicleNumber: 'SBA8888X', [field]: '<img src=x onerror=alert(1)>' }));
    expect(res.status).toBe(400);
  });
});

it('rejects invalid agreements and server-owned agreement fields', async () => {
  expect((await POST(postReq({ date: FUTURE_DATE, timeSlot: '0930', agreementNo: 'bad!' }))).status).toBe(400);
  expect((await PATCH(patchReq({ id: 'j', agreementSource: 'MAXIMO' }))).status).toBe(400);
});

it('writes normalized manual agreements while Maximo is unset', async () => {
  const pool = makePool([[{ next_order: 1 }], []]);
  m.getPool.mockResolvedValue(pool);
  const res = await POST(postReq({ date: FUTURE_DATE, timeSlot: 'WAITLIST', agreementNo: ' ab-1 ' }));
  expect(res.status).toBe(201);
  const inputs = pool.request.mock.results.flatMap(r => r.value.input.mock.calls.map((c: unknown[]) => c[2]));
  expect(inputs).toEqual(expect.arrayContaining(['AB-1', 'MANUAL']));
});

it('checks field permissions and audits the actual normalized change on PATCH', async () => {
  m.filterEditableFields.mockResolvedValueOnce({ allowed: {}, denied: ['agreementNo'] })
    .mockResolvedValueOnce({ allowed: { agreementNo: ' n ' }, denied: [] });
  m.getReadPool.mockResolvedValue(makePool([[{ id: 'j', vehicle_number: 'S1', agreement_no: 'M', agreement_source: 'MANUAL' }]]));
  m.getPool.mockResolvedValue(makePool());
  m.logPatchAudit.mockResolvedValue(undefined);
  const request = () => patchReq({ id: 'j', agreementNo: ' n ' });
  expect((await PATCH(request())).status).toBe(403);
  expect((await PATCH(request())).status).toBe(200);
  expect(m.pushJobUpdated).toHaveBeenCalledWith({ id: 'j' });
  expect(propagate).toHaveBeenCalledWith('j', 'M', 'N');
  expect(m.logPatchAudit.mock.calls[0][4]).toEqual({ agreementNo: 'N' });
});

const ready = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/server/detailing/agreementColumns', () => ({ agreementColumnsReady: ready }));

const propagate = vi.hoisted(() => vi.fn());
vi.mock('@/server/vehicleVoucherForms/jobAgreement', () => ({ propagateAgreementToDraftVouchers: propagate }));
