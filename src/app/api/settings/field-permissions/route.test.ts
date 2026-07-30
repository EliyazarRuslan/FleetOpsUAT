import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * POST /api/settings/field-permissions — catalog validation and the
 * copy-from-role clone. Both were added with Access Control v2: the endpoint now
 * writes action grants (`__action__:<key>`) as well as field grants, so it has
 * to reject anything the catalog doesn't know, and cloning a role must be
 * all-or-nothing.
 */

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
    requireRole: vi.fn(),
    queries: [] as { text: string; inputs: Record<string, unknown> }[],
    tx: { begin: vi.fn(async () => {}), commit: vi.fn(async () => {}), rollback: vi.fn(async () => {}) },
    validRoles: new Set(['super_admin', 'cce', 'traffic_controller']),
  };
});

function makeRequest() {
  const inputs: Record<string, unknown> = {};
  const req = {
    input: vi.fn((name: string, _type: unknown, value: unknown) => {
      inputs[name] = value;
      return req;
    }),
    query: vi.fn(async (text: string) => {
      m.queries.push({ text, inputs });
      return { recordset: [], rowsAffected: [3] };
    }),
  };
  return req;
}

vi.mock('@/lib/auth', () => ({
  requireRole: m.requireRole,
  AuthError: m.AuthError,
}));
vi.mock('@/lib/db', () => ({
  getPool: vi.fn(async () => ({ request: () => makeRequest() })),
  getReadPool: vi.fn(async () => ({ request: () => makeRequest() })),
  sql: {
    Bit: 'Bit',
    VarChar: () => 'VarChar',
    NVarChar: () => 'NVarChar',
    // Invoked as constructors — must be `function`, not arrows.
    Transaction: vi.fn().mockImplementation(function TransactionImpl() {
      return m.tx;
    }),
    Request: vi.fn().mockImplementation(function RequestImpl() {
      return makeRequest();
    }),
  },
}));
vi.mock('@/server/fieldPermissions', () => ({
  clearFieldPermissionCache: vi.fn(),
  ensureFieldPermissionsTable: vi.fn(async () => {}),
}));
vi.mock('@/server/customRoles', () => ({
  getValidRoleKeys: vi.fn(async () => m.validRoles),
}));

import { POST } from './route';

const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/settings/field-permissions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }));

beforeEach(() => {
  vi.clearAllMocks();
  m.queries.length = 0;
  m.requireRole.mockResolvedValue({ userId: 1, role: 'super_admin', roles: ['super_admin'] });
});

describe('POST field-permissions — catalog validation', () => {
  it('accepts a catalogued field key', async () => {
    const res = await post({ role: 'cce', module: 'detailing', fields: [{ fieldName: 'remarks', canEdit: true }] });
    expect(res.status).toBe(200);
    expect(m.queries.some((q) => q.text.includes('MERGE fc_field_permissions'))).toBe(true);
  });

  it('accepts the module sentinels and an action key', async () => {
    const res = await post({
      role: 'cce',
      module: 'detailing',
      fields: [
        { fieldName: '__module__', canEdit: false },
        { fieldName: '__create__', canEdit: true },
        { fieldName: '__action__:dispatch', canEdit: true },
      ],
    });
    expect(res.status).toBe(200);
  });

  it('rejects a field the module does not have', async () => {
    const res = await post({ role: 'cce', module: 'detailing', fieldName: 'not_a_field', canEdit: true });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ success: false });
    expect(m.queries).toHaveLength(0);
  });

  it('rejects an action the module does not have', async () => {
    const res = await post({ role: 'cce', module: 'detailing', fieldName: '__action__:nope', canEdit: true });
    expect(res.status).toBe(400);
    expect(m.queries).toHaveLength(0);
  });

  it('rejects an unknown module — including the policy marker row', async () => {
    expect((await post({ role: 'cce', module: 'nope', fieldName: '__module__', canEdit: true })).status).toBe(400);
    expect((await post({ role: '__system__', module: '__policy__', fieldName: 'v2', canEdit: true })).status).toBe(400);
    expect(m.queries).toHaveLength(0);
  });

  it('writes nothing when one entry in a bulk batch is invalid', async () => {
    const res = await post({
      role: 'cce',
      module: 'detailing',
      fields: [{ fieldName: 'remarks', canEdit: true }, { fieldName: 'bogus', canEdit: true }],
    });
    expect(res.status).toBe(400);
    expect(m.queries).toHaveLength(0);
  });
});

describe('POST field-permissions — copy from role', () => {
  it('replaces the target rows with the source rows in one transaction', async () => {
    const res = await post({ role: 'cce', copyFrom: 'traffic_controller' });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ success: true, data: { copied: 3, removed: 3 } });

    expect(m.tx.begin).toHaveBeenCalledOnce();
    expect(m.tx.commit).toHaveBeenCalledOnce();
    expect(m.tx.rollback).not.toHaveBeenCalled();

    const [del, ins] = m.queries;
    expect(del.text).toContain('DELETE FROM fc_field_permissions');
    expect(del.inputs).toMatchObject({ target: 'cce' });
    expect(ins.text).toContain('INSERT INTO fc_field_permissions');
    expect(ins.inputs).toMatchObject({ target: 'cce', source: 'traffic_controller' });
  });

  it('rejects copying a role onto itself', async () => {
    const res = await post({ role: 'cce', copyFrom: 'cce' });
    expect(res.status).toBe(400);
    expect(m.tx.begin).not.toHaveBeenCalled();
  });

  it('rejects an unknown role on either side', async () => {
    expect((await post({ role: 'ghost', copyFrom: 'cce' })).status).toBe(400);
    expect((await post({ role: 'cce', copyFrom: 'ghost' })).status).toBe(400);
    expect(m.tx.begin).not.toHaveBeenCalled();
  });
});
