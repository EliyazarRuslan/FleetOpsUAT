import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  const sqlText: string[] = [];
  const rows: Array<[RegExp, unknown[]]> = [];
  const request = () => {
    const req = {
      input: vi.fn(() => req),
      query: vi.fn(async (text: string) => {
        sqlText.push(text);
        const hit = rows.find(([re]) => re.test(text));
        return { recordset: hit ? hit[1] : [], rowsAffected: [1] };
      }),
    };
    return req;
  };
  const user = { userId: 7, email: 'cce@x.com', role: 'cce', roles: ['cce'] };
  return {
    AuthError, sqlText, rows, user, getPool: vi.fn(async () => ({ request })), requirePrincipalAction: vi.fn(),
    syncIncidentStatus: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({
  AuthError: h.AuthError,
  getUserFromRequest: vi.fn(async () => h.user),
  requireRole: vi.fn(async () => h.user),
}));
vi.mock('@/server/accessControl', () => ({ requirePrincipalAction: h.requirePrincipalAction }));
vi.mock('@/server/fieldPermissions', () => ({
  canEditField: vi.fn(async () => true),
  canViewModule: vi.fn(async () => true),
  canCreateInModule: vi.fn(async () => true),
  filterEditableFields: vi.fn(async (_r: unknown, _m: unknown, raw: Record<string, unknown>) => ({ allowed: raw, denied: [] })),
}));
vi.mock('@/server/accidents/statusSync', () => ({ syncIncidentStatus: h.syncIncidentStatus }));
vi.mock('@/server/audit', () => ({ logPatchAudit: vi.fn(async () => undefined) }));
vi.mock('@/server/imports/nameNormalization', () => ({ loadCceNormalizer: vi.fn(async () => (v: string) => v) }));
vi.mock('@/lib/db', () => ({
  getPool: h.getPool,
  getReadPool: h.getPool,
  sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar', DateTime2: 'DateTime2' },
}));

import { PATCH } from './route';

const patch = (body: unknown) =>
  PATCH(new NextRequest('http://localhost/api/accidents', { method: 'PATCH', body: JSON.stringify(body) }));
const updated = () => h.sqlText.some((t) => /UPDATE fc_accident_cases/.test(t));
const deny = () => h.requirePrincipalAction.mockRejectedValue(new h.AuthError('Insufficient permissions', 403));
const checkedKeys = () => h.requirePrincipalAction.mock.calls.map((c) => c[2]);

function caseIn(section: string) {
  h.rows.length = 0;
  h.rows.push([/SELECT section, vehicle_number FROM fc_accident_cases/, [{ section, vehicle_number: 'SBA1234A' }]]);
}

beforeEach(() => {
  vi.clearAllMocks();
  h.sqlText.length = 0;
  h.requirePrincipalAction.mockResolvedValue(h.user);
  h.syncIncidentStatus.mockResolvedValue(null);
  caseIn('In Workshop');
});

describe('PATCH /api/accidents lifecycle permissions', () => {
  it('checks the catalog action for an explicit lifecycle action', async () => {
    const res = await patch({ id: 'a1', action: 'REPAIR_DONE' });
    expect(res.status).toBe(200);
    expect(h.requirePrincipalAction).toHaveBeenCalledWith(h.user, 'accidents', 'mark-repair-done', expect.objectContaining({ legacyRoles: expect.arrayContaining(['cce']) }));
    expect(updated()).toBe(true);
  });

  it.each([
    ['REPAIR_DONE', 'In Workshop'],
    ['MARK_BILLED', 'Repair Completed'],
    ['CLOSE_MX', 'Repair Completed'],
    ['REOPEN', 'Repair Completed'],
  ])('rejects %s with 403 and writes nothing when the role lacks it', async (action, section) => {
    caseIn(section);
    deny();
    const res = await patch({ id: 'a1', action });
    expect(res.status).toBe(403);
    expect(updated()).toBe(false);
  });

  it('the "Repair done" remark shortcut needs mark-repair-done', async () => {
    deny();
    const res = await patch({ id: 'a1', remarks: 'Repair done' });
    expect(res.status).toBe(403);
    expect(checkedKeys()).toEqual(['mark-repair-done']);
    expect(updated()).toBe(false);
  });

  it('the "Repair not done" remark shortcut needs reopen', async () => {
    caseIn('Repair Completed');
    await patch({ id: 'a1', remarks: 'Repair not done' });
    expect(checkedKeys()).toEqual(['reopen']);
  });

  it('a group move to MX Closed needs close-mx', async () => {
    caseIn('Case done and To Close MX');
    deny();
    const res = await patch({ id: 'a1', section: 'Case done and MX Closed' });
    expect(res.status).toBe(403);
    expect(checkedKeys()).toEqual(['close-mx']);
    expect(updated()).toBe(false);
  });

  it('plain field edits and in-register moves need no lifecycle action', async () => {
    const res = await patch({ id: 'a1', workshop: 'WS-A', section: 'Active Backlog' });
    expect(res.status).toBe(200);
    expect(h.requirePrincipalAction).not.toHaveBeenCalled();
    expect(updated()).toBe(true);
  });
});

