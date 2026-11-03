import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  query: vi.fn(),
  vehicleFindUnique: vi.fn(),
  workshopFindFirst: vi.fn(),
  workshopCreate: vi.fn(),
  workshopUpdate: vi.fn(),
}));

vi.mock('@/lib/db', () => {
  const req = { input: () => req, query: m.query };
  return { getPool: async () => ({ request: () => req }), sql: { VarChar: () => 'varchar' } };
});
vi.mock('@/server/db', () => ({
  db: {
    vehicle: { findUnique: m.vehicleFindUnique },
    workshopJob: { findFirst: m.workshopFindFirst, create: m.workshopCreate, update: m.workshopUpdate },
  },
}));

import { syncDetailingToWorkshop } from './detailingToWorkshop';

beforeEach(() => {
  vi.clearAllMocks();
  m.query.mockResolvedValue({
    recordset: [{ id: 'D-1', vehicle_number: 'PD2784Y', send_to_workshop: ' WS-A ', remarks: null }],
  });
  m.vehicleFindUnique.mockResolvedValue({ id: 'veh-1' });
  m.workshopFindFirst.mockResolvedValue(null);
  m.workshopCreate.mockResolvedValue({ id: 'W-NEW' });
  m.workshopUpdate.mockResolvedValue({});
});

describe('syncDetailingToWorkshop', () => {
  it('creates a job when the vehicle has no active workshop job', async () => {
    await expect(syncDetailingToWorkshop('D-1')).resolves.toEqual({ action: 'create', workshopJobId: 'W-NEW' });
    expect(m.workshopFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { vehicleId: 'veh-1', status: { notIn: ['COMPLETED', 'CANCELLED'] } } }),
    );
    expect(m.workshopCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ workshopName: 'WS-A', jobId: 'D-1' }) }),
    );
  });

  it('skips when the active job is the same workshop modulo case/whitespace and already linked', async () => {
    m.workshopFindFirst.mockResolvedValueOnce({ id: 'W-1', jobId: 'D-1', status: 'ONGOING', workshopName: 'ws-a' });
    const r = await syncDetailingToWorkshop('D-1');
    expect(r).toEqual({ action: 'skip', reason: 'already tracked', workshopJobId: 'W-1' });
    expect(m.workshopCreate).not.toHaveBeenCalled();
  });

  it('re-links the active job instead of opening a second one at a different workshop', async () => {
    m.workshopFindFirst.mockResolvedValueOnce({ id: 'W-1', jobId: 'D-OLD', status: 'CHECK_IN', workshopName: 'WS-B' });
    const r = await syncDetailingToWorkshop('D-1');
    expect(r).toEqual({ action: 'update', workshopJobId: 'W-1' });
    expect(m.workshopUpdate).toHaveBeenCalledWith({ where: { id: 'W-1' }, data: { jobId: 'D-1' } });
    expect(m.workshopCreate).not.toHaveBeenCalled();
  });
});
