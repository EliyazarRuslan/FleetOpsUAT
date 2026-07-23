import { describe, it, expect, vi, beforeEach } from 'vitest';

const { queryMock, getReadPoolMock, getPoolMock } = vi.hoisted(() => {
  const queryMock = vi.fn();
  const requestMock = vi.fn(() => ({ query: queryMock }));
  const getReadPoolMock = vi.fn(async () => ({ request: requestMock }));
  // Write pool only used by ensureFieldPermissionsTable's DDL — always succeeds.
  const ddlQueryMock = vi.fn(async () => ({}));
  const ddlRequestMock = vi.fn(() => ({ query: ddlQueryMock }));
  const getPoolMock = vi.fn(async () => ({ request: ddlRequestMock }));
  return { queryMock, getReadPoolMock, getPoolMock };
});

vi.mock('@/lib/db', () => ({
  getReadPool: getReadPoolMock,
  getPool: getPoolMock,
}));

import { canEditField, filterEditableFields, canViewModule, canCreateInModule, clearFieldPermissionCache } from './fieldPermissions';

beforeEach(() => {
  vi.clearAllMocks();
  clearFieldPermissionCache();
});

function setRows(rows: Array<{ role: string; module: string; field_name: string; can_edit: boolean | number }>) {
  queryMock.mockResolvedValueOnce({ recordset: rows });
}

describe('canEditField', () => {
  it('super_admin bypass — does not hit DB', async () => {
    const ok = await canEditField('super_admin', 'jobs', 'status');
    expect(ok).toBe(true);
    expect(getReadPoolMock).not.toHaveBeenCalled();
  });

  it('returns true when permission row exists with can_edit=true', async () => {
    setRows([{ role: 'manager', module: 'jobs', field_name: 'status', can_edit: true }]);
    const ok = await canEditField('manager', 'jobs', 'status');
    expect(ok).toBe(true);
  });

  it('returns false when permission row exists with can_edit=false', async () => {
    setRows([{ role: 'viewer', module: 'jobs', field_name: 'status', can_edit: false }]);
    const ok = await canEditField('viewer', 'jobs', 'status');
    expect(ok).toBe(false);
  });

  it('denies by default when no permission row exists', async () => {
    setRows([]);
    const ok = await canEditField('runner', 'jobs', 'status');
    expect(ok).toBe(false);
  });

  it('coerces truthy can_edit (e.g. 1) to true', async () => {
    setRows([{ role: 'manager', module: 'jobs', field_name: 'status', can_edit: 1 }]);
    const ok = await canEditField('manager', 'jobs', 'status');
    expect(ok).toBe(true);
  });
});

describe('filterEditableFields', () => {
  const fieldMap = { status: 'Status', notes: 'Notes', cost: 'Cost' };

  it('super_admin returns all fields, no DB call', async () => {
    const result = await filterEditableFields('super_admin', 'jobs', { status: 'NEW', notes: 'x' }, fieldMap);
    expect(result).toEqual({ allowed: { status: 'NEW', notes: 'x' }, denied: [] });
    expect(getReadPoolMock).not.toHaveBeenCalled();
  });

  it('all fields allowed → allowed populated, denied empty', async () => {
    setRows([
      { role: 'manager', module: 'jobs', field_name: 'status', can_edit: true },
      { role: 'manager', module: 'jobs', field_name: 'notes', can_edit: true },
      { role: 'manager', module: 'jobs', field_name: 'cost', can_edit: true },
    ]);
    const result = await filterEditableFields('manager', 'jobs', { status: 'NEW', notes: 'x', cost: '100' }, fieldMap);
    expect(result.allowed).toEqual({ status: 'NEW', notes: 'x', cost: '100' });
    expect(result.denied).toEqual([]);
  });

  it('subset denied → allowed excludes denied, denied lists them', async () => {
    setRows([
      { role: 'runner', module: 'jobs', field_name: 'status', can_edit: true },
      { role: 'runner', module: 'jobs', field_name: 'notes', can_edit: false },
    ]);
    const result = await filterEditableFields('runner', 'jobs', { status: 'NEW', notes: 'x' }, fieldMap);
    expect(result.allowed).toEqual({ status: 'NEW' });
    expect(result.denied).toEqual(['notes']);
  });

  it('all denied → empty allowed, all keys in denied', async () => {
    setRows([]);
    const result = await filterEditableFields('viewer', 'jobs', { status: 'NEW', notes: 'x' }, fieldMap);
    expect(result.allowed).toEqual({});
    expect(result.denied.sort()).toEqual(['notes', 'status']);
  });

  it('skips fields not in fieldMap (treated as invalid)', async () => {
    setRows([{ role: 'manager', module: 'jobs', field_name: 'unknown', can_edit: true }]);
    const result = await filterEditableFields('manager', 'jobs', { unknown: 'x', status: 'NEW' }, fieldMap);
    expect(result.allowed).toEqual({});
    expect(result.denied).toEqual(['status']);
  });

  it('cross-role isolation — manager perms do not leak to runner', async () => {
    setRows([{ role: 'manager', module: 'jobs', field_name: 'status', can_edit: true }]);
    const result = await filterEditableFields('runner', 'jobs', { status: 'NEW' }, fieldMap);
    expect(result.allowed).toEqual({});
    expect(result.denied).toEqual(['status']);
  });
});

