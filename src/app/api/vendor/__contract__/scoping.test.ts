// Cross-vendor contract suite (spec §15 "IDOR / cross-vendor reads", plan
// Task 5.1). Every /api/vendor route × method is driven through its REAL
// handler and the real guard (portal flag, Origin check, JSON rule, session
// gate). Only the session verifier and the data layer are stubbed — the data
// layer behaves like a DB that scopes by the vendorId it is given, so a
// foreign id looks exactly like a missing one. A meta-test fails when a route
// file or exported method is missing from the table.
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const VENDOR_A = 'vnd-A';
const JOB_OWNER: Record<string, string> = { 'job-a': VENDOR_A, 'job-b': 'vnd-B' };
const QUOTE_OWNER: Record<number, string> = { 11: VENDOR_A, 22: 'vnd-B' };

const m = vi.hoisted(() => ({
  enabled: true,
  principal: {
    vendorUserId: 'vu-a', vendorId: 'vnd-A', username: 'ali@ace', displayName: 'Ali', mustChangePassword: false,
  },
  vendorIds: [] as string[],
}));

vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})), getPool: vi.fn(async () => ({})), getLockPool: vi.fn(), sql: {} }));
vi.mock('@/lib/rate-limit', () => {
  const ok = async () => ({ allowed: true, remaining: 9, resetIn: 0, justTripped: false });
  return { checkRateLimit: vi.fn(ok), peekRateLimit: vi.fn(ok), resetRateLimit: vi.fn(async () => {}) };
});
vi.mock('@/server/vendorPortal/audit', () => ({ auditVendor: vi.fn(async () => {}) }));
vi.mock('@/server/vendorPortal/session', () => ({
  VENDOR_COOKIE: 'fleetops_vendor',
  vendorPortalEnabled: () => m.enabled,
  verifyVendorRequest: vi.fn(async (req: NextRequest) => (req.cookies.get('fleetops_vendor') ? m.principal : null)),
  signVendorToken: vi.fn(async () => 'tok'),
  setVendorCookie: vi.fn(),
  clearVendorCookie: vi.fn(),
}));
vi.mock('@/server/vendorPortal/users', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/vendorPortal/users')>()),
  findVendorUserForLogin: vi.fn(async () => null),
  getVendorName: vi.fn(async (vendorId: string) => { m.vendorIds.push(vendorId); return 'Ace'; }),
  recordLoginFailure: vi.fn(),
  recordLoginSuccess: vi.fn(),
  changeOwnPassword: vi.fn(),
}));

// ── A data layer that scopes by the vendorId it receives ──────────────────
const ownsJob = (vendorId: string, id: string) => { m.vendorIds.push(vendorId); return JOB_OWNER[id] === vendorId; };
const ownsQuote = (vendorId: string, id: number | null | undefined) => {
  m.vendorIds.push(vendorId);
  return id != null && QUOTE_OWNER[id] === vendorId;
};
const job = (id: string) => ({ workshopJobId: id, vehicleNumber: 'SGP1A', photoUrls: ['/uploads/p.jpg'], quotations: [], timeline: [] });

vi.mock('@/server/vendorPortal/repository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/vendorPortal/repository')>()),
  listVendorJobs: vi.fn(async (vendorId: string) => { m.vendorIds.push(vendorId); return { rows: [], total: 0 }; }),
  getVendorKpis: vi.fn(async (vendorId: string) => { m.vendorIds.push(vendorId); return { awaitingQuote: 0 }; }),
  recentLineDescriptions: vi.fn(async (vendorId: string) => { m.vendorIds.push(vendorId); return []; }),
  getVendorJob: vi.fn(async (vendorId: string, id: string) => (ownsJob(vendorId, id) ? job(id) : null)),
}));
vi.mock('@/server/vendorPortal/photoProxy', () => ({
  readVendorPhoto: vi.fn(async () => ({ buffer: Buffer.from([1, 2, 3]), contentType: 'image/jpeg' })),
}));

