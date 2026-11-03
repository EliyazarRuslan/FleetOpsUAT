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
  requireModuleView: vi.fn(),
  requireModuleAction: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  workshopCreate: vi.fn(),
  workshopFindFirst: vi.fn(),
  workshopUpdate: vi.fn(),
  vehicleEventCreate: vi.fn(),
  vehicleStatusUpdateMany: vi.fn(),
  changeVehicleStatus: vi.fn(),
  logRowDiffAudit: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({
  requireModuleView: m.requireModuleView,
  requireModuleAction: m.requireModuleAction,
}));
vi.mock('@/server/db', () => ({
  db: {
    breakdownCase: { findUnique: m.findUnique, update: m.update },
    workshopJob: { create: m.workshopCreate, findFirst: m.workshopFindFirst, update: m.workshopUpdate },
    vehicleEvent: { create: m.vehicleEventCreate },
    vehicleStatus: { updateMany: m.vehicleStatusUpdateMany },
  },
}));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({
  changeVehicleStatus: m.changeVehicleStatus,
}));

vi.mock('@/server/audit', () => ({ logRowDiffAudit: m.logRowDiffAudit }));
vi.mock('@/server/incentives', () => ({ accrueIncentiveForJob: vi.fn(async () => undefined) }));

import { PATCH } from './route';

function patchReq(body: unknown) {
  return new NextRequest('http://localhost/api/breakdowns/B-1', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const params = Promise.resolve({ id: 'B-1' });

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleView.mockResolvedValue({ userId: 1, email: 'u@x.com', role: 'cce' });
  m.requireModuleAction.mockResolvedValue({ userId: 1, email: 'u@x.com', role: 'cce' });
  m.findUnique.mockResolvedValue({
    id: 'B-1',
    vehicleId: 100,
    summary: 'engine',
    severity: 'NORMAL',
    recoveryStatus: 'DISPATCHED',
    workshopName: null,
    jobId: 'J-1',
    recoveryTeam: null,
    towVendor: null,
  });
  m.update.mockResolvedValue({ id: 'B-1' });
  m.vehicleEventCreate.mockResolvedValue({});
  m.workshopCreate.mockResolvedValue({ id: 'W-1' });
  m.workshopFindFirst.mockResolvedValue(null);
  m.workshopUpdate.mockResolvedValue({ id: 'W-OLD' });
  m.vehicleStatusUpdateMany.mockResolvedValue({ count: 1 });
  m.changeVehicleStatus.mockResolvedValue(undefined);
  m.logRowDiffAudit.mockResolvedValue(undefined);
});

