/** Auth regressions plus explicitly retained observations outside the 18-finding fix scope.
 * Original vulnerability-presence evidence: docs/qa/2026-09-22-prior-vapt-evidence.txt.
 * Synthetic identities and mocked persistence only; never connects to a database.
 */
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const m = vi.hoisted(() => ({ query: vi.fn(), find: vi.fn(), account: {} as Record<string, unknown>, upsert: vi.fn(), resolve: vi.fn() }));
vi.mock('@/lib/db', () => ({
  getPool: async () => ({ request: () => ({ input() { return this; }, query: m.query }) }),
  getReadPool: async () => ({ request: () => ({ input() { return this; }, query: m.query }) }),
  sql: { Int: 'Int', NVarChar: () => 'NVarChar' },
}));
vi.mock('@/server/db', () => ({ db: { mobileUser: { upsert: m.upsert, findUnique: m.find } } }));
vi.mock('@/server/sharepoint/serve', () => ({
  resolveServedBytes: m.resolve,
  responseHeadersFor: () => ({ 'content-type': 'image/jpeg' }),
}));
vi.mock('@/server/sharepoint/mapping', () => ({ findSharePointByAppUrl: vi.fn() }));
vi.mock('@/server/media/rangeServe', () => ({ streamLocalFile: vi.fn(), streamSharePointFile: vi.fn() }));
import { signToken, requireRole, verifyToken } from '../../src/lib/auth';
import { GET as bridge } from '../../src/app/api/mobile/auth/from-web/route';
import { POST as logout } from '../../src/app/api/auth/logout/route';
import { GET as media } from '../../src/app/api/media/[...path]/route';
import { proxy } from '../../src/proxy';

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('JWT_SECRET', 'synthetic-vapt-web-secret-000000000000000000');
  vi.stubEnv('MOBILE_JWT_SECRET', 'synthetic-vapt-mobile-secret-000000000000000');
  vi.stubEnv('MOBILE_PUBLIC_HOSTS', '');
  m.account = { id: 987654, email: 'synthetic@example.invalid', full_name: 'Synthetic User', status: 'active', role: 'super_admin', roles: 'super_admin', branch_id: null, password_hash: 'synthetic-hash' };
  m.query.mockImplementation(async () => ({ recordset: [m.account] }));
});
afterEach(() => vi.unstubAllEnvs());
async function session(path: string) {
  const token = await signToken({ userId: 987654, email: 'synthetic@example.invalid', role: 'super_admin', roles: ['super_admin'], branchId: null });
  return { token, request: new NextRequest(`https://fleetops.example.invalid${path}`, { headers: { cookie: `fleetops_token=${token}` } }) };
}
describe('FleetOps VAPT regressions and retained local observations', () => {
  it('rejects an already-issued admin token after suspension', async () => {
    const { request } = await session('/api/settings/users');
    m.account.status = 'suspended';
    await expect(requireRole(request, ['super_admin'])).rejects.toMatchObject({ status: 401 });
    expect(m.query.mock.calls.some(([sql]) => String(sql).includes('SELECT') && String(sql).includes('FROM users'))).toBe(true);
  });
  it('rejects old admin authority after demotion', async () => {
    const { request } = await session('/api/settings/users');
    m.account.role = 'driver'; m.account.roles = 'driver';
    await expect(requireRole(request, ['super_admin'])).rejects.toMatchObject({ status: 403 });
  });
  it('retained observation: cookie logout does not revoke a copied cryptographically valid token', async () => {
    const { token, request } = await session('/api/auth/logout');
    expect((await logout(request)).status).toBe(200);
    expect(await verifyToken(token)).toMatchObject({ userId: 987654 });
  });
  it('preserves mobile suspension and refuses to mint a token for a disabled mobile row', async () => {
    const row = { id: 'synthetic-mobile', email: 'synthetic@example.invalid', active: false, role: 'FIELD_OFFICER', fullName: 'Synthetic User' };
    m.find.mockResolvedValue(row);
    m.upsert.mockImplementation(async ({ update }) => Object.assign(row, update));
    const { request } = await session('/api/mobile/auth/from-web');
    const res = await bridge(request);
    expect(res.status).toBe(401);
    expect(row.active).toBe(false);
    expect(row.role).toBe('FIELD_OFFICER');
    expect(m.upsert).not.toHaveBeenCalled();
    expect((await res.json()).data?.token).toBeUndefined();
  });
  it('allows anonymous media through proxy and serves synthetic mapped bytes without authentication', async () => {
    m.resolve.mockResolvedValue({ buffer: Buffer.from('SYNTHETIC-VAPT-FIXTURE'), contentType: 'image/jpeg' });
    const request = new NextRequest('https://fleetops.example.invalid/api/media/synthetic-proof.jpg');
    expect((await proxy(request)).headers.get('x-middleware-next')).toBe('1');
    const res = await media(request, { params: Promise.resolve({ path: ['synthetic-proof.jpg'] }) });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('SYNTHETIC-VAPT-FIXTURE');
  });
});
