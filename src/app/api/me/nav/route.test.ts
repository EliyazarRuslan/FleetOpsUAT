import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(), perms: vi.fn(), v2: vi.fn(), verdict: vi.fn(), flag: vi.fn(), schema: vi.fn(), readPool: vi.fn(), navRows: [] as string[],
}));
vi.mock('@/lib/auth', () => ({ getUserFromRequest: () => m.user() }));
vi.mock('@/server/fieldPermissions', () => ({ getPermissionMap: m.perms, isPolicyV2: m.v2, explicitVerdict: m.verdict }));
vi.mock('@/lib/preopen/flag', () => ({ preopenQcEnabled: m.flag }));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: m.schema }));
vi.mock('@/lib/db', () => ({ getReadPool: m.readPool, sql: { NVarChar: () => 'NVarChar' } }));

import { ALL_NAV_HREFS } from '@/lib/accessCatalog';
import { GET } from './route';

const READ_POOL = {
  request: () => {
    const req = {
      input: () => req,
      query: async () => ({ recordset: m.navRows.map((nav_href) => ({ nav_href })) }),
    };
    return req;
  },
};
const call = async () => (await GET(new NextRequest('http://localhost/api/me/nav'))).json();
const asUser = (roles: string[]) => m.user.mockResolvedValue({ userId: 1, email: 'u@gb.com', role: roles[0], roles });

beforeEach(() => {
  vi.clearAllMocks();
  m.navRows = [];
  m.perms.mockResolvedValue({});
  m.v2.mockReturnValue(true);
  m.verdict.mockReturnValue(true);
  m.flag.mockReturnValue(true);
  m.schema.mockResolvedValue(true);
  m.readPool.mockResolvedValue(READ_POOL);
});

describe('GET /api/me/nav — Pre-Open QC (HARD RULE 4)', () => {
  it('flag on but schema absent: no /pre-open for super_admin, v2 grants or legacy roles', async () => {
    m.schema.mockResolvedValue(false);
    asUser(['super_admin']);
    const sa = await call();
    expect(sa.data).not.toContain('/pre-open');
    expect(sa.data).toEqual(ALL_NAV_HREFS.filter((h) => h !== '/pre-open'));
    asUser(['qc_lead']);
    expect((await call()).data).not.toContain('/pre-open');
    m.v2.mockReturnValue(false);
    m.navRows = ['/pre-open', '/fleet'];
    expect((await call())).toEqual({ success: true, data: ['/fleet'], mode: 'legacy' });
  });

  it('flag off: no /pre-open and no schema probe', async () => {
    m.flag.mockReturnValue(false);
    asUser(['super_admin']);
    expect((await call()).data).not.toContain('/pre-open');
    expect(m.schema).not.toHaveBeenCalled();
  });

  it('surface on: super_admin and v2 grants list it; legacy adds it for the spec view roles only', async () => {
    asUser(['super_admin']);
    expect((await call()).data).toEqual(ALL_NAV_HREFS);
    asUser(['qc_lead']);
    expect((await call()).data).toContain('/pre-open');
    m.v2.mockReturnValue(false);
    m.navRows = ['/fleet'];
    expect((await call())).toEqual({ success: true, data: ['/fleet', '/pre-open'], mode: 'legacy' });
    asUser(['branch_manager']);
    expect((await call())).toEqual({ success: true, data: ['/fleet'], mode: 'legacy' });
  });
});