describe('canViewModule / canCreateInModule', () => {
  it('super_admin bypass — does not hit DB', async () => {
    expect(await canViewModule('super_admin', 'detailing')).toBe(true);
    expect(await canCreateInModule('super_admin', 'detailing')).toBe(true);
    expect(getReadPoolMock).not.toHaveBeenCalled();
  });

  it('defaults to allowed when no sentinel row exists', async () => {
    setRows([]);
    expect(await canViewModule('cce', 'detailing')).toBe(true);
  });

  it('explicit deny sentinel blocks the module', async () => {
    setRows([{ role: 'cce', module: 'detailing', field_name: '__module__', can_edit: false }]);
    expect(await canViewModule('cce', 'detailing')).toBe(false);
  });

  it('create sentinel deny blocks creation but not viewing', async () => {
    setRows([{ role: 'cce', module: 'detailing', field_name: '__create__', can_edit: false }]);
    expect(await canCreateInModule('cce', 'detailing')).toBe(false);
    expect(await canViewModule('cce', 'detailing')).toBe(true);
  });

  it('union across roles — one role granting overrides another denying', async () => {
    setRows([
      { role: 'cce', module: 'detailing', field_name: '__module__', can_edit: false },
      { role: 'ccr', module: 'detailing', field_name: '__module__', can_edit: true },
    ]);
    expect(await canViewModule(['cce', 'ccr'], 'detailing')).toBe(true);
  });

  it('deny on one held role blocks when no other role grants', async () => {
    setRows([{ role: 'cce', module: 'detailing', field_name: '__module__', can_edit: false }]);
    expect(await canViewModule(['cce', 'driver'], 'detailing')).toBe(false);
  });
});

describe('cache behavior', () => {
  it('clearFieldPermissionCache forces reload on next call', async () => {
    setRows([{ role: 'manager', module: 'jobs', field_name: 'status', can_edit: true }]);
    await canEditField('manager', 'jobs', 'status');
    expect(getReadPoolMock).toHaveBeenCalledTimes(1);

    clearFieldPermissionCache();
    setRows([{ role: 'manager', module: 'jobs', field_name: 'status', can_edit: false }]);
    const ok = await canEditField('manager', 'jobs', 'status');
    expect(ok).toBe(false);
    expect(getReadPoolMock).toHaveBeenCalledTimes(2);
  });

  it('cache hit avoids second DB call within window', async () => {
    setRows([{ role: 'manager', module: 'jobs', field_name: 'status', can_edit: true }]);
    await canEditField('manager', 'jobs', 'status');
    await canEditField('manager', 'jobs', 'status');
    expect(getReadPoolMock).toHaveBeenCalledTimes(1);
  });
});
