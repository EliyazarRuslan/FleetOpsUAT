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
  requireModuleView: vi.fn(),
  findMany: vi.fn(),
  count: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({
  requireModuleCreate: m.requireModuleCreate,
  requireModuleView: m.requireModuleView,
}));
vi.mock('@/server/db', () => ({
  db: {
    vehicle: { findUnique: m.vehicleFindUnique },
    breakdownCase: { create: m.breakdownCreate, findMany: m.findMany, count: m.count },
    mobileDispatch: { findMany: vi.fn(async () => []) },
    mobileUser: { findMany: vi.fn(async () => []) },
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

import { GET, POST } from './route';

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

describe('GET /api/breakdowns', () => {
  const row = (id: string, status: string) => ({
    id, status, sourceDetailingJobId: null, reportedAt: new Date('2026-10-01T00:00:00Z'),
    assignedToUser: null, breakdownReports: [],
  });
  const getReq = (qs = '') => new NextRequest(`http://localhost/api/breakdowns${qs}`);

  beforeEach(() => {
    m.requireModuleView.mockResolvedValue({ userId: 1, email: 'u@x.com', role: 'cce' });
    m.count.mockResolvedValue(0);
  });

  it('with includeResolved, loads every open case separately from the capped closed history and reports the true closed total', async () => {
    m.findMany
      .mockResolvedValueOnce([row('o1', 'OPEN')])
      .mockResolvedValueOnce([row('r1', 'RESOLVED'), row('x1', 'CANCELLED')]);
    m.count.mockResolvedValueOnce(250);
    const res = await GET(getReq('?includeResolved=true'));
    const body = await res.json();
    expect(body.data.map((c: { id: string }) => c.id)).toEqual(['o1', 'r1', 'x1']);
    expect(body.meta).toEqual({ closedTotal: 250, closedReturned: 2 });
    const [openArgs, closedArgs] = m.findMany.mock.calls.map((c) => c[0]);
    expect(openArgs.where).toEqual({ status: 'OPEN' });
    expect(closedArgs.where).toEqual({ status: { not: 'OPEN' } });
    expect(closedArgs.take).toBe(200);
    expect(m.count).toHaveBeenCalledWith({ where: { status: { not: 'OPEN' } } });
  });

  it('without includeResolved, returns open cases only and no meta', async () => {
    m.findMany.mockResolvedValueOnce([row('o1', 'OPEN')]);
    const body = await (await GET(getReq())).json();
    expect(m.findMany).toHaveBeenCalledTimes(1);
    expect(m.findMany.mock.calls[0][0].where).toEqual({ status: 'OPEN' });
    expect(body.meta).toBeUndefined();
  });
});
