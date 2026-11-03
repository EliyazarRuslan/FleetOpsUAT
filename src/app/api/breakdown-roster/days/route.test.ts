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
    loadCrew: vi.fn(),
    upsertDays: vi.fn(),
    logActionAudit: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({
  requireModuleAction: m.requireModuleAction,
  requireModuleView: vi.fn(),
}));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/server/breakdownRoster/crew', () => ({ loadCrew: m.loadCrew }));
vi.mock('@/server/breakdownRoster/days', () => ({ upsertDays: m.upsertDays }));

import { PUT } from './route';

const USER = { userId: 7, email: 'cce@example.com', role: 'cce', roles: ['cce'], branchId: null };
const CREW = [
  { userId: 'mu-yong', name: 'Yong', email: null, active: true },
  { userId: 'mu-ken', name: 'Ken', email: null, active: true },
];
const DAY = { date: '2026-09-02', main: 'mu-yong', standby2: 'mu-ken', standby3: null, remarks: '' };

function putReq(body: unknown) {
  return new NextRequest('http://localhost/api/breakdown-roster/days', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue(USER);
  m.loadCrew.mockResolvedValue(CREW);
  m.upsertDays.mockResolvedValue({ written: 1 });
  m.logActionAudit.mockResolvedValue(undefined);
});

describe('PUT /api/breakdown-roster/days', () => {
  it('401 when not authenticated', async () => {
    m.requireModuleAction.mockRejectedValueOnce(new m.AuthError('Not authenticated', 401));
    const res = await PUT(putReq({ days: [DAY] }));
    expect(res.status).toBe(401);
    expect(m.upsertDays).not.toHaveBeenCalled();
  });

  it('403 when the role lacks the edit action', async () => {
    m.requireModuleAction.mockRejectedValueOnce(new m.AuthError('Insufficient permissions', 403));
    const res = await PUT(putReq({ days: [DAY] }));
    expect(res.status).toBe(403);
    expect(m.requireModuleAction).toHaveBeenCalledWith(
      expect.anything(), 'breakdown-roster', 'edit', expect.objectContaining({ legacyRoles: expect.arrayContaining(['cce']) }),
    );
  });

  it('400 on a malformed body', async () => {
    expect((await PUT(putReq('not json'))).status).toBe(400);
    expect((await PUT(putReq({ days: [] }))).status).toBe(400);
    expect((await PUT(putReq({ days: [{ ...DAY, date: '2/9/2026' }] }))).status).toBe(400);
    expect((await PUT(putReq({ days: [{ ...DAY, remarks: 'x'.repeat(501) }] }))).status).toBe(400);
    expect(m.upsertDays).not.toHaveBeenCalled();
  });

  it('400 when a slot names someone who is not on the SRT crew', async () => {
    const res = await PUT(putReq({ days: [{ ...DAY, standby3: 'mu-stranger' }] }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/mu-stranger/);
    expect(m.upsertDays).not.toHaveBeenCalled();
  });

  it('400 when one person holds two slots on the same day', async () => {
    const res = await PUT(putReq({ days: [{ ...DAY, standby3: 'mu-yong' }] }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Yong is in two slots on 2026-09-02. One person can hold only one slot a day.');
    expect(m.upsertDays).not.toHaveBeenCalled();
  });

  it('200 upserts as the caller and audits the edit', async () => {
    const res = await PUT(putReq({ days: [DAY] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { written: 1 } });
    // Empty remarks are stored as NULL, never ''.
    expect(m.upsertDays).toHaveBeenCalledWith([{ ...DAY, remarks: null }], USER.userId);
    expect(m.logActionAudit).toHaveBeenCalledWith(
      USER,
      expect.objectContaining({
        action: 'UPDATE',
        module: 'breakdown-roster',
        recordTable: 'fc_breakdown_roster_days',
        recordId: '2026-09-02',
        summary: 'Roster edited: 1 day(s)',
      }),
    );
  });
});
