import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ flag: vi.fn(), schema: vi.fn(), readPool: vi.fn() }));
vi.mock('@/lib/db', () => ({ getReadPool: m.readPool, getPool: vi.fn(), sql: {} }));
vi.mock('@/lib/preopen/flag', () => ({ preopenQcEnabled: m.flag }));
vi.mock('./schema', () => ({ hasPreopenQcSchema: m.schema }));

import { PREOPEN_NAV_HREF, preopenNavHrefs } from './nav';

const BASE = ['/command-center', '/fleet', '/pre-open', '/vehicle-checks'];

beforeEach(() => {
  vi.clearAllMocks();
  m.flag.mockReturnValue(true);
  m.schema.mockResolvedValue(true);
  m.readPool.mockResolvedValue({ tag: 'read' });
});

describe('preopenNavHrefs (HARD RULE 4: flag off or schema absent = no nav item)', () => {
  it('flag off: drops /pre-open and never opens a pool or probes the schema', async () => {
    m.flag.mockReturnValue(false);
    expect(await preopenNavHrefs(BASE, ['cce'])).toEqual(['/command-center', '/fleet', '/vehicle-checks']);
    expect(await preopenNavHrefs(['/fleet'], null)).toEqual(['/fleet']);
    expect(m.readPool).not.toHaveBeenCalled();
    expect(m.schema).not.toHaveBeenCalled();
  });

  it('flag on but schema absent: drops /pre-open, even for super_admin and view roles', async () => {
    m.schema.mockResolvedValue(false);
    expect(await preopenNavHrefs(BASE, null)).toEqual(['/command-center', '/fleet', '/vehicle-checks']);
    expect(await preopenNavHrefs(['/fleet'], ['qc_lead'])).toEqual(['/fleet']);
    expect(m.schema).toHaveBeenCalledWith({ tag: 'read' });
  });

  it('surface on: policy-granted hrefs pass through unchanged', async () => {
    expect(await preopenNavHrefs(BASE, null)).toEqual(BASE);
    expect(await preopenNavHrefs(['/fleet'], null)).toEqual(['/fleet']);
  });

  it('surface on, legacy mode: the spec view roles (and super_admin) get the href; others do not', async () => {
    expect(await preopenNavHrefs(['/fleet'], ['qc_lead'])).toEqual(['/fleet', PREOPEN_NAV_HREF]);
    expect(await preopenNavHrefs([], ['super_admin'])).toEqual([PREOPEN_NAV_HREF]);
    expect(await preopenNavHrefs(['/fleet'], ['branch_manager'])).toEqual(['/fleet']);
    // A nav_access grant (custom role) is kept, never doubled.
    expect(await preopenNavHrefs(['/pre-open'], ['cce'])).toEqual(['/pre-open']);
    expect(await preopenNavHrefs(['/pre-open'], ['custom_x' as never])).toEqual(['/pre-open']);
  });

  it('a failed schema probe drops /pre-open (logged) instead of failing the whole nav', async () => {
    m.schema.mockRejectedValue(new Error('pool down'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await preopenNavHrefs(BASE, ['cce'])).toEqual(['/command-center', '/fleet', '/vehicle-checks']);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
