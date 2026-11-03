import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => {
  const inputs: Record<string, unknown> = {};
  const sqlText: string[] = [];
  /** First matching pattern wins; unmatched SQL returns no rows. */
  const rows: Array<[RegExp, unknown[]]> = [];
  const request = () => {
    const req = {
      input: vi.fn((name: string, _type: unknown, value: unknown) => { inputs[name] = value; return req; }),
      batch: vi.fn(async (text: string) => { sqlText.push(text); return {}; }),
      query: vi.fn(async (text: string) => {
        sqlText.push(text);
        const hit = rows.find(([re]) => re.test(text));
        return { recordset: hit ? hit[1] : [], rowsAffected: [1] };
      }),
    };
    return req;
  };
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  const user = { userId: 1, roles: ['super_admin'] };
  return {
    inputs, sqlText, rows, user, AuthError,
    getPool: vi.fn(async () => ({ request })),
    findActive: vi.fn(),
    requireRole: vi.fn(),
    requirePrincipalAction: vi.fn(),
    filterEditableFields: vi.fn(),
    syncIncidentStatus: vi.fn(),
    linkIncidentWorkshopJob: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({
  AuthError: h.AuthError,
  getUserFromRequest: vi.fn(async () => h.user),
  requireRole: h.requireRole,
}));
vi.mock('@/types/auth', () => ({ rolesOf: () => ['super_admin'] }));
vi.mock('@/server/accessControl', () => ({ requirePrincipalAction: h.requirePrincipalAction }));
vi.mock('@/server/fieldPermissions', () => ({
  canCreateInModule: vi.fn(async () => true),
  canViewModule: vi.fn(async () => true),
  filterEditableFields: h.filterEditableFields,
}));
vi.mock('@/server/workshop/findActiveWorkshopJob', () => ({ findActiveWorkshopJob: h.findActive }));
vi.mock('@/server/audit', () => ({ logPatchAudit: vi.fn() }));
vi.mock('@/server/accidents/statusSync', () => ({
  syncIncidentStatus: h.syncIncidentStatus,
  linkIncidentWorkshopJob: h.linkIncidentWorkshopJob,
}));
vi.mock('@/lib/db', () => ({
  getPool: h.getPool,
  getReadPool: h.getPool,
  sql: { VarChar: () => 'VarChar', NVarChar: Object.assign(() => 'NVarChar', { toString: () => 'NVarChar' }), Decimal: () => 'Decimal', DateTime2: 'DateTime2', Int: 'Int' },
}));

import { PATCH, POST } from './route';

const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/fleet/accidents', { method: 'POST', body: JSON.stringify(body) }));

beforeEach(() => {
  h.getPool.mockClear();
  for (const k of Object.keys(h.inputs)) delete h.inputs[k];
  h.sqlText.length = 0;
  h.rows.length = 0;
  h.findActive.mockReset();
  h.syncIncidentStatus.mockReset().mockResolvedValue(null);
  h.linkIncidentWorkshopJob.mockReset().mockResolvedValue(undefined);
  h.requireRole.mockReset().mockResolvedValue(h.user);
  h.requirePrincipalAction.mockReset().mockResolvedValue(h.user);
  h.filterEditableFields.mockReset().mockImplementation(
    async (_roles: unknown, _mod: unknown, raw: Record<string, unknown>) => ({ allowed: raw, denied: [] }),
  );
});

describe('POST /api/fleet/accidents vehicleNumber', () => {
  it.each(['<SCRIPT>ALERT(0)</SCRIPT>', 'JLKJLJSDLAFJSLKF', 'SBA12345A', 42])(
    'rejects %j with 400 before touching the database',
    async (vehicleNumber) => {
      const res = await post({ vehicleNumber });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ success: false, error: 'Enter a valid vehicle plate, e.g. SBA1234A' });
      expect(h.getPool).not.toHaveBeenCalled();
    },
  );

  it('keeps the required message for a missing plate', async () => {
    const res = await post({});
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('vehicleNumber required');
  });

  it('stores a normalised valid plate', async () => {
    const res = await post({ vehicleNumber: ' sba 1234-a ' });
    expect(res.status).not.toBe(400);
    expect(h.inputs.vn).toBe('SBA1234A');
  });
});

describe('POST /api/fleet/accidents schema', () => {
  it('never alters the table at request time (columns come from scripts/add-accident-excess-columns.ts)', async () => {
    await post({ vehicleNumber: 'SBA1234A' });
    expect(h.sqlText.length).toBeGreaterThan(0);
    expect(h.sqlText.some((text) => /ALTER\s+TABLE/i.test(text))).toBe(false);
  });
});

