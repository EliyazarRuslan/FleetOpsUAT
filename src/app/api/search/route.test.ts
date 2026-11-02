import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { RecordedQuery } from '@/test/sqlRecorder';

/**
 * GET /api/search — the real permission engine (accessControl +
 * fieldPermissions) runs against fixture fc_field_permissions rows, so the
 * legacy/v2 verdicts here are the ones production computes. Only the auth
 * cookie and the database are mocked.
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
    AuthError, getUserFromRequest: vi.fn(), getReadPool: vi.fn(), getPool: vi.fn(),
    checkRateLimit: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest, AuthError: m.AuthError }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.checkRateLimit }));
vi.mock('@/lib/db', async () => {
  const { sqlTypesMock } = await import('@/test/sqlRecorder');
  return { getReadPool: m.getReadPool, getPool: m.getPool, sql: sqlTypesMock() };
});

import { makeRecordingPool } from '@/test/sqlRecorder';
import { clearFieldPermissionCache } from '@/server/fieldPermissions';
import { POLICY_MODULE, POLICY_ROLE, POLICY_V2_FIELD } from '@/lib/accessCatalog/types';
import { GET } from './route';

type PermRow = { role: string; module: string; field_name: string; can_edit: boolean };
const V2: PermRow = { role: POLICY_ROLE, module: POLICY_MODULE, field_name: POLICY_V2_FIELD, can_edit: true };
const view = (role: string, module: string, can_edit = true): PermRow =>
  ({ role, module, field_name: '__module__', can_edit });

const PII = { phone: '61234567', email: 'pii@acme.sg', address: '9 Hidden Ave', username: 'Jane Tan', contact_number: '98887777' };

/** Default rows per table — every one carries PII the response must drop. */
type Rows = Record<'canonical' | 'legacy' | 'jobs' | 'customers', Record<string, unknown>[]>;
const ROWS: Rows = {
  canonical: [{ plate: 'SBA1234X', model: 'Hiace', customer_name: 'ACME', match_rank: 0, ...PII }],
  legacy: [{ plate: 'SBA1235Y', model: 'NV200', customer_name: 'IDLE', match_rank: 1, ...PII }],
  jobs: [{ id: 'j1', detail_id: 'CRSVC00001', vehicle_number: 'SBA1234X', company: 'ACME', status: 'PENDING',
    time_slot: '0930', job_date: '2026-10-30', match_rank: 1, ...PII }],
  customers: [{ customer_code: 'SBA', customer_name: 'SBA Holdings', agreement_count: 3, match_rank: 0, ...PII }],
};

let perms: PermRow[] = [];
let queries: RecordedQuery[] = [];
let fail: Partial<Record<'vehicles' | 'jobs' | 'customers', boolean>> = {};
let rows: Rows = ROWS;

function setup() {
  const rec = makeRecordingPool((q) => {
    if (q.text.includes('fc_field_permissions')) return perms;
    const contains = q.text.includes('@contains');
    if (/FROM vehicles\b/.test(q.text)) {
      if (fail.vehicles) throw new Error('vehicles: secret db detail');
      return contains ? [] : rows.canonical;
    }
    if (/FROM fc_fleet_listing\b/.test(q.text)) {
      if (fail.vehicles) throw new Error('listing: secret db detail');
      return contains ? [] : rows.legacy;
    }
    if (q.text.includes('fc_detailing_jobs')) {
      if (fail.jobs) throw new Error('jobs: secret db detail');
      return contains ? [] : rows.jobs;
    }
    if (q.text.includes('fc_customers')) {
      if (fail.customers) throw new Error('customers: secret db detail');
      return contains ? [] : rows.customers;
    }
    return [];
  });
  queries = rec.queries;
  m.getReadPool.mockResolvedValue(rec.pool);
  m.getPool.mockResolvedValue(rec.pool);
}

const asUser = (...roles: string[]) =>
  m.getUserFromRequest.mockResolvedValue({ userId: 7, email: 'u@x.sg', role: roles[0], roles });

async function call(query: Record<string, string> = { q: 'SBA1' }) {
  const url = new URL('http://localhost/api/search');
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const res = await GET(new NextRequest(url));
  return { res, body: await res.json() };
}

const dataQueries = () => queries.filter((q) => !q.text.includes('fc_field_permissions'));
const touched = (table: RegExp) => dataQueries().some((q) => table.test(q.text));
const groupsOf = (body: { data: { groups: { entity: string }[] } }) => body.data.groups.map((g) => g.entity);

let errSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  clearFieldPermissionCache();
  perms = [];
  fail = {};
  rows = ROWS;
  setup();
  m.checkRateLimit.mockResolvedValue({ allowed: true, remaining: 29, resetIn: 10_000, justTripped: false });
  errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.clearAllMocks(); errSpy.mockRestore(); });

describe('GET /api/search — status codes', () => {
  it('401 without a session, and runs no SQL', async () => {
    m.getUserFromRequest.mockResolvedValue(null);
    const { res } = await call();
    expect(res.status).toBe(401);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(dataQueries()).toHaveLength(0);
  });

  it.each([
    ['1 char', { q: 'S' }],
    ['65 chars', { q: 'A'.repeat(65) }],
    ['a control character', { q: 'SB\u0001A' }],
    ['limit=9', { q: 'SBA', limit: '9' }],
    ['limit=0', { q: 'SBA', limit: '0' }],
    ['a missing q', {}],
  ])('400 for %s, before any SQL', async (_label, query) => {
    asUser('super_admin');
    const { res, body } = await call(query as Record<string, string>);
    expect(res.status).toBe(400);
    expect(body.success).toBe(false);
    expect(typeof body.error).toBe('string');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(dataQueries()).toHaveLength(0);
  });

  it('normalises whitespace before the length check and echoes the normalised q', async () => {
    asUser('super_admin');
    const { res, body } = await call({ q: '  SB  A ' });
    expect(res.status).toBe(200);
    expect(body.data.q).toBe('SB A');
  });

  it('200 with no-store for a permitted search', async () => {
    asUser('super_admin');
    const { res, body } = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(body.success).toBe(true);
  });
});

describe('GET /api/search — rate limit', () => {
  it('keys on the user id at 30 per 10 s', async () => {
    asUser('super_admin');
    const { res } = await call();
    expect(res.status).toBe(200);
    expect(m.checkRateLimit).toHaveBeenCalledWith('search:user:7', { max: 30, windowMs: 10_000 });
  });

  it('429 with Retry-After and a generic error, before any SQL', async () => {
    asUser('super_admin');
    m.checkRateLimit.mockResolvedValue({ allowed: false, remaining: 0, resetIn: 4_200, justTripped: true });
    const { res, body } = await call();
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('5');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(body).toEqual({ success: false, error: 'Too many searches. Try again shortly.' });
    expect(dataQueries()).toHaveLength(0);
  });

  it('is not consulted for an unauthenticated request', async () => {
    m.getUserFromRequest.mockResolvedValue(null);
    await call();
    expect(m.checkRateLimit).not.toHaveBeenCalled();
  });
});

