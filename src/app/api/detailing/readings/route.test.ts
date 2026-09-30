import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ getUserFromRequest: vi.fn(), canViewModule: vi.fn(), listReadings: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})) }));
vi.mock('@/server/fieldPermissions', () => ({ canViewModule: m.canViewModule }));
vi.mock('@/server/vehicleReadings/store', () => ({ listReadings: m.listReadings }));

import { GET } from './route';

const req = (q = '?id=job-1') => new NextRequest(`http://localhost/api/detailing/readings${q}`);

beforeEach(() => {
  vi.clearAllMocks();
  m.getUserFromRequest.mockResolvedValue({ userId: 1, email: 'cce@x.com', role: 'cce' });
  m.canViewModule.mockResolvedValue(true);
  m.listReadings.mockResolvedValue([{ role: 'USER', checkpoint: 'START', odometer: 81204 }]);
});

describe('GET /api/detailing/readings', () => {
  it('returns the job readings', async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect((await res.json()).data[0]).toMatchObject({ role: 'USER', odometer: 81204 });
    expect(m.listReadings).toHaveBeenCalledWith({}, 'job-1');
  });
  it('401 / 403 / 400 guards', async () => {
    m.getUserFromRequest.mockResolvedValueOnce(null);
    expect((await GET(req())).status).toBe(401);
    m.canViewModule.mockResolvedValueOnce(false);
    expect((await GET(req())).status).toBe(403);
    expect((await GET(req(''))).status).toBe(400);
  });
});