describe('PATCH /api/fleet/accidents → In Workshop', () => {
  const patch = (body: unknown) =>
    PATCH(new NextRequest('http://localhost/api/fleet/accidents', { method: 'PATCH', body: JSON.stringify(body) }));
  const inserted = () => h.sqlText.some((text) => /INSERT\s+INTO\s+workshop_jobs/i.test(text));

  beforeEach(() => {
    h.rows.push(
      [/FROM fc_accident_cases WHERE id = @id/, [{ id: 'acc-1', vehicle_number: 'SBA1234A', workshop: 'WS-A', mx_accident_no: 'A-9' }]],
      [/SELECT id FROM vehicles/, [{ id: 'veh-1' }]],
    );
  });

  it('reuses any active workshop job (not only CHECK_IN/ONGOING) instead of opening a second one', async () => {
    h.findActive.mockResolvedValueOnce({ id: 'ws-1', jobId: null, status: 'AWAITING_PARTS', workshopName: 'WS-B' });
    const res = await patch({ id: 'acc-1', section: 'In Workshop' });
    expect(res.status).toBe(200);
    expect(h.findActive).toHaveBeenCalledWith('veh-1');
    expect(inserted()).toBe(false);
    expect(h.sqlText.some((text) => /status IN \('CHECK_IN', 'ONGOING'\)/.test(text))).toBe(false);
  });

  it('opens a CHECK_IN accident-repair job when the vehicle has no active job', async () => {
    h.findActive.mockResolvedValueOnce(null);
    const res = await patch({ id: 'acc-1', section: 'In Workshop' });
    expect(res.status).toBe(200);
    expect(inserted()).toBe(true);
    expect(h.inputs.wsName).toBe('WS-A');
    expect(h.inputs.repair).toBe('ACCIDENT_REPAIR');
  });

  it('does not look for workshop jobs when the case moves elsewhere', async () => {
    await patch({ id: 'acc-1', section: 'Repair Done' });
    expect(h.findActive).not.toHaveBeenCalled();
    expect(inserted()).toBe(false);
    expect(h.linkIncidentWorkshopJob).not.toHaveBeenCalled();
  });

  it('syncs the incident status after the group write, then links the reused job', async () => {
    h.findActive.mockResolvedValueOnce({ id: 'ws-1', jobId: null, status: 'ONGOING', workshopName: 'WS-B' });
    await patch({ id: 'acc-1', section: 'In Workshop' });
    expect(h.syncIncidentStatus).toHaveBeenCalledWith('acc-1', { userId: 1 }, 'Fleet Accidents group: In Workshop');
    expect(h.linkIncidentWorkshopJob).toHaveBeenCalledWith('acc-1', 'ws-1');
    expect(h.syncIncidentStatus.mock.invocationCallOrder[0]).toBeLessThan(h.linkIncidentWorkshopJob.mock.invocationCallOrder[0]);
  });

  it('links a newly opened job', async () => {
    h.findActive.mockResolvedValueOnce(null);
    await patch({ id: 'acc-1', section: 'In Workshop' });
    expect(h.linkIncidentWorkshopJob).toHaveBeenCalledWith('acc-1', h.inputs.id);
    expect(String(h.inputs.id)).toMatch(/^c[a-z0-9]+$/);
  });

  it('a failed sync is logged and reported (statusSync: failed); the edit still succeeds', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    h.syncIncidentStatus.mockRejectedValueOnce(new Error('busy'));
    const res = await patch({ id: 'acc-1', section: 'Repair Completed' });
    expect(res.status).toBe(200);
    expect((await res.json()).statusSync).toBe('failed');
    expect(log).toHaveBeenCalledWith('[fleet accidents PATCH] incident status sync failed:', expect.any(Error));
    log.mockRestore();
  });

  it('plain field edits do not sync', async () => {
    await patch({ id: 'acc-1', remarks: 'waiting parts' });
    expect(h.syncIncidentStatus).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/fleet/accidents permissions', () => {
  const patch = (body: unknown) =>
    PATCH(new NextRequest('http://localhost/api/fleet/accidents', { method: 'PATCH', body: JSON.stringify(body) }));
  const updated = () => h.sqlText.some((text) => /UPDATE fc_accident_cases/.test(text));
  const caseIn = (section: string | null) =>
    h.rows.push([/FROM fc_accident_cases WHERE id = @id/, [{ id: 'acc-1', section, vehicle_number: 'SBA1234A' }]]);

  it('uses the same role gate as /api/accidents', async () => {
    h.requireRole.mockRejectedValueOnce(new h.AuthError('Insufficient permissions', 403));
    const res = await patch({ id: 'acc-1', remarks: 'x' });
    expect(res.status).toBe(403);
    expect(h.requireRole.mock.calls[0][1]).toEqual(['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce']);
    expect(updated()).toBe(false);
  });

  it('rejects the whole edit when any field is denied (no partial saves)', async () => {
    h.filterEditableFields.mockResolvedValueOnce({ allowed: { remarks: 'x' }, denied: ['tmExcess'] });
    const res = await patch({ id: 'acc-1', remarks: 'x', tmExcess: '50' });
    expect(res.status).toBe(403);
    expect(updated()).toBe(false);
  });

  it('a group write straight to MX Closed needs mark-repair-done and close-mx', async () => {
    caseIn('In Workshop');
    await patch({ id: 'acc-1', section: 'Case done and MX Closed' });
    expect(h.requirePrincipalAction.mock.calls.map((c) => c[2])).toEqual(['mark-repair-done', 'close-mx']);
  });

  it('a denied lifecycle move returns 403 and writes nothing', async () => {
    caseIn('Repair Completed');
    h.requirePrincipalAction.mockRejectedValueOnce(new h.AuthError('Insufficient permissions', 403));
    const res = await patch({ id: 'acc-1', section: 'Active Backlog' });
    expect(res.status).toBe(403);
    expect(h.requirePrincipalAction.mock.calls[0][2]).toBe('reopen');
    expect(updated()).toBe(false);
  });

  it('plain edits need no lifecycle action', async () => {
    const res = await patch({ id: 'acc-1', remarks: 'waiting parts' });
    expect(res.status).toBe(200);
    expect(h.requirePrincipalAction).not.toHaveBeenCalled();
  });

  it('rejects a missing id with 400', async () => {
    expect((await patch({ remarks: 'x' })).status).toBe(400);
  });
});
