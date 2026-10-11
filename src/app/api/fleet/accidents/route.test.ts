import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => {
  const inputs: Record<string, unknown> = {};
  const sqlText: string[] = [];
  const request = () => {
    const req = {
      input: vi.fn((name: string, _type: unknown, value: unknown) => { inputs[name] = value; return req; }),
      batch: vi.fn(async (text: string) => { sqlText.push(text); return {}; }),
      query: vi.fn(async (text: string) => { sqlText.push(text); return { recordset: [], rowsAffected: [1] }; }),
    };
    return req;
  };
  return { inputs, sqlText, getPool: vi.fn(async () => ({ request })) };
});

vi.mock('@/lib/auth', () => ({ getUserFromRequest: vi.fn(async () => ({ userId: 1, roles: ['super_admin'] })) }));
vi.mock('@/types/auth', () => ({ rolesOf: () => ['super_admin'] }));
vi.mock('@/server/fieldPermissions', () => ({
  canCreateInModule: vi.fn(async () => true),
  canViewModule: vi.fn(async () => true),
  filterEditableFields: vi.fn(),
}));
vi.mock('@/server/audit', () => ({ logPatchAudit: vi.fn() }));
vi.mock('@/lib/db', () => ({
  getPool: h.getPool,
  getReadPool: h.getPool,
  sql: { VarChar: () => 'VarChar', NVarChar: 'NVarChar', Decimal: () => 'Decimal', DateTime2: 'DateTime2', Int: 'Int' },
}));

import { POST } from './route';

const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/fleet/accidents', { method: 'POST', body: JSON.stringify(body) }));

beforeEach(() => {
  h.getPool.mockClear();
  for (const k of Object.keys(h.inputs)) delete h.inputs[k];
  h.sqlText.length = 0;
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