describe('GET /api/search — permission matrix', () => {
  it('super_admin sees all three groups', async () => {
    asUser('super_admin');
    const { body } = await call();
    expect(groupsOf(body)).toEqual(['vehicle', 'job', 'customer']);
  });

  it('legacy: explicit detailing deny beats default-allow — no job group and no job SQL', async () => {
    perms = [view('cce', 'detailing', false)];
    asUser('cce');
    const { body } = await call();
    expect(groupsOf(body)).toEqual(['vehicle', 'customer']);
    expect(touched(/fc_detailing_jobs|fc_runner_tokens/)).toBe(false);
  });

  it('legacy: explicit customers deny — no customer group and no fc_customers SQL', async () => {
    perms = [view('cce', 'customers', false)];
    asUser('cce');
    const { body } = await call();
    expect(groupsOf(body)).not.toContain('customer');
    expect(touched(/fc_customers/)).toBe(false);
  });

  it('legacy: a role outside VEHICLE_HISTORY_ROLES searches the listing only and lands on /fleet', async () => {
    asUser('driver');
    const { body } = await call();
    expect(touched(/FROM vehicles\b/)).toBe(false);
    const vehicles = body.data.groups.find((g: { entity: string }) => g.entity === 'vehicle');
    expect(vehicles.hits.map((h: { href: string }) => h.href)).toEqual(['/fleet?tab=idle-vehicle&q=SBA1235Y']);
  });

  it('v2: vehicle-history only → vehicle hrefs go to /vehicle-history, nothing else is queried', async () => {
    perms = [V2, view('cce', 'vehicle-history')];
    asUser('cce');
    const { body } = await call();
    expect(groupsOf(body)).toEqual(['vehicle']);
    const hrefs = body.data.groups[0].hits.map((h: { href: string }) => h.href);
    expect(hrefs).toEqual(['/vehicle-history?vehicle=SBA1234X', '/vehicle-history?vehicle=SBA1235Y']);
    expect(touched(/fc_detailing_jobs|fc_runner_tokens|fc_customers/)).toBe(false);
  });

  it('v2: fleet-listing only → /fleet?tab=fleet-listing&q=, idle-vehicle for IDLE', async () => {
    perms = [V2, view('cce', 'fleet-listing')];
    rows = { ...ROWS, legacy: [
      { plate: 'SBA1', model: null, customer_name: 'ACME', match_rank: 0, ...PII },
      { plate: 'SBA2', model: null, customer_name: 'IDLE', match_rank: 1, ...PII },
    ] };
    asUser('cce');
    const { body } = await call();
    expect(touched(/FROM vehicles\b/)).toBe(false);
    expect(body.data.groups[0].hits.map((h: { href: string }) => h.href)).toEqual([
      '/fleet?tab=fleet-listing&q=SBA1', '/fleet?tab=idle-vehicle&q=SBA2',
    ]);
  });

  it('v2: neither vehicle module → no vehicle SQL; no modules at all → 200 with no groups', async () => {
    perms = [V2, view('cce', 'customers')];
    asUser('cce');
    const { body } = await call();
    expect(groupsOf(body)).toEqual(['customer']);
    expect(touched(/FROM vehicles\b|fc_fleet_listing/)).toBe(false);

    clearFieldPermissionCache();
    perms = [V2];
    setup();
    const none = await call();
    expect(none.res.status).toBe(200);
    expect(none.body.data).toEqual({ q: 'SBA1', groups: [], failed: [] });
    expect(dataQueries()).toHaveLength(0);
  });

  it('v2: union across roles grants detailing to a multi-role user', async () => {
    perms = [V2, view('finance', 'detailing')];
    asUser('cce', 'finance');
    const { body } = await call();
    expect(groupsOf(body)).toEqual(['job']);
  });
});

describe('GET /api/search — projection and failures', () => {
  const HIT_KEYS = new Set(['entity', 'id', 'primary', 'secondary', 'status', 'href', 'match']);

  it('every hit has only SearchHit keys and no seeded PII reaches the body', async () => {
    asUser('super_admin');
    const { res, body } = await call();
    const text = JSON.stringify(body);
    for (const g of body.data.groups) {
      for (const h of g.hits) {
        for (const k of Object.keys(h)) expect(HIT_KEYS.has(k)).toBe(true);
        expect(h.href.startsWith('/')).toBe(true);
      }
    }
    for (const v of Object.values(PII)) expect(text).not.toContain(v);
    expect(res.status).toBe(200);
  });

  it('partial failure → 200, failed[job], logged, no error text in the body', async () => {
    fail = { jobs: true };
    asUser('super_admin');
    const { res, body } = await call();
    expect(res.status).toBe(200);
    expect(body.data.failed).toEqual(['job']);
    expect(groupsOf(body)).toEqual(['vehicle', 'customer']);
    expect(errSpy).toHaveBeenCalledWith('[search] job failed:', expect.any(Error));
    expect(JSON.stringify(body)).not.toMatch(/secret|db detail/);
  });

  it('every permitted entity failing → 500 with a generic error', async () => {
    fail = { vehicles: true, jobs: true, customers: true };
    asUser('super_admin');
    const { res, body } = await call();
    expect(res.status).toBe(500);
    expect(body).toEqual({ success: false, error: 'Search is unavailable' });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('truncated is true when take + 1 rows come back', async () => {
    rows = { ...ROWS, customers: [1, 2, 3].map((i) => ({ customer_code: `SBA${i}`, customer_name: `N${i}`, agreement_count: 1, match_rank: 2 })) };
    asUser('super_admin');
    const { body } = await call({ q: 'SBA', limit: '2' });
    const customers = body.data.groups.find((g: { entity: string }) => g.entity === 'customer');
    expect(customers.hits).toHaveLength(2);
    expect(customers.truncated).toBe(true);
    const vehicles = body.data.groups.find((g: { entity: string }) => g.entity === 'vehicle');
    expect(vehicles.truncated).toBe(false);
  });
});
