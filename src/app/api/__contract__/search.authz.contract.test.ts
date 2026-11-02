import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * Authorization contract for GET /api/search.
 *
 * Global search must never become a side channel around the per-module
 * grants, so each group's presence has to equal the verdict of the list
 * route that already serves that entity to the same caller:
 *
 *   vehicle  ⇔ GET /api/fleet 200 ∨ GET /api/vehicle-history/suggest 200
 *   job      ⇔ GET /api/detailing/search 200
 *   customer ⇔ GET /api/customers 200
 *
 * Unlike the runAuthContract matrix (which mocks the gate), this runs the real
 * accessControl + fieldPermissions engine against fixture
 * fc_field_permissions rows — legacy defaults, explicit denies, v2 grants and
 * multi-role unions — and drives every route through it. Search returns 200
 * for a denied module (no group, never 403), so it is compared to the list
 * routes rather than checked for a 403.
 */
const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return { AuthError, getUserFromRequest: vi.fn(), requireRole: vi.fn(), getReadPool: vi.fn(), getPool: vi.fn() };
});

vi.mock('@/lib/auth', () => ({
  getUserFromRequest: m.getUserFromRequest,
  requireRole: m.requireRole,
  AuthError: m.AuthError,
}));
vi.mock('@/lib/db', async () => {
  const { sqlTypesMock } = await import('@/test/sqlRecorder');
  return { getReadPool: m.getReadPool, getPool: m.getPool, sql: sqlTypesMock() };
});
// Authz only: the per-user search rate limit is covered in search/route.test.ts.
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true, remaining: 1, resetIn: 0, justTripped: false })),
}));
vi.mock('@/server/db', () => ({ db: {} }));
vi.mock('@/server/audit', () => ({ logPatchAudit: vi.fn() }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: vi.fn() }));
vi.mock('@/server/imports/nameNormalization', () => ({
  loadCceNormalizer: vi.fn(async () => (x: string | null) => x),
  loadSalesmanNormalizer: vi.fn(async () => (x: string | null) => x),
}));

import { makeRecordingPool } from '@/test/sqlRecorder';
import { clearFieldPermissionCache } from '@/server/fieldPermissions';
import { POLICY_MODULE, POLICY_ROLE, POLICY_V2_FIELD } from '@/lib/accessCatalog/types';
import { GET as searchGet } from '../search/route';
import { GET as fleetGet } from '../fleet/route';
import { GET as suggestGet } from '../vehicle-history/suggest/route';
import { GET as detailingSearchGet } from '../detailing/search/route';
import { GET as customersGet } from '../customers/route';

type PermRow = { role: string; module: string; field_name: string; can_edit: boolean };
const V2: PermRow = { role: POLICY_ROLE, module: POLICY_MODULE, field_name: POLICY_V2_FIELD, can_edit: true };
const grant = (role: string, module: string, can_edit = true): PermRow =>
  ({ role, module, field_name: '__module__', can_edit });

/** Every search query matches one row, so a permitted entity always shows a group. */
const SEARCH_ROW = {
  plate: 'SBA1', model: 'M', customer_name: 'C', match_rank: 0,
  id: 'j1', detail_id: 'CRSVC00001', vehicle_number: 'SBA1', company: 'C', status: 'PENDING',
  time_slot: '0930', job_date: '2026-10-30',
  customer_code: 'SBA1', agreement_count: 1,
};

let perms: PermRow[] = [];
function setup() {
  const rec = makeRecordingPool((q) => {
    if (q.text.includes('fc_field_permissions')) return perms;
    if (q.text.includes('@take') && !q.text.includes('@contains')) return [SEARCH_ROW];
    return [];
  });
  m.getReadPool.mockResolvedValue(rec.pool);
  m.getPool.mockResolvedValue(rec.pool);
}

const req = (path: string, q: string) => new NextRequest(new URL(`http://localhost${path}?q=${q}`));
const ok = async (p: Promise<Response>) => (await p).status === 200;

const POLICIES: Array<[name: string, rows: PermRow[]]> = [
  ['legacy, no rows', []],
  ['legacy, explicit denies', [
    grant('cce', 'detailing', false), grant('cce', 'customers', false),
    grant('customer_service', 'fleet-listing', false), grant('customer_service', 'vehicle-history', false),
    grant('driver', 'fleet-listing', false),
  ]],
  ['legacy, explicit grant outside the vehicle-history allowlist', [grant('driver', 'vehicle-history')]],
  ['v2, no grants', [V2]],
  ['v2, mixed grants', [
    V2, grant('cce', 'vehicle-history'), grant('cce', 'detailing'),
    grant('finance', 'customers'), grant('customer_service', 'fleet-listing'),
    grant('driver', 'detailing', false),
  ]],
];

const ROLE_SETS: string[][] = [
  ['cce'], ['driver'], ['finance'], ['customer_service'], ['recovery_team'], ['cce', 'finance'], ['super_admin'],
];

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('authz contract — global search mirrors the list routes', () => {
  for (const [policy, rows] of POLICIES) {
    for (const roles of ROLE_SETS) {
      it(`${policy} — ${roles.join('+')}`, async () => {
        clearFieldPermissionCache();
        perms = rows;
        setup();
        m.getUserFromRequest.mockResolvedValue({ userId: 1, email: 'u@x.sg', role: roles[0], roles });

        const expected = {
          vehicle: (await ok(fleetGet(req('/api/fleet', 'SBA1'))))
            || (await ok(suggestGet(req('/api/vehicle-history/suggest', 'SBA1')))),
          job: await ok(detailingSearchGet(req('/api/detailing/search', 'SBA1'))),
          customer: await ok(customersGet(req('/api/customers', 'SBA1'))),
        };

        const res = await searchGet(req('/api/search', 'SBA1'));
        expect(res.status).toBe(200);
        const body = await res.json();
        const present = new Set(body.data.groups.map((g: { entity: string }) => g.entity));
        expect({
          vehicle: present.has('vehicle'), job: present.has('job'), customer: present.has('customer'),
        }).toEqual(expected);
      });
    }
  }

  it('the matrix exercises both outcomes for every entity', async () => {
    // Guard against a fixture set that only ever allows (or only denies).
    const seen = { vehicle: new Set<boolean>(), job: new Set<boolean>(), customer: new Set<boolean>() };
    for (const [, rows] of POLICIES) {
      for (const roles of ROLE_SETS) {
        clearFieldPermissionCache();
        perms = rows;
        setup();
        m.getUserFromRequest.mockResolvedValue({ userId: 1, email: 'u@x.sg', role: roles[0], roles });
        const body = await (await searchGet(req('/api/search', 'SBA1'))).json();
        const present = new Set(body.data.groups.map((g: { entity: string }) => g.entity));
        for (const e of ['vehicle', 'job', 'customer'] as const) seen[e].add(present.has(e));
      }
    }
    expect([...seen.vehicle].sort()).toEqual([false, true]);
    expect([...seen.job].sort()).toEqual([false, true]);
    expect([...seen.customer].sort()).toEqual([false, true]);
  });
});
