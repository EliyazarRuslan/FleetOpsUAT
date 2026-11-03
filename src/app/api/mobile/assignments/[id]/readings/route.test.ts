import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(), getReadPool: vi.fn(), callerJobAccess: vi.fn(), listLatestReadings: vi.fn(),
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool }));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: m.callerJobAccess }));
vi.mock('@/server/vehicleReadings/latest', () => ({ listLatestReadings: m.listLatestReadings }));

import { GET } from './route';

const params = Promise.resolve({ id: 'job-1' });
const req = (qs = '') => new NextRequest(`http://localhost/api/mobile/assignments/job-1/readings${qs}`);
const READING = { role: 'USER', checkpoint: 'START', visitSeq: 1, odometer: 100, energy: 'FUEL', fuelEighths: 4, batteryPct: null, capturedAt: '2026-10-20T00:00:00.000Z' };

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'ravi@x.com', fullName: 'Ravi Kumar' });
  m.getReadPool.mockResolvedValue({ pool: true });
  m.callerJobAccess.mockResolvedValue('OK');
  m.listLatestReadings.mockResolvedValue([READING]);
});

describe('GET readings', () => {
  it('401 without a mobile session', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    expect((await GET(req(), { params })).status).toBe(401);
  });

  it('returns the latest readings for the whole job', async () => {
    const res = await GET(req(), { params });
    expect(res.status).toBe(200);
    expect((await res.json()).data.readings).toEqual([READING]);
    expect(m.listLatestReadings).toHaveBeenCalledWith({ pool: true }, 'job-1', null);
  });

  it('narrows to a visit', async () => {
    await GET(req('?visitSeq=2'), { params });
    expect(m.listLatestReadings).toHaveBeenCalledWith({ pool: true }, 'job-1', 2);
  });

  it('400 on a bad visitSeq', async () => {
    expect((await GET(req('?visitSeq=abc'), { params })).status).toBe(400);
    expect((await GET(req('?visitSeq=0'), { params })).status).toBe(400);
    expect(m.listLatestReadings).not.toHaveBeenCalled();
  });

  it.each(['NOT_FOUND', 'NOT_ASSIGNED'])('404 when %s', async (access) => {
    m.callerJobAccess.mockResolvedValue(access);
    expect((await GET(req(), { params })).status).toBe(404);
    expect(m.listLatestReadings).not.toHaveBeenCalled();
  });

  it('500 and logs on a DB failure', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.listLatestReadings.mockRejectedValue(new Error('boom'));
    expect((await GET(req(), { params })).status).toBe(500);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
