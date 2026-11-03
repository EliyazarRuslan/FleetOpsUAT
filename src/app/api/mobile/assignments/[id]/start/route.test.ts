import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getPool: vi.fn(),
  callerMayStartRecoveryJob: vi.fn(),
  pushRunnerUpdate: vi.fn(),
  saveReading: vi.fn(),
  markLateOnStart: vi.fn(async () => {}),
}));

vi.mock('@/server/claims/earlyJobStart', () => ({ markLateOnStart: m.markLateOnStart }));
vi.mock('@/server/vehicleReadings/store', () => ({ saveReading: m.saveReading }));

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  getReadPool: m.getPool,
  sql: {
    NVarChar: Object.assign((n: number) => `NVarChar(${n})`, { MAX: 'MAX' }),
    VarChar: (n: number) => `VarChar(${n})`,
    Int: 'Int',
  },
}));
vi.mock('@/server/events', () => ({ pushRunnerUpdate: m.pushRunnerUpdate }));
vi.mock('@/server/recoveries/recoveryStartGate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/recoveries/recoveryStartGate')>();
  return { ...actual, callerMayStartRecoveryJob: m.callerMayStartRecoveryJob };
});

import { POST } from './route';

interface Call { sql: string; inputs: Record<string, unknown> }

/** Pool answering each query from `rows` in order and recording SQL + inputs. */
function makePool(rows: unknown[][]) {
  const calls: Call[] = [];
  let i = 0;
  const pool = {
    request: vi.fn(() => {
      const inputs: Record<string, unknown> = {};
      const c: Record<string, unknown> = {};
      c.input = vi.fn((name: string, _t: unknown, v: unknown) => { inputs[name] = v; return c; });
      c.query = vi.fn(async (q: string) => {
        calls.push({ sql: q, inputs });
        return { recordset: rows[i++] ?? [], rowsAffected: [1] };
      });
      return c;
    }),
  };
  return { pool, calls };
}

const JOB = {
  replacement_decision: 'NONE',
  replacement_vehicle: null,
  workshop_scopes: null,
  time_slot: '0930',
  last_servicing_mileage: '79,858',
  vehicle_number: 'GBN2441A',
  replacement_last_servicing_mileage: null,
};

function poolFor(job: Record<string, unknown> = JOB) {
  return makePool([
    [job],
    [{ full_name: 'Ravi Kumar' }],
    [{ date_of_actual_detail: '2026-09-29', job_time: '09:41', workshop_scopes: null }],
    [], // runner token lookup — none
  ]);
}

function startReq(body?: unknown) {
  return new NextRequest('http://localhost/api/mobile/assignments/job-1/start', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const params = Promise.resolve({ id: 'job-1' });
const updateCall = (calls: Call[]) => calls.find((c) => /UPDATE fc_detailing_jobs\s+SET attended_by/.test(c.sql));

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'ravi@goldbellcorp.com', fullName: 'Ravi Kumar' });
  m.callerMayStartRecoveryJob.mockResolvedValue({ isRecoveryLane: false, allowed: true });
  m.saveReading.mockResolvedValue('SAVED');
});

describe('POST /api/mobile/assignments/[id]/start — current mileage', () => {
  it('stores a reading at or above the last servicing mileage', async () => {
    const { pool, calls } = poolFor();
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ currentMileage: 81204 }), { params });
    expect(res.status).toBe(200);
    expect((await res.json()).data.currentMileage).toBe(81204);
    const upd = updateCall(calls);
    expect(upd?.sql).toMatch(/current_mileage\s*=/);
    expect(upd?.inputs.currentMileage).toBe(81204);
  });

  it('400 when the reading is below the last servicing mileage', async () => {
    const { pool, calls } = poolFor();
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ currentMileage: 79000 }), { params });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('MILEAGE_BELOW_SERVICE');
    expect(body.error).toMatch(/79,858/);
    expect(updateCall(calls)).toBeUndefined();
  });

  it('400 when the reading is not a whole number in range', async () => {
    for (const bad of ['abc', -5, 12.5, 3_000_000]) {
      const { pool } = poolFor();
      m.getPool.mockResolvedValue(pool);
      const res = await POST(startReq({ currentMileage: bad }), { params });
      expect(res.status).toBe(400);
    }
  });

  it('accepts any valid reading when the fleet master has no service mileage', async () => {
    const { pool } = poolFor({ ...JOB, last_servicing_mileage: '#N/A' });
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ currentMileage: 12 }), { params });
    expect(res.status).toBe(200);
  });

  it('accepts a start without a reading from a pre-mileage client (cached app / queued replay)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { pool, calls } = poolFor();
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({}), { params });
    expect(res.status).toBe(200);
    expect(updateCall(calls)?.inputs.currentMileage).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('lets a recovery-lane start through without a reading and keeps the stored one', async () => {
    const { pool, calls } = poolFor({ ...JOB, time_slot: 'BREAKDOWN' });
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq(), { params });
    expect(res.status).toBe(200);
    expect(updateCall(calls)?.inputs.currentMileage).toBeNull();
  });
});

