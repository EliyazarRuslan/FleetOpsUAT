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
    requireModuleAction: vi.fn(),
    getUserFromRequest: vi.fn(),
    canEditField: vi.fn(),
    canViewModule: vi.fn(async () => true),
    getPool: vi.fn(),
    getReadPool: vi.fn(),
    ensureJobActionsTable: vi.fn(async () => undefined),
    recordJobAction: vi.fn(async () => undefined),
    resolveActorName: vi.fn(async () => 'Cee Cee'),
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError, getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/fieldPermissions', () => ({ canEditField: m.canEditField, canViewModule: m.canViewModule }));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  getReadPool: m.getReadPool,
  sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar', Int: 'Int' },
}));
vi.mock('@/server/detailing/jobActions', () => ({
  ensureJobActionsTable: m.ensureJobActionsTable,
  recordJobAction: m.recordJobAction,
  resolveActorName: m.resolveActorName,
}));

import { POST } from './route';

const USER = { userId: 7, email: 'cce@goldbell.local', role: 'traffic', roles: ['traffic'] };

function post(body: unknown) {
  return POST(new NextRequest('http://x/api/detailing/actions', { method: 'POST', body: JSON.stringify(body) }));
}

function poolWithJob(found: boolean) {
  const query = vi.fn(async () => ({ recordset: found ? [{ 1: 1 }] : [] }));
  const req: { input: () => typeof req; query: typeof query } = { input: () => req, query };
  return { request: () => req };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue(USER);
  m.getPool.mockResolvedValue(poolWithJob(true));
});

describe('POST /api/detailing/actions — JOB_CANCELLED', () => {
  it('records the cancellation reason when the caller may edit the job status', async () => {
    m.canEditField.mockImplementation(async (_r: unknown, _m: string, field: string) => field === 'status');
    const res = await post({ jobId: 'J1', action: 'JOB_CANCELLED', reason: 'Customer withdrew the booking' });
    expect(res.status).toBe(201);
    expect(m.canEditField).toHaveBeenCalledWith(['traffic'], 'detailing', 'status');
    expect(m.recordJobAction).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: 'J1', action: 'JOB_CANCELLED', reason: 'Customer withdrew the booking', actorName: 'Cee Cee' }),
    );
  });

  it('is gated on the status right, not the workshop-scope right', async () => {
    m.canEditField.mockImplementation(async (_r: unknown, _m: string, field: string) => field === 'workshopScopes');
    const res = await post({ jobId: 'J1', action: 'JOB_CANCELLED', reason: 'Customer withdrew the booking' });
    expect(res.status).toBe(403);
    expect(m.recordJobAction).not.toHaveBeenCalled();
  });

  it('keeps the scope actions gated on the workshop-scope right', async () => {
    m.canEditField.mockImplementation(async (_r: unknown, _m: string, field: string) => field === 'workshopScopes');
    const res = await post({ jobId: 'J1', action: 'MARKED_FAILED', reason: 'CCR could not proceed' });
    expect(res.status).toBe(201);
    expect(m.canEditField).toHaveBeenCalledWith(['traffic'], 'detailing', 'workshopScopes');
  });

  it('rejects a reason shorter than three characters', async () => {
    m.canEditField.mockResolvedValue(true);
    const res = await post({ jobId: 'J1', action: 'JOB_CANCELLED', reason: 'no' });
    expect(res.status).toBe(400);
    expect(m.recordJobAction).not.toHaveBeenCalled();
  });

  it('404s when the job does not exist', async () => {
    m.canEditField.mockResolvedValue(true);
    m.getPool.mockResolvedValue(poolWithJob(false));
    const res = await post({ jobId: 'nope', action: 'JOB_CANCELLED', reason: 'Customer withdrew the booking' });
    expect(res.status).toBe(404);
  });
});
