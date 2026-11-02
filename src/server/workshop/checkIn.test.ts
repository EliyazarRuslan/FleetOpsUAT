import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  findUnique: vi.fn(), queryRaw: vi.fn(), findActive: vi.fn(), create: vi.fn(), status: vi.fn(), audit: vi.fn(),
}));
vi.mock('@/server/db', () => ({
  db: { vehicle: { findUnique: m.findUnique }, workshopJob: { create: m.create }, $queryRaw: m.queryRaw },
}));
vi.mock('./findActiveWorkshopJob', () => ({ findActiveWorkshopJob: m.findActive }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: m.status }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.audit }));

import { checkInWorkshopJob } from './checkIn';

const user = { userId: 1, email: 'u@x.com', fullName: 'U' };
const input = (vehicleNumber: string) => ({ vehicleNumber, workshopName: 'WS-A', repairType: 'BODY_WORK' as const });

beforeEach(() => {
  vi.clearAllMocks();
  m.findActive.mockResolvedValue(null);
  m.create.mockResolvedValue({ id: 'W-1' });
  m.status.mockResolvedValue(undefined);
  m.audit.mockResolvedValue(undefined);
  m.queryRaw.mockResolvedValue([]);
});

describe('checkInWorkshopJob plate matching (M5 #10)', () => {
  it('an exact (already normalised) plate is looked up exactly as before — no fallback query', async () => {
    m.findUnique.mockResolvedValue({ id: 'veh-1', vehicleNumber: 'SGX1234A' });
    const out = await checkInWorkshopJob(user, input('SGX1234A'));
    expect(out.kind).toBe('CREATED');
    expect(m.findUnique).toHaveBeenCalledTimes(1);
    expect(m.findUnique).toHaveBeenCalledWith({ where: { vehicleNumber: 'SGX1234A' } });
    expect(m.queryRaw).not.toHaveBeenCalled();
  });

  it('a plate typed with spaces / lower case finds the stored vehicle (normalised on both sides)', async () => {
    m.findUnique.mockImplementation(async ({ where }: { where: { vehicleNumber?: string; id?: string } }) =>
      (where.id === 'veh-2' ? { id: 'veh-2', vehicleNumber: 'SGX 1234 A' } : null));
    m.queryRaw.mockResolvedValue([{ id: 'veh-2' }]);
    const out = await checkInWorkshopJob(user, input('sgx1234a'));
    expect(out.kind).toBe('CREATED');
    const [strings, plate] = m.queryRaw.mock.calls[0];
    expect((strings as string[]).join('?')).toContain("UPPER(REPLACE(vehicle_number, ' ', ''))");
    expect(plate).toBe('SGX1234A');
    expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ vehicleId: 'veh-2' }) }));
  });

  it('no match either way → VEHICLE_NOT_FOUND', async () => {
    m.findUnique.mockResolvedValue(null);
    expect((await checkInWorkshopJob(user, input('SGX 9999 Z'))).kind).toBe('VEHICLE_NOT_FOUND');
    expect(m.create).not.toHaveBeenCalled();
  });
});