type Actor = { vendorId: string };
vi.mock('@/server/vendorPortal/lifecycle', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/vendorPortal/lifecycle')>();
  const quote = (actor: Actor, qid: number) => {
    if (!ownsQuote(actor.vendorId, qid)) throw new actual.VendorQuoteError('Quote not found', 404);
    return { id: qid, status: 'PENDING' };
  };
  return {
    ...actual,
    saveDraft: vi.fn(async (a: Actor, q: number) => quote(a, q)),
    submitQuote: vi.fn(async (a: Actor, q: number) => quote(a, q)),
    amendQuote: vi.fn(async (a: Actor, q: number) => quote(a, q)),
    withdrawQuote: vi.fn(async (a: Actor, q: number) => quote(a, q)),
    addSupplementary: vi.fn(async (a: Actor, jobId: string) => {
      if (!ownsJob(a.vendorId, jobId)) throw new actual.VendorQuoteError('Job not found', 404);
      return { id: 99 };
    }),
  };
});
vi.mock('@/server/vendorPortal/readyReturn', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/vendorPortal/readyReturn')>();
  const { VendorQuoteError } = await import('@/server/vendorPortal/lifecycle.input');
  return {
    ...actual,
    markReadyToReturn: vi.fn(async (a: Actor, jobId: string) => {
      if (!ownsJob(a.vendorId, jobId)) throw new VendorQuoteError('Job not found', 404);
      return { status: 'READY_RETURN', at: '2026-10-19T00:00:00.000Z' };
    }),
    setEstimatedReadyAt: vi.fn(async (a: Actor, qid: number) => {
      if (!ownsQuote(a.vendorId, qid)) throw new VendorQuoteError('Quote not found', 404);
      return { id: qid };
    }),
  };
});
vi.mock('@/server/vendorPortal/uploads', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/vendorPortal/uploads')>();
  const { VendorQuoteError } = await import('@/server/vendorPortal/lifecycle.input');
  return {
    ...actual,
    storeVendorUpload: vi.fn(async (a: Actor, input: { quotationId?: number | null }) => {
      if (input.quotationId != null && !ownsQuote(a.vendorId, input.quotationId)) throw new VendorQuoteError('Quote not found', 404);
      m.vendorIds.push(a.vendorId);
      return { url: '/uploads/vendor/x.pdf', contentType: 'application/pdf', size: 5, attachedToQuotation: false };
    }),
  };
});

import * as login from '../auth/login/route';
import * as logout from '../auth/logout/route';
import * as me from '../auth/me/route';
import * as password from '../auth/password/route';
import * as photo from '../jobs/[id]/photos/[index]/route';
import * as readyReturn from '../jobs/[id]/ready-return/route';
import * as jobDetail from '../jobs/[id]/route';
import * as supplementary from '../jobs/[id]/supplementary/route';
import * as jobs from '../jobs/route';
import * as kpis from '../kpis/route';
import * as estimatedReady from '../quotations/[qid]/estimated-ready/route';
import * as quotation from '../quotations/[qid]/route';
import * as templates from '../templates/route';
import * as uploads from '../uploads/route';

// ── Request builders ───────────────────────────────────────────────────────
type Method = 'GET' | 'POST' | 'PATCH';
interface Opts { cookie?: boolean; origin?: string; query?: string }
type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
/** Route handlers have per-route param shapes; the table drives them uniformly. */
const h = (fn: unknown): Handler => fn as Handler;

const KEY = '3f1c1d2e-8a4b-4c5d-9e6f-0a1b2c3d4e5f';

function jsonReq(method: Method, url: string, body: unknown, o: Opts = {}): NextRequest {
  const headers: Record<string, string> = { host: 'localhost', origin: o.origin ?? 'http://localhost', 'idempotency-key': KEY };
  if (o.cookie !== false) headers.cookie = 'fleetops_vendor=tok';
  if (method !== 'GET') headers['content-type'] = 'application/json';
  return new NextRequest(`http://localhost${url}${o.query ?? ''}`, {
    method, headers, ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
  });
}

async function uploadReq(quotationId: string | null, o: Opts = {}): Promise<NextRequest> {
  const form = new FormData();
  form.append('file', new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], 'q.pdf', { type: 'application/pdf' }));
  if (quotationId != null) form.append('quotationId', quotationId);
  const encoded = new Response(form);
  const bytes = new Uint8Array(await encoded.arrayBuffer());
  const headers: Record<string, string> = {
    host: 'localhost', origin: o.origin ?? 'http://localhost',
    'content-type': encoded.headers.get('content-type') ?? '', 'content-length': String(bytes.length),
  };
  if (o.cookie !== false) headers.cookie = 'fleetops_vendor=tok';
  return new NextRequest('http://localhost/api/vendor/uploads', { method: 'POST', headers, body: bytes });
}