describe('PATCH /api/accidents keeps incident status in step', () => {
  it('syncs after an explicit lifecycle action, once the row is written', async () => {
    let writtenFirst = false;
    h.syncIncidentStatus.mockImplementationOnce(async () => { writtenFirst = updated(); return 'CLOSED'; });
    const res = await patch({ id: 'a1', action: 'REPAIR_DONE' });
    expect(res.status).toBe(200);
    expect(h.syncIncidentStatus).toHaveBeenCalledWith('a1', { userId: 7 }, 'Register: REPAIR_DONE', { allowClose: false });
    expect(writtenFirst).toBe(true);
  });

  it('syncs after a remark-implied action', async () => {
    caseIn('Repair Completed');
    await patch({ id: 'a1', remarks: 'Repair not done' });
    expect(h.syncIncidentStatus).toHaveBeenCalledWith('a1', { userId: 7 }, 'Register: REOPEN', { allowClose: false });
  });

  it('syncs after a group move', async () => {
    await patch({ id: 'a1', section: 'Active Backlog' });
    expect(h.syncIncidentStatus).toHaveBeenCalledWith('a1', { userId: 7 }, 'Register group: Active Backlog', { allowClose: false });
  });

  it('does not sync plain field edits', async () => {
    const res = await patch({ id: 'a1', workshop: 'WS-A' });
    expect(res.status).toBe(200);
    expect(h.syncIncidentStatus).not.toHaveBeenCalled();
  });

  it('a failed sync is logged and reported: the edit stands, the body says statusSync failed', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    h.syncIncidentStatus.mockRejectedValueOnce(new Error('busy'));
    const res = await patch({ id: 'a1', action: 'REPAIR_DONE' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, statusSync: 'failed' });
    expect(log).toHaveBeenCalledWith('[accidents PATCH] incident status sync failed:', expect.any(Error));
    log.mockRestore();
  });

  it('CLOSE_MX closes an incident case only for a set-status holder', async () => {
    caseIn('Case done and To Close MX');
    await patch({ id: 'a1', action: 'CLOSE_MX' });
    expect(h.syncIncidentStatus).toHaveBeenLastCalledWith('a1', { userId: 7 }, 'Register: CLOSE_MX', { allowClose: true });
    expect(h.requirePrincipalAction.mock.calls.map((c) => c[2])).toContain('set-status');
    h.requirePrincipalAction.mockImplementation(async (_u: unknown, _m: string, action: string) => {
      if (action === 'set-status') throw new h.AuthError('Insufficient permissions', 403);
      return h.user;
    });
    await patch({ id: 'a1', action: 'CLOSE_MX' });
    expect(h.syncIncidentStatus).toHaveBeenLastCalledWith('a1', { userId: 7 }, 'Register: CLOSE_MX', { allowClose: false });
  });

  it('Mark Billed never closes (QC survives it)', async () => {
    caseIn('REPAIR DONE PENDING FOR BILLING');
    await patch({ id: 'a1', action: 'MARK_BILLED' });
    expect(h.syncIncidentStatus).toHaveBeenLastCalledWith('a1', { userId: 7 }, 'Register: MARK_BILLED', { allowClose: false });
  });

  it('a rejected edit never syncs', async () => {
    deny();
    await patch({ id: 'a1', action: 'REPAIR_DONE' });
    expect(h.syncIncidentStatus).not.toHaveBeenCalled();
  });
});
