import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  findFirst: vi.fn(),
  create: vi.fn(),
  listingRows: [] as Array<Record<string, string | null>>,
  query: vi.fn(),
}));

vi.mock('@/server/db', () => ({
  db: { vehicle: { findFirst: m.findFirst, create: m.create } },
}));
vi.mock('@/lib/db', () => ({
  getReadPool: vi.fn(async () => ({
    request: () => {
      const req = { input: () => req, query: m.query };
      return req;
    },
  })),
  sql: { NVarChar: () => 'NVarChar' },
}));

import { ensureVehicleId, findOrCreateListedVehicleId } from './vehicleMaster';

const LISTED = {
  vehicle_no: ' GBN3713J ',
  model: ' CITROEN E-BERLINGO ',
  vehicle_type: 'VAN',
  customer_name: 'ACME PTE LTD',
  cce_customer: 'RICKTENGLJ',
  backup_cce: null,
};

beforeEach(() => {
  m.findFirst.mockReset();
  m.create.mockReset();
  m.query.mockReset();
});

describe('findOrCreateListedVehicleId', () => {
  it('returns the existing vehicles row without touching the fleet listing', async () => {
    m.findFirst.mockResolvedValueOnce({ id: 'veh-1' });
    await expect(findOrCreateListedVehicleId('SBA1234A')).resolves.toBe('veh-1');
    expect(m.query).not.toHaveBeenCalled();
    expect(m.create).not.toHaveBeenCalled();
  });

  it('creates the vehicles row from fc_fleet_listing when only the listing has the plate', async () => {
    m.findFirst.mockResolvedValueOnce(null);
    m.query.mockResolvedValueOnce({ recordset: [LISTED] });
    m.create.mockResolvedValueOnce({ id: 'veh-new' });

    await expect(findOrCreateListedVehicleId('GBN3713J')).resolves.toBe('veh-new');
    expect(m.create).toHaveBeenCalledWith({
      data: {
        vehicleNumber: 'GBN3713J',
        model: 'CITROEN E-BERLINGO',
        vehicleType: 'VAN',
        customerName: 'ACME PTE LTD',
        cceOwner: 'RICKTENGLJ',
        backupOwner: null,
        fleetSource: 'fleet_listing',
      },
      select: { id: true },
    });
  });

  it('matches the listing whatever the spacing or case, and creates under the listing spelling', async () => {
    m.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    m.query.mockResolvedValueOnce({ recordset: [LISTED] });
    m.create.mockResolvedValueOnce({ id: 'veh-new' });

    await expect(findOrCreateListedVehicleId('gbn 3713j')).resolves.toBe('veh-new');
    expect(m.create.mock.calls[0][0].data.vehicleNumber).toBe('GBN3713J');
  });

  it('reuses the vehicles row stored under the listing spelling', async () => {
    m.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'veh-listing' });
    m.query.mockResolvedValueOnce({ recordset: [LISTED] });
    await expect(findOrCreateListedVehicleId('gbn 3713j')).resolves.toBe('veh-listing');
    expect(m.create).not.toHaveBeenCalled();
  });

  it('returns null when the plate is in neither master, and creates nothing', async () => {
    m.findFirst.mockResolvedValueOnce(null);
    m.query.mockResolvedValueOnce({ recordset: [] });
    await expect(findOrCreateListedVehicleId('ZZZ9999Z')).resolves.toBeNull();
    expect(m.create).not.toHaveBeenCalled();
  });

  it('adopts the row a concurrent request created first (unique conflict)', async () => {
    m.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'veh-race' });
    m.query.mockResolvedValueOnce({ recordset: [LISTED] });
    m.create.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }));
    await expect(findOrCreateListedVehicleId('GBN3713J')).resolves.toBe('veh-race');
  });

  it('rethrows any other create failure', async () => {
    m.findFirst.mockResolvedValueOnce(null);
    m.query.mockResolvedValueOnce({ recordset: [LISTED] });
    m.create.mockRejectedValueOnce(new Error('db down'));
    await expect(findOrCreateListedVehicleId('GBN3713J')).rejects.toThrow('db down');
  });
});

describe('ensureVehicleId', () => {
  it('still creates a row from the job model when the listing lacks the plate', async () => {
    m.findFirst.mockResolvedValueOnce(null);
    m.query.mockResolvedValueOnce({ recordset: [] });
    m.create.mockResolvedValueOnce({ id: 'veh-job' });
    await expect(ensureVehicleId('SKX1A', 'Typed Model')).resolves.toBe('veh-job');
    expect(m.create.mock.calls[0][0].data).toMatchObject({
      vehicleNumber: 'SKX1A',
      model: 'Typed Model',
      fleetSource: 'breakdown_job',
    });
  });
});