/** One row per route file × exported method. `id` is the resource the URL / body names. */
interface Row {
  file: string;
  method: Method;
  handler: Handler;
  mutating: boolean;
  kind: 'session' | 'login' | 'logout';
  /** Which id this route is scoped by; null = vendor-wide (no client id). */
  resource: 'job' | 'quote' | null;
  call: (id: string, o?: Opts) => Promise<Response>;
}

const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) });
const run = (h: Handler, req: NextRequest | Promise<NextRequest>, params: Record<string, string> = {}) =>
  Promise.resolve(req).then((r) => h(r, ctx(params)));

const QID: Record<string, string> = { own: '11', foreign: '22', missing: '33' };
const JID: Record<string, string> = { own: 'job-a', foreign: 'job-b', missing: 'job-z' };

const TABLE: Row[] = [
  { file: 'auth/login/route.ts', method: 'POST', handler: h(login.POST), mutating: true, kind: 'login', resource: null,
    call: (_id, o) => run(h(login.POST), jsonReq('POST', '/api/vendor/auth/login', { username: 'ali@ace', password: 'x' }, { ...o, cookie: false })) },
  { file: 'auth/logout/route.ts', method: 'POST', handler: h(logout.POST), mutating: true, kind: 'logout', resource: null,
    call: (_id, o) => run(h(logout.POST), jsonReq('POST', '/api/vendor/auth/logout', {}, o)) },
  { file: 'auth/me/route.ts', method: 'GET', handler: h(me.GET), mutating: false, kind: 'session', resource: null,
    call: (_id, o) => run(h(me.GET), jsonReq('GET', '/api/vendor/auth/me', null, o)) },
  { file: 'auth/password/route.ts', method: 'POST', handler: h(password.POST), mutating: true, kind: 'session', resource: null,
    call: (_id, o) => run(h(password.POST), jsonReq('POST', '/api/vendor/auth/password', { current: 'a', next: 'b' }, o)) },
  { file: 'jobs/route.ts', method: 'GET', handler: h(jobs.GET), mutating: false, kind: 'session', resource: null,
    call: (_id, o) => run(h(jobs.GET), jsonReq('GET', '/api/vendor/jobs', null, o)) },
  { file: 'jobs/[id]/route.ts', method: 'GET', handler: h(jobDetail.GET), mutating: false, kind: 'session', resource: 'job',
    call: (id, o) => run(h(jobDetail.GET), jsonReq('GET', `/api/vendor/jobs/${id}`, null, o), { id }) },
  { file: 'jobs/[id]/photos/[index]/route.ts', method: 'GET', handler: h(photo.GET), mutating: false, kind: 'session', resource: 'job',
    call: (id, o) => run(h(photo.GET), jsonReq('GET', `/api/vendor/jobs/${id}/photos/0`, null, o), { id, index: '0' }) },
  { file: 'jobs/[id]/ready-return/route.ts', method: 'POST', handler: h(readyReturn.POST), mutating: true, kind: 'session', resource: 'job',
    call: (id, o) => run(h(readyReturn.POST), jsonReq('POST', `/api/vendor/jobs/${id}/ready-return`, {}, o), { id }) },
  { file: 'jobs/[id]/supplementary/route.ts', method: 'POST', handler: h(supplementary.POST), mutating: true, kind: 'session', resource: 'job',
    call: (id, o) => run(h(supplementary.POST), jsonReq('POST', `/api/vendor/jobs/${id}/supplementary`, { lines: [] }, o), { id }) },
  { file: 'kpis/route.ts', method: 'GET', handler: h(kpis.GET), mutating: false, kind: 'session', resource: null,
    call: (_id, o) => run(h(kpis.GET), jsonReq('GET', '/api/vendor/kpis', null, o)) },
  { file: 'quotations/[qid]/estimated-ready/route.ts', method: 'PATCH', handler: h(estimatedReady.PATCH), mutating: true, kind: 'session', resource: 'quote',
    call: (qid, o) => run(h(estimatedReady.PATCH),
      jsonReq('PATCH', `/api/vendor/quotations/${qid}/estimated-ready`, { estimatedReadyAt: null, expectedRevision: 1 }, o), { qid }) },
  { file: 'quotations/[qid]/route.ts', method: 'PATCH', handler: h(quotation.PATCH), mutating: true, kind: 'session', resource: 'quote',
    call: (qid, o) => run(h(quotation.PATCH),
      jsonReq('PATCH', `/api/vendor/quotations/${qid}`, { action: 'submit', lines: [], expectedRevision: 1 }, o), { qid }) },
  { file: 'templates/route.ts', method: 'GET', handler: h(templates.GET), mutating: false, kind: 'session', resource: null,
    call: (_id, o) => run(h(templates.GET), jsonReq('GET', '/api/vendor/templates', null, o)) },
  { file: 'uploads/route.ts', method: 'POST', handler: h(uploads.POST), mutating: true, kind: 'session', resource: 'quote',
    call: (qid, o) => run(h(uploads.POST), uploadReq(qid, o)) },
];

