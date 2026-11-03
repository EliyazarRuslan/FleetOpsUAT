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
  return { inputs, sqlText, rows, getPool: vi.fn(async () => ({ request })), findActive: vi.fn() };
});

vi.mock('@/lib/auth', () => ({ getUserFromRequest: vi.fn(async () => ({ userId: 1, roles: ['super_admin'] })) }));
vi.mock('@/types/auth', () => ({ rolesOf: () => ['super_admin'] }));
vi.mock('@/server/fieldPermissions', () => ({
  canCreateInModule: vi.fn(async () => true),
  canViewModule: vi.fn(async () => true),
  filterEditableFields: vi.fn(async (_roles: unknown, _mod: unknown, raw: Record<string, unknown>) => ({ allowed: raw, denied: [] })),
}));
vi.mock('@/server/workshop/findActiveWorkshopJob', () => ({ findActiveWorkshopJob: h.findActive }));
vi.mock('@/server/audit', () => ({ logPatchAudit: vi.fn() }));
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
  });
});
