import { describe, it, expect, vi, beforeEach } from 'vitest';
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
  requireModuleCreate: vi.fn(),
  vehicleFindUnique: vi.fn(),
  breakdownCreate: vi.fn(),
  vehicleEventCreate: vi.fn(),
  changeVehicleStatus: vi.fn(),
  pushBreakdownNew: vi.fn(),
  getReadPool: vi.fn(),
  sendPushToUser: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({
  requireModuleCreate: m.requireModuleCreate,
}));
vi.mock('@/server/db', () => ({
  db: {
    vehicle: { findUnique: m.vehicleFindUnique },
    breakdownCase: { create: m.breakdownCreate, findMany: vi.fn() },
    vehicleEvent: { create: m.vehicleEventCreate },
  },
}));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar', Int: 'Int' },
}));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({
  changeVehicleStatus: m.changeVehicleStatus,
}));
vi.mock('@/server/events', () => ({
  pushBreakdownNew: m.pushBreakdownNew,
  pushDetailingAdded: vi.fn(),
  pushRunnerUpdate: vi.fn(),
}));
vi.mock('@/server/fcm', () => ({ sendPushToUser: m.sendPushToUser }));

import { POST } from './route';

function postReq(body: unknown) {
  return new NextRequest('http://localhost/api/breakdowns', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleCreate.mockResolvedValue({ userId: 1, email: 'u@x.com', role: 'cce' });
  m.vehicleFindUnique.mockResolvedValue({ id: 100, vehicleNumber: 'SBA1234X' });
  m.breakdownCreate.mockResolvedValue({ id: 'B-1', summary: 'engine' });
  m.vehicleEventCreate.mockResolvedValue({ id: 1 });
  m.changeVehicleStatus.mockResolvedValue(undefined);
  m.sendPushToUser.mockResolvedValue(undefined);
  m.getReadPool.mockResolvedValue({
    request: () => ({
      input: vi.fn().mockReturnThis(),
      query: vi.fn(async () => ({ recordset: [] })),
    }),
  });
});

describe('POST /api/breakdowns', () => {
  it('401 unauthenticated', async () => {
    m.requireModuleCreate.mockRejectedValueOnce(new m.AuthError('Not authenticated', 401));
    const res = await POST(postReq({ vehicleNumber: 'X', summary: 'y' }));
    expect(res.status).toBe(401);
  });

  it('400 on bad JSON body', async () => {
    const res = await POST(postReq('not-json{'));
    expect(res.status).toBe(400);
  });

  it('400 missing vehicleNumber', async () => {
    const res = await POST(postReq({ summary: 'engine' }));
    expect(res.status).toBe(400);
  });

  it('400 missing summary', async () => {
    const res = await POST(postReq({ vehicleNumber: 'SBA1234X' }));
    expect(res.status).toBe(400);
  });

  it('400 bad severity enum', async () => {
    const res = await POST(postReq({ vehicleNumber: 'SBA1234X', summary: 'x', severity: 'WHATEVER' }));
    expect(res.status).toBe(400);
  });

  it('404 when vehicle not found (no side effects)', async () => {
    m.vehicleFindUnique.mockResolvedValueOnce(null);
    const res = await POST(postReq({ vehicleNumber: 'NONE', summary: 'x' }));
    expect(res.status).toBe(404);
    expect(m.breakdownCreate).not.toHaveBeenCalled();
    expect(m.changeVehicleStatus).not.toHaveBeenCalled();
    expect(m.pushBreakdownNew).not.toHaveBeenCalled();
  });

  it('201 happy path NORMAL → urgency NON_URGENT, recoveryStatus null, side effects fire', async () => {
    const res = await POST(postReq({ vehicleNumber: 'SBA1234X', summary: 'engine' }));
    expect(res.status).toBe(201);
    expect(m.breakdownCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          urgency: 'NON_URGENT',
          recoveryStatus: null,
          status: 'OPEN',
        }),
      }),
    );
    expect(m.changeVehicleStatus).toHaveBeenCalled();
    expect(m.vehicleEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'BREAKDOWN_REPORTED' }),
      }),
    );
    expect(m.pushBreakdownNew).toHaveBeenCalledWith(
      expect.objectContaining({ vehicleNumber: 'SBA1234X', urgency: 'NON_URGENT' }),
    );
  });

  it('201 CRITICAL → urgency URGENT, recoveryStatus DISPATCHED, RECOVERY_DISPATCHED event', async () => {
    const res = await POST(
      postReq({ vehicleNumber: 'SBA1234X', summary: 'crash', severity: 'CRITICAL' }),
    );
    expect(res.status).toBe(201);
    expect(m.breakdownCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          severity: 'CRITICAL',
          urgency: 'URGENT',
          recoveryStatus: 'DISPATCHED',
        }),
      }),
    );
    expect(m.vehicleEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'RECOVERY_DISPATCHED' }),
      }),
    );
  });

  it('201 towRequired=true forces URGENT even at NORMAL severity', async () => {
    const res = await POST(
      postReq({ vehicleNumber: 'SBA1234X', summary: 'flat', towRequired: true }),
    );
    expect(res.status).toBe(201);
    expect(m.breakdownCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ urgency: 'URGENT', recoveryStatus: 'DISPATCHED' }),
      }),
    );
  });
});