describe('POST /api/mobile/assignments/[id]/start — dashboard reading', () => {
  const READING = { odometer: 81204, energy: 'FUEL', fuelEighths: 5, photoTakenAt: '2026-09-30T01:00:00.000Z', clientReadingId: 'rd_start_1' };

  it('stores the customer vehicle START check and uses its odometer as the mileage', async () => {
    const { pool, calls } = poolFor();
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ reading: READING }), { params });
    expect(res.status).toBe(200);
    expect(updateCall(calls)?.inputs.currentMileage).toBe(81204);
    expect(m.saveReading).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      jobId: 'job-1', role: 'USER', checkpoint: 'START', vehicleNo: 'GBN2441A', mobileUserId: 'mu-1',
      input: expect.objectContaining({ odometer: 81204, fuelEighths: 5, clientReadingId: 'rd_start_1' }),
    }));
  });

  it('400 on an incomplete check (no fuel level)', async () => {
    const { pool, calls } = poolFor();
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ reading: { ...READING, fuelEighths: undefined } }), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('READING_INVALID');
    expect(updateCall(calls)).toBeUndefined();
    expect(m.saveReading).not.toHaveBeenCalled();
  });

  it('still rejects a check below the last servicing mileage', async () => {
    const { pool } = poolFor();
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ reading: { ...READING, odometer: 70000 } }), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('MILEAGE_BELOW_SERVICE');
  });
});

describe('POST /api/mobile/assignments/[id]/start — replacement vehicle reading', () => {
  const READING = { odometer: 40100, energy: 'EV', batteryPct: 80, photoTakenAt: null, clientReadingId: 'rd_repl_1' };
  const WITH_REPL = { ...JOB, replacement_decision: null, replacement_vehicle: 'GBR1001R', replacement_last_servicing_mileage: '38,000' };

  it('stores a REPLACEMENT START check against the replacement plate and leaves the job mileage alone', async () => {
    const { pool, calls } = poolFor(WITH_REPL);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ reading: READING, readingRole: 'REPLACEMENT' }), { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.currentMileage).toBeUndefined();
    expect(updateCall(calls)?.inputs.currentMileage).toBeNull();
    expect(m.saveReading).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      role: 'REPLACEMENT', checkpoint: 'START', vehicleNo: 'GBR1001R',
      input: expect.objectContaining({ odometer: 40100, batteryPct: 80 }),
    }));
  });

  it('floors a REPLACEMENT reading at the replacement\'s last servicing mileage, not the customer\'s', async () => {
    const { pool } = poolFor(WITH_REPL);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ reading: { ...READING, odometer: 37000 }, readingRole: 'REPLACEMENT' }), { params });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('MILEAGE_BELOW_SERVICE');
    expect(body.error).toMatch(/38,000/);
  });

  it('starts WITHOUT the reading when the plate is gone (queued replay must not strand the visit)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { pool, calls } = poolFor({ ...JOB, replacement_decision: 'NEEDED' });
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ reading: READING, readingRole: 'REPLACEMENT' }), { params });
    expect(res.status).toBe(200);
    expect(updateCall(calls)?.inputs.currentMileage).toBeNull();
    expect(m.saveReading).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/replacement reading dropped/));
    error.mockRestore();
  });

  it('never writes the job mileage for a REPLACEMENT request, even if currentMileage is also sent', async () => {
    const { pool, calls } = poolFor(WITH_REPL);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ reading: READING, readingRole: 'REPLACEMENT', currentMileage: 40100 }), { params });
    expect(res.status).toBe(200);
    expect(updateCall(calls)?.inputs.currentMileage).toBeNull();
  });

  it('a REPLACEMENT role without a reading is ignored (plain start)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { pool, calls } = poolFor(WITH_REPL);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ readingRole: 'REPLACEMENT' }), { params });
    expect(res.status).toBe(200);
    expect(updateCall(calls)?.inputs.currentMileage).toBeNull();
    expect(m.saveReading).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('accepts any replacement reading when the replacement has no service record', async () => {
    const { pool } = poolFor({ ...WITH_REPL, replacement_last_servicing_mileage: null });
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ reading: { ...READING, odometer: 12 }, readingRole: 'REPLACEMENT' }), { params });
    expect(res.status).toBe(200);
  });

  it('400 on an unknown reading role', async () => {
    const { pool } = poolFor(WITH_REPL);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ reading: READING, readingRole: 'DRIVER' }), { params });
    expect(res.status).toBe(400);
  });

  it('a USER role (or none) still writes the customer mileage', async () => {
    const { pool, calls } = poolFor(WITH_REPL);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ reading: { ...READING, odometer: 81204, energy: 'FUEL', fuelEighths: 3, batteryPct: undefined }, readingRole: 'USER' }), { params });
    expect(res.status).toBe(200);
    expect(updateCall(calls)?.inputs.currentMileage).toBe(81204);
    expect(m.saveReading).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ role: 'USER', vehicleNo: 'GBN2441A' }));
  });
});

describe('POST /api/mobile/assignments/[id]/start — Early Job', () => {
  it('checks for a Start with no Depart after stamping the visit (R3)', async () => {
    const scopes = JSON.stringify([{ seq: 1, workshop: 'GBS', scope: 'Servicing', ccr: 'Ravi Kumar', ccrEmail: 'ravi@goldbellcorp.com' }]);
    const { pool } = makePool([
      [{ ...JOB, workshop_scopes: scopes }],
      [{ full_name: 'Ravi Kumar' }],
      [{ date_of_actual_detail: '2026-10-14', job_time: '08:45', workshop_scopes: scopes }],
      [], // runner token lookup — none
    ]);
    m.getPool.mockResolvedValue(pool);
    const res = await POST(startReq({ currentMileage: 81204 }), { params });
    expect(res.status).toBe(200);
    expect(m.markLateOnStart).toHaveBeenCalledWith('job-1', { id: 'mu-1', email: 'ravi@goldbellcorp.com', fullName: 'Ravi Kumar' });
  });

  it('skips the check when no visit of the caller was started', async () => {
    const { pool } = poolFor();
    m.getPool.mockResolvedValue(pool);
    await POST(startReq({ currentMileage: 81204 }), { params });
    expect(m.markLateOnStart).not.toHaveBeenCalled();
  });
});
