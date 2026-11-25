import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ listReadings: vi.fn() }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})), getPool: vi.fn(), sql: {} }));
vi.mock('@/server/vehicleReadings/store', () => ({ listReadings: m.listReadings }));

import { jobDashboardPhotosFor, REPLACEMENT_DASHBOARD_CAPTION } from './issue';

const reading = (over: Record<string, unknown>) => ({
  role: 'REPLACEMENT', checkpoint: 'START', visitSeq: 1, vehicleNo: 'SMD6240J', odometer: 175000,
  energy: 'FUEL', fuelEighths: 8, batteryPct: null, photoTakenAt: null, photoUrl: '/uploads/dash.jpg',
  capturedBy: 'Effendy', capturedAt: '2026-11-25T02:13:00.000Z', ...over,
});

beforeEach(() => vi.clearAllMocks());

describe('jobDashboardPhotosFor', () => {
  it('takes the replacement’s Start dashboard photo, captioned for the voucher', async () => {
    m.listReadings.mockResolvedValueOnce([
      reading({ role: 'USER', photoUrl: '/uploads/customer.jpg' }),
      reading({}),
      reading({ checkpoint: 'RETURN', photoUrl: '/uploads/return.jpg' }),
      reading({ checkpoint: 'HANDOVER', photoUrl: '/uploads/handover.jpg' }),
      reading({ visitSeq: 2, photoUrl: null }),
    ]);
    expect(await jobDashboardPhotosFor('job-1')).toEqual([
      { url: '/uploads/dash.jpg', caption: REPLACEMENT_DASHBOARD_CAPTION },
    ]);
    expect(REPLACEMENT_DASHBOARD_CAPTION).toBe('REPLACEMENT VEHICLE DASHBOARD');
    expect(m.listReadings).toHaveBeenCalledWith({}, 'job-1');
  });

  it('no job, or the readings cannot be read: no photo, never a failure', async () => {
    expect(await jobDashboardPhotosFor(null)).toEqual([]);
    expect(m.listReadings).not.toHaveBeenCalled();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    m.listReadings.mockRejectedValueOnce(new Error('down'));
    expect(await jobDashboardPhotosFor('job-1')).toEqual([]);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
