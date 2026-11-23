import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(), getPool: vi.fn(), saveReading: vi.fn(), job: vi.fn(),
  queries: [] as { sql: string; inputs: Record<string, unknown> }[],
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: { NVarChar: () => 'NVarChar', Int: 'Int' },
}));
vi.mock('@/server/vehicleReadings/store', () => ({ saveReading: m.saveReading }));

import { POST } from './route';

const params = Promise.resolve({ id: 'job-1' });
const req = (body: unknown) => new NextRequest('http://localhost/api/mobile/assignments/job-1/vehicle-reading', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const SCOPES = JSON.stringify([
  { seq: 1, workshop: 'Detailing', scope: 'Polish', ccrEmail: 'ravi@x.com', completed: true },
  { seq: 2, workshop: 'Detailing', scope: 'Interior', ccrEmail: 'ravi@x.com' },
]);
const JOB = {
  vehicle_number: 'GBN2441A', replacement_vehicle: 'GBJ5048D', workshop_scopes: SCOPES,
  veh_last_servicing_mileage: '79,858', rpl_last_servicing_mileage: '4,000', handover_km: null,
};
const READING = { odometer: 5012, energy: 'EV', batteryPct: 90, photoTakenAt: '2026-09-30T01:00:00.000Z', clientReadingId: 'rd_h1' };

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'ravi@x.com', fullName: 'Ravi Kumar' });
  m.saveReading.mockResolvedValue('SAVED');
  m.job.mockReturnValue(JOB);
  m.queries.length = 0;
  m.getPool.mockResolvedValue({
    request: () => {
      const inputs: Record<string, unknown> = {};
      return {
        input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return this; },
        query: async (q: string) => { m.queries.push({ sql: q, inputs }); return { recordset: [m.job()] }; },
      };
    },
  });
});

describe('POST vehicle-reading (replacement)', () => {
  it('stores the replacement HANDOVER check', async () => {
    const res = await POST(req({ role: 'REPLACEMENT', checkpoint: 'HANDOVER', reading: READING }), { params });
    expect(res.status).toBe(200);
    expect(m.saveReading).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      jobId: 'job-1', role: 'REPLACEMENT', checkpoint: 'HANDOVER', vehicleNo: 'GBJ5048D', capturedBy: 'Ravi Kumar',
    }));
  });

  it('400 on an incomplete check', async () => {
    const res = await POST(req({ role: 'REPLACEMENT', checkpoint: 'HANDOVER', reading: { ...READING, batteryPct: undefined } }), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('READING_INVALID');
    expect(m.saveReading).not.toHaveBeenCalled();
  });

  it('409 when the job has no replacement vehicle', async () => {
    m.job.mockReturnValue({ ...JOB, replacement_vehicle: null });
    const res = await POST(req({ role: 'REPLACEMENT', checkpoint: 'HANDOVER', reading: READING }), { params });
    expect(res.status).toBe(409);
  });

  it('rejects a return below the handover mileage', async () => {
    m.job.mockReturnValue({ ...JOB, handover_km: 5100 });
    const res = await POST(req({ role: 'REPLACEMENT', checkpoint: 'RETURN', reading: READING }), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('MILEAGE_BELOW_HANDOVER');
  });

  it("rejects a reading below the replacement's last servicing mileage", async () => {
    const res = await POST(req({ role: 'REPLACEMENT', checkpoint: 'HANDOVER', reading: { ...READING, odometer: 3000 } }), { params });
    expect((await res.json()).code).toBe('MILEAGE_BELOW_SERVICE');
  });

  it('401 without a session', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    expect((await POST(req({}), { params })).status).toBe(401);
  });
});

