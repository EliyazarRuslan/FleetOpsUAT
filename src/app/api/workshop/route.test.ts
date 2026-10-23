import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return {
    AuthError,
    requireModuleView: vi.fn(),
    requireModuleAction: vi.fn(),
    vehicleFindUnique: vi.fn(),
    workshopFindFirst: vi.fn(),
    workshopCreate: vi.fn(),
    changeVehicleStatus: vi.fn(),
    logActionAudit: vi.fn(),
    workshopFindUnique: vi.fn(),
    workshopUpdate: vi.fn(),
    completeAccidentRepairForJob: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), sql: {} }));
vi.mock('@/server/accessControl', () => ({
  requireModuleView: m.requireModuleView,
  requireModuleAction: m.requireModuleAction,
}));
vi.mock('@/server/db', () => ({
  db: {
    vehicle: { findUnique: m.vehicleFindUnique },
    workshopJob: { findFirst: m.workshopFindFirst, create: m.workshopCreate, findUnique: m.workshopFindUnique, update: m.workshopUpdate },
  },
}));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: m.changeVehicleStatus }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit, logRowDiffAudit: vi.fn(async () => undefined) }));
vi.mock('@/server/accidents/statusSync', () => ({ completeAccidentRepairForJob: m.completeAccidentRepairForJob }));

import { PATCH, POST } from './route';

function postReq(body: unknown) {
  return new NextRequest('http://localhost/api/workshop', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue({ userId: 1, email: 'u@x.com', role: 'workshop' });
  m.vehicleFindUnique.mockResolvedValue({ id: 'veh-1', vehicleNumber: 'PD2784Y' });
  m.workshopFindFirst.mockResolvedValue(null);
  m.workshopCreate.mockResolvedValue({ id: 'W-NEW' });
  m.changeVehicleStatus.mockResolvedValue(undefined);
  m.logActionAudit.mockResolvedValue(undefined);
});

describe('POST /api/workshop dedupe', () => {
  it('creates a job when the vehicle has no active workshop job', async () => {
    const res = await POST(postReq({ vehicleNumber: 'PD2784Y', workshopName: 'WS-A' }));
    expect(res.status).toBe(201);
    expect(m.workshopFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { vehicleId: 'veh-1', status: { notIn: ['COMPLETED', 'CANCELLED'] } } }),
    );
    expect(m.workshopCreate).toHaveBeenCalledTimes(1);
  });

  it('409 when the same workshop differs only by case/whitespace', async () => {
    m.workshopFindFirst.mockResolvedValueOnce({ id: 'W-1', jobId: null, status: 'ONGOING', workshopName: 'WS-A' });
    const res = await POST(postReq({ vehicleNumber: 'PD2784Y', workshopName: '  ws-a ' }));
    expect(res.status).toBe(409);
    expect(m.workshopCreate).not.toHaveBeenCalled();
  });

  it('409 when the vehicle is already active at a different workshop', async () => {
    m.workshopFindFirst.mockResolvedValueOnce({ id: 'W-1', jobId: null, status: 'CHECK_IN', workshopName: 'WS-B' });
    const res = await POST(postReq({ vehicleNumber: 'PD2784Y', workshopName: 'WS-A' }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toMatch(/already has an active job at WS-B/);
    expect(m.workshopCreate).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/workshop — accident repair completion', () => {
  const patchReq = (body: unknown) => new NextRequest('http://localhost/api/workshop?id=W-1', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });

  beforeEach(() => {
    m.workshopFindUnique.mockResolvedValue({ id: 'W-1', vehicleId: 'veh-1', status: 'ONGOING', repairType: 'ACCIDENT_REPAIR', workshopName: 'WS-A', completedAt: null });
    m.workshopUpdate.mockResolvedValue({ id: 'W-1', status: 'COMPLETED' });
  });

  it('moves the repaired accident cases before answering', async () => {
    m.completeAccidentRepairForJob.mockResolvedValue(undefined);
    const res = await PATCH(patchReq({ status: 'COMPLETED' }));
    expect(res.status).toBe(200);
    expect(m.completeAccidentRepairForJob).toHaveBeenCalledWith('W-1', 'PD2784Y', { userId: 1 });
    expect((await res.json()).statusSync).toBeUndefined();
  });

  it('a failed accident sync is logged as an error and reported (statusSync: failed); the completion stands', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.completeAccidentRepairForJob.mockRejectedValue(new Error('busy'));
    const res = await PATCH(patchReq({ status: 'COMPLETED' }));
    expect(res.status).toBe(200);
    expect((await res.json()).statusSync).toBe('failed');
    expect(log).toHaveBeenCalledWith('[workshop PATCH] accident case sync failed:', expect.any(Error));
    log.mockRestore();
  });
});
