import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ listReadings: vi.fn() }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})), getPool: vi.fn(), sql: {} }));
vi.mock('@/server/vehicleReadings/store', () => ({ listReadings: m.listReadings }));

import { CUSTOMER_DASHBOARD_CAPTION, jobDashboardPhotosFor, REPLACEMENT_DASHBOARD_CAPTION } from './issue';

const reading = (over: Record<string, unknown>) => ({
  role: 'REPLACEMENT', checkpoint: 'START', visitSeq: 1, vehicleNo: 'SMD6240J', odometer: 175000,
  energy: 'FUEL', fuelEighths: 8, batteryPct: null, photoTakenAt: null, photoUrl: '/uploads/dash.jpg',
  capturedBy: 'Effendy', capturedAt: '2026-11-25T02:13:00.000Z', ...over,
});

beforeEach(() => vi.clearAllMocks());

describe('jobDashboardPhotosFor', () => {
  it('takes the customer vehicle’s dashboard photos, then the replacement’s Start one, captioned for the voucher', async () => {
    m.listReadings.mockResolvedValueOnce([
      reading({}),
      reading({ role: 'USER', checkpoint: 'COLLECTED', photoUrl: '/uploads/customer.jpg' }),
      reading({ role: 'USER', checkpoint: 'RETURN', photoUrl: '/uploads/customer-return.jpg' }),
      reading({ role: 'USER', checkpoint: 'START', photoUrl: null }),
      reading({ checkpoint: 'RETURN', photoUrl: '/uploads/return.jpg' }),
      reading({ checkpoint: 'HANDOVER', photoUrl: '/uploads/handover.jpg' }),
      reading({ visitSeq: 2, photoUrl: null }),
    ]);
    expect(await jobDashboardPhotosFor('job-1')).toEqual([
      { url: '/uploads/customer.jpg', caption: 'CUSTOMER VEHICLE DASHBOARD (COLLECTED)' },
      { url: '/uploads/customer-return.jpg', caption: 'CUSTOMER VEHICLE DASHBOARD (RETURN)' },
      { url: '/uploads/dash.jpg', caption: REPLACEMENT_DASHBOARD_CAPTION },
    ]);
    expect(REPLACEMENT_DASHBOARD_CAPTION).toBe('REPLACEMENT VEHICLE DASHBOARD');
    expect(CUSTOMER_DASHBOARD_CAPTION).toBe('CUSTOMER VEHICLE DASHBOARD');
    expect(m.listReadings).toHaveBeenCalledWith({}, 'job-1');
  });

  it('prints a photo once even when two readings share it', async () => {
    m.listReadings.mockResolvedValueOnce([
      reading({ role: 'USER', checkpoint: 'COLLECTED', photoUrl: '/uploads/same.jpg' }),
      reading({ role: 'USER', checkpoint: 'RETURN', photoUrl: '/uploads/same.jpg' }),
    ]);
    expect(await jobDashboardPhotosFor('job-1')).toEqual([
      { url: '/uploads/same.jpg', caption: 'CUSTOMER VEHICLE DASHBOARD (COLLECTED)' },
    ]);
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