const idFor = (row: Row, which: 'own' | 'foreign' | 'missing') => (row.resource === 'job' ? JID[which] : QID[which]);

beforeEach(() => {
  m.enabled = true;
  m.principal = { ...m.principal, mustChangePassword: false };
  m.vendorIds = [];
});

describe.each(TABLE)('$method /api/vendor/$file', (row) => {
  it('(a) no session cookie', async () => {
    const res = await row.call(idFor(row, 'own'), { cookie: false });
    if (row.kind === 'login') {
      // Login needs no cookie; unknown credentials get the generic 401.
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ success: false, error: 'Invalid username or password' });
    } else if (row.kind === 'logout') {
      expect(res.status).toBe(200); // idempotent
    } else {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ success: false, error: 'Not signed in' });
    }
  });

  it('(b) portal switched off', async () => {
    m.enabled = false;
    const res = await row.call(idFor(row, 'own'));
    // Logout must always clear the cookie, even with the portal off.
    expect(res.status).toBe(row.kind === 'logout' ? 200 : 503);
  });

  it.runIf(row.mutating)('(c) foreign Origin on a mutation → 403', async () => {
    const res = await row.call(idFor(row, 'own'), { origin: 'https://evil.example' });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ success: false, error: 'Forbidden' });
  });

  it.runIf(row.resource !== null)("(d) another vendor's id is indistinguishable from a missing one (404, same body)", async () => {
    const own = await row.call(idFor(row, 'own'));
    expect(own.status).toBeLessThan(300);
    const foreign = await row.call(idFor(row, 'foreign'));
    const missing = await row.call(idFor(row, 'missing'));
    expect(foreign.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(await foreign.text()).toBe(await missing.text());
    expect(m.vendorIds.length).toBeGreaterThan(0);
    expect(new Set(m.vendorIds)).toEqual(new Set([VENDOR_A]));
  });

  it.runIf(row.method === 'GET' && row.resource === null)('(d) vendor-wide reads use only the session vendorId', async () => {
    const res = await row.call('', { query: '?vendorId=vnd-B' });
    // A client-supplied vendorId is either rejected (strict query) or ignored.
    if (res.status < 300) expect(new Set(m.vendorIds)).toEqual(new Set([VENDOR_A]));
    else expect(res.status).toBe(400);
    expect(m.vendorIds).not.toContain('vnd-B');
  });
});

describe('password change is scoped to the session user', () => {
  it('looks up the signed-in username, never one from the request', async () => {
    const users = await import('@/server/vendorPortal/users');
    const res = await password.POST(jsonReq('POST', '/api/vendor/auth/password', { current: 'a', next: 'b' }));
    expect(res.status).toBe(401);
    expect(vi.mocked(users.findVendorUserForLogin)).toHaveBeenCalledWith(expect.anything(), 'ali@ace');
    vi.mocked(users.findVendorUserForLogin).mockClear();
    await password.POST(jsonReq('POST', '/api/vendor/auth/password', { current: 'a', next: 'b', username: 'bob@other' }));
    expect(vi.mocked(users.findVendorUserForLogin).mock.calls.map((c) => c[1])).toEqual(['ali@ace']);
  });
});

describe('meta: the table covers every vendor route and method', () => {
  it('lists every route.ts under src/app/api/vendor and every exported method', () => {
    const root = path.join(process.cwd(), 'src/app/api/vendor');
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name === 'route.ts') {
          const rel = path.relative(root, p).split(path.sep).join('/');
          const src = fs.readFileSync(p, 'utf8');
          for (const mm of src.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g)) {
            found.push(`${mm[1]} ${rel}`);
          }
        }
      }
    };
    walk(root);
    const listed = TABLE.map((r) => `${r.method} ${r.file}`);
    expect([...found].sort()).toEqual([...listed].sort());
  });
});