describe('PATCH /api/breakdowns/[id]', () => {
  it('401 unauthenticated', async () => {
    m.requireModuleView.mockRejectedValueOnce(new m.AuthError('Not authenticated', 401));
    const res = await PATCH(patchReq({ status: 'RESOLVED' }), { params });
    expect(res.status).toBe(401);
  });

  it('400 on bad JSON', async () => {
    const req = new NextRequest('http://localhost/api/breakdowns/B-1', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: 'not-json',
    });
    const res = await PATCH(req, { params });
    expect(res.status).toBe(400);
  });

  it('400 on bad recoveryStatus enum', async () => {
    const res = await PATCH(patchReq({ recoveryStatus: 'WHATEVER' }), { params });
    expect(res.status).toBe(400);
  });

  it('404 when breakdown not found', async () => {
    m.findUnique.mockResolvedValueOnce(null);
    const res = await PATCH(patchReq({ status: 'RESOLVED' }), { params });
    expect(res.status).toBe(404);
  });

  it('400 on invalid recovery transition (RECOVERED → ONSITE)', async () => {
    m.findUnique.mockResolvedValueOnce({
      id: 'B-1',
      vehicleId: 100,
      summary: 'x',
      severity: 'NORMAL',
      recoveryStatus: 'RECOVERED',
    });
    const res = await PATCH(patchReq({ recoveryStatus: 'ONSITE' }), { params });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/Cannot transition recovery from RECOVERED to ONSITE/);
  });

  it('200 valid recovery transition DISPATCHED → ONSITE creates RECOVERY_ONSITE event', async () => {
    const res = await PATCH(patchReq({ recoveryStatus: 'ONSITE' }), { params });
    expect(res.status).toBe(200);
    expect(m.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ recoveryStatus: 'ONSITE' }) }),
    );
    expect(m.vehicleEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'RECOVERY_ONSITE' }),
      }),
    );
  });

  it('400 on invalid transition CANCELLED → ONSITE', async () => {
    m.findUnique.mockResolvedValueOnce({
      id: 'B-1',
      vehicleId: 100,
      summary: 'x',
      severity: 'NORMAL',
      recoveryStatus: 'CANCELLED',
    });
    const res = await PATCH(patchReq({ recoveryStatus: 'ONSITE' }), { params });
    expect(res.status).toBe(400);
  });

  it('200 status RESOLVED without sendToWorkshop transitions back to AVAILABLE, no workshop job', async () => {
    const res = await PATCH(patchReq({ status: 'RESOLVED' }), { params });
    expect(res.status).toBe(200);
    // Canonical mutation, not a bare updateMany — the old path cleared
    // BREAKDOWN without creating a new current row (zero-status bug).
    expect(m.changeVehicleStatus).toHaveBeenCalledWith(
      expect.objectContaining({ newCode: 'AVAILABLE', source: 'BREAKDOWN' }),
    );
    expect(m.vehicleStatusUpdateMany).not.toHaveBeenCalled();
    expect(m.workshopCreate).not.toHaveBeenCalled();
    expect(m.vehicleEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'BREAKDOWN_RESOLVED' }),
      }),
    );
  });

  it('200 status RESOLVED with sendToWorkshop creates workshop job + WORKSHOP status change', async () => {
    const res = await PATCH(
      patchReq({ status: 'RESOLVED', sendToWorkshop: true, workshopName: 'WS-A' }),
      { params },
    );
    expect(res.status).toBe(200);
    expect(m.workshopCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ workshopName: 'WS-A' }) }),
    );
    expect(m.changeVehicleStatus).toHaveBeenCalledWith(
      expect.objectContaining({ newCode: 'WORKSHOP', workshopName: 'WS-A' }),
    );
    expect(m.vehicleEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'BREAKDOWN_TO_WORKSHOP' }),
      }),
    );
  });

  it('RESOLVED + sendToWorkshop reuses an active workshop job for the vehicle instead of creating another', async () => {
    m.workshopFindFirst.mockResolvedValueOnce({ id: 'W-OLD', jobId: null, status: 'ONGOING', workshopName: 'ws-a ' });
    const res = await PATCH(
      patchReq({ status: 'RESOLVED', sendToWorkshop: true, workshopName: 'WS-A' }),
      { params },
    );
    expect(res.status).toBe(200);
    expect(m.workshopFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ vehicleId: 100 }) }),
    );
    expect(m.workshopCreate).not.toHaveBeenCalled();
    // Unlinked job gets the breakdown's job link; status cascade still runs.
    expect(m.workshopUpdate).toHaveBeenCalledWith({ where: { id: 'W-OLD' }, data: { jobId: 'J-1' } });
    expect(m.changeVehicleStatus).toHaveBeenCalledWith(
      expect.objectContaining({ newCode: 'WORKSHOP', workshopName: 'WS-A' }),
    );
    expect(m.vehicleEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: 'BREAKDOWN_TO_WORKSHOP',
          eventSummary: expect.stringMatching(/existing workshop job W-OLD/),
        }),
      }),
    );
  });

  it('RESOLVED + sendToWorkshop does not steal an active job already linked to another job', async () => {
    m.workshopFindFirst.mockResolvedValueOnce({ id: 'W-OLD', jobId: 'J-OTHER', status: 'CHECK_IN', workshopName: 'WS-B' });
    const res = await PATCH(
      patchReq({ status: 'RESOLVED', sendToWorkshop: true, workshopName: 'WS-A' }),
      { params },
    );
    expect(res.status).toBe(200);
    expect(m.workshopCreate).not.toHaveBeenCalled();
    expect(m.workshopUpdate).not.toHaveBeenCalled();
  });

  it('200 severity escalation creates BREAKDOWN_ESCALATED event', async () => {
    const res = await PATCH(patchReq({ severity: 'CRITICAL' }), { params });
    expect(res.status).toBe(200);
    expect(m.vehicleEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'BREAKDOWN_ESCALATED' }),
      }),
    );
  });

  it('RESOLVED with a reason keeps it on the audit entry, the resolve event and the status history', async () => {
    const res = await PATCH(patchReq({ status: 'RESOLVED', reason: '  Customer fixed it on site ' }), { params });
    expect(res.status).toBe(200);
    // No breakdown_cases column for it — the case row update carries no reason.
    expect(m.update.mock.calls[0][0].data).not.toHaveProperty('reason');
    expect(m.logRowDiffAudit).toHaveBeenCalledWith(
      expect.anything(), 'recoveries', 'BreakdownCase', 'B-1', expect.anything(), expect.anything(), expect.anything(),
      'Closed case: Customer fixed it on site',
    );
    expect(m.vehicleEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: 'BREAKDOWN_RESOLVED',
          eventSummary: expect.stringContaining('Customer fixed it on site'),
          eventPayload: JSON.stringify({ reason: 'Customer fixed it on site' }),
        }),
      }),
    );
    expect(m.changeVehicleStatus).toHaveBeenCalledWith(
      expect.objectContaining({ newCode: 'AVAILABLE', notes: 'Case closed: Customer fixed it on site' }),
    );
  });

  it('RESOLVED to workshop with a reason puts it on the workshop event', async () => {
    const res = await PATCH(patchReq({ status: 'RESOLVED', sendToWorkshop: true, workshopName: 'WS-A', reason: 'Gearbox' }), { params });
    expect(res.status).toBe(200);
    expect(m.vehicleEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ eventType: 'BREAKDOWN_TO_WORKSHOP', eventPayload: JSON.stringify({ reason: 'Gearbox' }) }) }),
    );
  });

  it('RESOLVED without a reason still works and logs no reason summary', async () => {
    const res = await PATCH(patchReq({ status: 'RESOLVED' }), { params });
    expect(res.status).toBe(200);
    expect(m.logRowDiffAudit.mock.calls[0][7]).toBeUndefined();
  });

  it('400 when the reason is longer than 500 characters', async () => {
    const res = await PATCH(patchReq({ status: 'RESOLVED', reason: 'x'.repeat(501) }), { params });
    expect(res.status).toBe(400);
    expect(m.update).not.toHaveBeenCalled();
  });
});
