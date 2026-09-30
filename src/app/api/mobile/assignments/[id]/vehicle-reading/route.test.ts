import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ getMobileUserFromRequest: vi.fn(), getPool: vi.fn(), saveReading: vi.fn(), job: vi.fn() }));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: { NVarChar: () => 'NVarChar' },
}));
vi.mock('@/server/vehicleReadings/store', () => ({ saveReading: m.saveReading }));

import { POST } from './route';

const params = Promise.resolve({ id: 'job-1' });
const req = (body: unknown) => new NextRequest('http://localhost/api/mobile/assignments/job-1/vehicle-reading', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const READING = { odometer: 5012, energy: 'EV', batteryPct: 90, photoTakenAt: '2026-09-30T01:00:00.000Z', clientReadingId: 'rd_h1' };

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'ravi@x.com', fullName: 'Ravi Kumar' });
  m.saveReading.mockResolvedValue('SAVED');
  m.job.mockReturnValue({ replacement_vehicle: 'GBJ5048D', last_servicing_mileage: '4,000', handover_km: null });
  m.getPool.mockResolvedValue({ request: () => ({ input() { return this; }, query: async () => ({ recordset: [m.job()] }) }) });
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
    m.job.mockReturnValue({ replacement_vehicle: null, last_servicing_mileage: null, handover_km: null });
    const res = await POST(req({ role: 'REPLACEMENT', checkpoint: 'HANDOVER', reading: READING }), { params });
    expect(res.status).toBe(409);
  });

  it('rejects a return below the handover mileage', async () => {
    m.job.mockReturnValue({ replacement_vehicle: 'GBJ5048D', last_servicing_mileage: '4,000', handover_km: 5100 });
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
