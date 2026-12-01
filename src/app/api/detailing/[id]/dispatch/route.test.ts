import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  requireModuleAction: vi.fn(),
  query: vi.fn(),
  findUnique: vi.fn(),
  upsert: vi.fn(),
  queueJobAssignedAlert: vi.fn(),
}));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/notifications/jobAssigned', () => ({ queueJobAssignedAlert: m.queueJobAssignedAlert }));
vi.mock('@/server/db', () => ({ db: { mobileUser: { findUnique: m.findUnique }, mobileDispatch: { upsert: m.upsert } } }));
vi.mock('@/lib/db', () => {
  const request = () => {
    const r = { input: () => r, query: m.query };
    return r;
  };
  return { getPool: async () => ({ request }), getReadPool: async () => ({ request }), sql: { NVarChar: () => 'nvarchar' } };
});

import { POST } from './route';

const req = (body: unknown) => new NextRequest('http://x/api/detailing/job-7/dispatch', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const params = { params: Promise.resolve({ id: 'job-7' }) };

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue({ userId: 3 });
  m.query.mockResolvedValue({ recordset: [{ id: 'job-7', status: 'PENDING', replacement_decision: 'NONE', replacement_vehicle: null }] });
  m.findUnique.mockResolvedValue({ id: 'mu-9', email: 'ccr@x.com', fullName: 'Ali', active: true });
  m.upsert.mockResolvedValue({ id: 'd1', status: 'DISPATCHED' });
});

describe('POST /api/detailing/[id]/dispatch', () => {
  it('rings the CCR’s bell after the dispatch is saved', async () => {
    const res = await POST(req({ mobileUserId: 'mu-9' }), params);
    expect(res.status).toBe(200);
    expect(m.queueJobAssignedAlert).toHaveBeenCalledWith({ mobileUserId: 'mu-9', caseType: 'DETAILING', caseId: 'job-7' });
    expect(m.upsert.mock.invocationCallOrder[0]).toBeLessThan(m.queueJobAssignedAlert.mock.invocationCallOrder[0]);
  });

  it('no alert when the dispatch is refused', async () => {
    m.findUnique.mockResolvedValue({ id: 'mu-9', email: 'ccr@x.com', fullName: 'Ali', active: false });
    const res = await POST(req({ mobileUserId: 'mu-9' }), params);
    expect(res.status).toBe(400);
    expect(m.queueJobAssignedAlert).not.toHaveBeenCalled();
  });
});