describe('POST vehicle-reading (customer vehicle, COLLECTED)', () => {
  const CUSTOMER = { odometer: 81204, energy: 'FUEL', fuelEighths: 5, photoTakenAt: null, clientReadingId: 'rd_c1' };
  const mileageUpdate = () => m.queries.find((q) => /UPDATE fc_detailing_jobs SET current_mileage/.test(q.sql));

  it('stores the customer COLLECTED check on the current visit and sets the job mileage', async () => {
    const res = await POST(req({ role: 'USER', checkpoint: 'COLLECTED', reading: CUSTOMER }), { params });
    expect(res.status).toBe(200);
    expect(m.saveReading).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      role: 'USER', checkpoint: 'COLLECTED', vehicleNo: 'GBN2441A', visitSeq: 2, capturedBy: 'Ravi Kumar',
    }));
    expect(mileageUpdate()?.inputs).toMatchObject({ km: 81204, by: 'Ravi Kumar', id: 'job-1' });
  });

  it('lands a replayed reading on the visit it was taken for, even after that pair completed', async () => {
    const res = await POST(req({ role: 'USER', checkpoint: 'COLLECTED', reading: CUSTOMER, visitSeq: 1 }), { params });
    expect(res.status).toBe(200);
    expect(m.saveReading).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ visitSeq: 1 }));
  });

  it("ignores a visitSeq that is not one of the caller's pairs and falls back to the open one", async () => {
    await POST(req({ role: 'USER', checkpoint: 'COLLECTED', reading: CUSTOMER, visitSeq: 9 }), { params });
    expect(m.saveReading).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ visitSeq: 2 }));
  });

  it('saves with a null visit on a legacy job without pairs', async () => {
    // No pairs: the caller is on the job because their Start stamped attended_by.
    m.job.mockReturnValue({ ...JOB, workshop_scopes: null, attended_by: 'Ravi Kumar' });
    const res = await POST(req({ role: 'USER', checkpoint: 'COLLECTED', reading: CUSTOMER }), { params });
    expect(res.status).toBe(200);
    expect(m.saveReading).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ visitSeq: null }));
  });

  it("floors at the CUSTOMER vehicle's last servicing mileage", async () => {
    const res = await POST(req({ role: 'USER', checkpoint: 'COLLECTED', reading: { ...CUSTOMER, odometer: 70000 } }), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/79,858/);
    expect(m.saveReading).not.toHaveBeenCalled();
  });

  it('does not touch the job mileage on a replayed duplicate', async () => {
    m.saveReading.mockResolvedValue('DUPLICATE');
    const res = await POST(req({ role: 'USER', checkpoint: 'COLLECTED', reading: CUSTOMER }), { params });
    expect((await res.json()).data.deduped).toBe(true);
    expect(mileageUpdate()).toBeUndefined();
  });

  it('works without a replacement plate (customer vehicle only)', async () => {
    m.job.mockReturnValue({ ...JOB, replacement_vehicle: null });
    const res = await POST(req({ role: 'USER', checkpoint: 'COLLECTED', reading: CUSTOMER }), { params });
    expect(res.status).toBe(200);
  });

  it('stores the customer RETURN check (the hand-back) on the visit and sets the job mileage', async () => {
    const res = await POST(req({ role: 'USER', checkpoint: 'RETURN', reading: CUSTOMER, visitSeq: 2 }), { params });
    expect(res.status).toBe(200);
    expect(m.saveReading).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      role: 'USER', checkpoint: 'RETURN', vehicleNo: 'GBN2441A', visitSeq: 2, capturedBy: 'Ravi Kumar',
    }));
    expect(mileageUpdate()?.inputs).toMatchObject({ km: 81204, by: 'Ravi Kumar', id: 'job-1' });
  });

  it("floors the RETURN check at the customer vehicle's last servicing mileage too", async () => {
    const res = await POST(req({ role: 'USER', checkpoint: 'RETURN', reading: { ...CUSTOMER, odometer: 70000 } }), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('MILEAGE_BELOW_SERVICE');
    expect(m.saveReading).not.toHaveBeenCalled();
  });

  it('400 on USER with a replacement checkpoint', async () => {
    const res = await POST(req({ role: 'USER', checkpoint: 'HANDOVER', reading: CUSTOMER }), { params });
    expect(res.status).toBe(400);
  });
});

describe('POST vehicle-reading (job ownership)', () => {
  const UNASSIGNED = {
    ...JOB,
    workshop_scopes: JSON.stringify([{ seq: 1, workshop: 'Detailing', scope: 'Polish', ccrEmail: 'tan@x.com' }]),
    pick_up_by: 'Tan', attended_by: 'Tan', completed_by: null, caller_dispatched: 0,
  };
  const COLLECTED = { role: 'USER', checkpoint: 'COLLECTED', visitSeq: 1, reading: { odometer: 81204, energy: 'FUEL', fuelEighths: 5, photoTakenAt: null, clientReadingId: 'rd_c9' } };
  const HANDOVER = { role: 'REPLACEMENT', checkpoint: 'HANDOVER', reading: READING };

  it.each([['USER', COLLECTED], ['REPLACEMENT', HANDOVER]])('404 and no write for an unassigned CCR (%s)', async (_r, body) => {
    m.job.mockReturnValue(UNASSIGNED);
    const res = await POST(req(body), { params });
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Job not found');
    expect(m.saveReading).not.toHaveBeenCalled();
    expect(m.queries.some((q) => q.sql.includes('UPDATE'))).toBe(false);
  });

  it('binds the caller for the dispatch check in the single job query', async () => {
    await POST(req(HANDOVER), { params });
    expect(m.queries[0].inputs.jobAccessMe).toBe('mu-1');
    expect(m.queries[0].sql).toContain('fc_mobile_dispatches');
  });

  const assigned: [string, Record<string, unknown>][] = [
    ['pair email', { workshop_scopes: JSON.stringify([{ seq: 1, workshop: 'D', ccrEmail: 'RAVI@x.com' }]) }],
    ['legacy pair name', { workshop_scopes: JSON.stringify([{ seq: 1, workshop: 'D', ccr: 'ravi kumar' }]) }],
    ['pick up by', { pick_up_by: 'Ravi Kumar' }],
    ['attended by', { attended_by: 'Ravi Kumar' }],
    ['dispatch, no pair attributed', { workshop_scopes: JSON.stringify([{ seq: 1, workshop: 'D' }]), caller_dispatched: 1 }],
  ];
  it.each(assigned.flatMap(([label, over]) => [[label, 'USER', over, COLLECTED], [label, 'REPLACEMENT', over, HANDOVER]] as const))(
    'allows %s (%s)',
    async (_label, _role, over, body) => {
      m.job.mockReturnValue({ ...UNASSIGNED, workshop_scopes: null, pick_up_by: null, attended_by: null, ...over });
      const res = await POST(req(body), { params });
      expect(res.status).toBe(200);
      expect(m.saveReading).toHaveBeenCalledTimes(1);
    },
  );

  it('a dispatch alone does not override a pair attributed to someone else', async () => {
    m.job.mockReturnValue({ ...UNASSIGNED, caller_dispatched: 1, pick_up_by: null, attended_by: null });
    expect((await POST(req(HANDOVER), { params })).status).toBe(404);
  });

  it('admins may write on any job', async () => {
    m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-9', email: 'boss@x.com', fullName: 'Boss', role: 'super_admin' });
    m.job.mockReturnValue(UNASSIGNED);
    expect((await POST(req(HANDOVER), { params })).status).toBe(200);
  });
});
