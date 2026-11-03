// Vendor leak suite (spec §15 "Markup / customer-price leakage", plan Task
// 5.2). Every vendor route's happy path runs over POISONED storage rows that
// carry everything a vendor must never see — markup, customer prices,
// approver ids, staff e-mails, customer phone numbers, workflow keys,
// thresholds, raw storage URLs — and the serialised response must contain
// none of it. GET routes run the REAL repository + DTO mappers over a fake DB;
// mutation routes return what the real vendor mapper makes of poisoned rows.
// Error responses must never carry stack traces or SQL, and vendor e-mails
// never carry prices, markup or staff e-mails.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { FORBIDDEN_VENDOR_KEYS, toVendorQuotationDto } from '@/lib/vendorPortal/dto';

const { STAFF_EMAIL, CUSTOMER_PHONE } = vi.hoisted(() => ({
  STAFF_EMAIL: 'cce.siti@goldbell.com.sg',
  CUSTOMER_PHONE: '9123 4567',
}));

const POISON: Record<string, unknown> = {
  id: 11, workshop_job_id: 'job-a', quotation_id: 11, quotation_ref: 'Q-261019-ABCD', kind: 'ORIGINAL',
  status: 'APPROVED', job_status: 'ONGOING', revision: 2, subtotal: 640, tax_amount: 57.6, total_amount: 697.6,
  vehicle_number: 'SGP1234A', vehicle_model: 'Corolla', job_ref: 'J-77', name: 'Ace Motors',
  item_type: 'material', description: 'Brake pads', quantity: 2, unit_price: 320, total_price: 640, sort_order: 1,
  markup_factor: 1.5, customer_unit_price: 480, customer_total: 960, margin: 320,
  approved_by: 3, rejected_by: 4, assigned_approver: 7, approver_email: STAFF_EMAIL, created_by: STAFF_EMAIL,
  process_key: 'GB_QUOTA_MGR', manager_threshold_sgd: 1000, threshold: 1000,
  rejection_reason: `Too high — call ${STAFF_EMAIL} or ${CUSTOMER_PHONE}`,
  job_scope: `Front bumper. Customer ${CUSTOMER_PHONE}, CCE ${STAFF_EMAIL}`,
  remarks: `Ring ${CUSTOMER_PHONE} before collection; questions to ${STAFF_EMAIL}`,
  workshop_scopes: null,
  photo_urls: JSON.stringify(['/api/uploads/abc123', '/uploads/ccr/p1.jpg', '/api/files/secret']),
  draft_json: JSON.stringify([{ itemType: 'material', description: 'Pad', quantity: 1, unitPrice: 5, markupFactor: 1.5, customerTotal: 9 }]),
  action: 'REJECT', comment: `Reduce labour. ${STAFF_EMAIL} / ${CUSTOMER_PHONE}`, actor_name: STAFF_EMAIL, display_name: 'Ali',
  created_at: new Date('2026-10-19T02:00:00Z'), released_at: new Date('2026-10-18T02:00:00Z'),
  submitted_at: new Date('2026-10-18T05:00:00Z'), authorised_at: new Date('2026-10-19T03:00:00Z'),
  estimated_ready_at: null, completed_at: null, updated: new Date('2026-10-19T03:00:00Z'),
  lo_id: 11, lo_status: 'APPROVED', lo_released_at: new Date('2026-10-18T02:00:00Z'), lo_authorised_at: new Date('2026-10-19T03:00:00Z'),
  total_count: 1, awaiting_quote: 1, pending_approval: 2, authorised: 3, avg_hours: 4.5,
};

const POISON_DTO = toVendorQuotationDto(POISON, [POISON]);

const m = vi.hoisted(() => ({
  dbError: null as Error | null,
  error: null as Error | null,
}));

vi.mock('@/lib/db', () => {
  class Request {
    input() { return this; }
    async query() {
      if (m.dbError) throw m.dbError;
      return { recordset: [POISON], recordsets: [[POISON]], rowsAffected: [1] };
    }
  }
  const pool = { request: () => new Request() };
  return { getReadPool: vi.fn(async () => pool), getPool: vi.fn(async () => pool), getLockPool: vi.fn(async () => pool), sql: { NVarChar: () => 'nv', Int: 'int', VarChar: () => 'vc' } };
});
vi.mock('@/lib/rate-limit', () => {
  const ok = async () => ({ allowed: true, remaining: 9, resetIn: 0, justTripped: false });
  return { checkRateLimit: vi.fn(ok), peekRateLimit: vi.fn(ok), resetRateLimit: vi.fn(async () => {}) };
});
vi.mock('@/server/vendorPortal/audit', () => ({ auditVendor: vi.fn(async () => {}) }));
vi.mock('@/server/vendorPortal/session', () => ({
  VENDOR_COOKIE: 'fleetops_vendor',
  vendorPortalEnabled: () => true,
  verifyVendorRequest: vi.fn(async () => ({
    vendorUserId: 'vu-a', vendorId: 'vnd-A', username: 'ali@ace', displayName: 'Ali', mustChangePassword: false,
  })),
  signVendorToken: vi.fn(async () => 'tok'),
  setVendorCookie: vi.fn(),
  clearVendorCookie: vi.fn(),
}));
vi.mock('@/server/vendorPortal/users', async (importOriginal) => {
  const bcrypt = (await import('bcryptjs')).default;
  const hash = await bcrypt.hash('Correct-Horse-9', 4);
  const user = {
    id: 'vu-a', vendorId: 'vnd-A', username: 'ali@ace', displayName: 'Ali', email: STAFF_EMAIL,
    passwordHash: hash, credentialVersion: 1, mustChangePassword: false, active: true, failedLogins: 0, lockedUntil: null,
  };
  return {
    ...(await importOriginal<typeof import('@/server/vendorPortal/users')>()),
    findVendorUserForLogin: vi.fn(async () => { if (m.error) throw m.error; return user; }),
    recordLoginFailure: vi.fn(),
    recordLoginSuccess: vi.fn(),
    changeOwnPassword: vi.fn(),
  };
});
vi.mock('@/server/vendorPortal/photoProxy', () => ({
  readVendorPhoto: vi.fn(async () => ({ buffer: Buffer.from([0xff, 0xd8, 0xff]), contentType: 'image/jpeg' })),
}));

const orThrow = <T,>(value: T): T => { if (m.error) throw m.error; return value; };
vi.mock('@/server/vendorPortal/lifecycle', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/vendorPortal/lifecycle')>()),
  saveDraft: vi.fn(async () => orThrow({ revision: 2, savedAt: '2026-10-19T00:00:00.000Z' })),
  submitQuote: vi.fn(async () => orThrow(POISON_DTO)),
  amendQuote: vi.fn(async () => orThrow(POISON_DTO)),
  withdrawQuote: vi.fn(async () => orThrow(POISON_DTO)),
  addSupplementary: vi.fn(async () => orThrow(POISON_DTO)),
}));
vi.mock('@/server/vendorPortal/readyReturn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/vendorPortal/readyReturn')>()),
  markReadyToReturn: vi.fn(async () => orThrow({ status: 'READY_RETURN', at: '2026-10-19T00:00:00.000Z' })),
  setEstimatedReadyAt: vi.fn(async () => orThrow(POISON_DTO)),
}));
vi.mock('@/server/vendorPortal/uploads', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/vendorPortal/uploads')>()),
  storeVendorUpload: vi.fn(async () => orThrow({ url: '/uploads/vendor/vnd-A/x.pdf', contentType: 'application/pdf', size: 5, attachedToQuotation: true })),
}));

import * as login from '../auth/login/route';
import * as me from '../auth/me/route';
import * as password from '../auth/password/route';
import * as readyReturn from '../jobs/[id]/ready-return/route';
import * as jobDetail from '../jobs/[id]/route';
import * as supplementary from '../jobs/[id]/supplementary/route';
import * as jobs from '../jobs/route';
import * as kpis from '../kpis/route';
import * as estimatedReady from '../quotations/[qid]/estimated-ready/route';
import * as quotation from '../quotations/[qid]/route';
import * as templates from '../templates/route';
import * as uploads from '../uploads/route';
import { QuoteLockBusy } from '@/server/vendorPortal/lifecycle.lock';
import { VendorQuoteError } from '@/server/vendorPortal/lifecycle.input';
import { VendorUserError } from '@/server/vendorPortal/users';
import { decisionMessage, releasedMessage } from '@/server/vendorPortal/notify';

const LEAK = /GB_QUOTA|threshold|@goldbell|customer_?price|margin/i;
const STORAGE = /\/api\/uploads\/|\/api\/files\//;
const INTERNALS = /at \w+ \(|SELECT |INSERT |UPDATE |\.ts:\d+/;
const PHONE = /9123\s?4567/;
const KEY = '3f1c1d2e-8a4b-4c5d-9e6f-0a1b2c3d4e5f';

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
const h = (fn: unknown): Handler => fn as Handler;

function req(method: string, url: string, body?: unknown): NextRequest {
  const headers: Record<string, string> = {
    host: 'localhost', origin: 'http://localhost', cookie: 'fleetops_vendor=tok', 'idempotency-key': KEY,
  };
  if (body !== undefined) headers['content-type'] = 'application/json';
  return new NextRequest(`http://localhost${url}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

async function uploadReq(): Promise<NextRequest> {
  const form = new FormData();
  form.append('file', new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], 'q.pdf', { type: 'application/pdf' }));
  form.append('quotationId', '11');
  const encoded = new Response(form);
  const bytes = new Uint8Array(await encoded.arrayBuffer());
  return new NextRequest('http://localhost/api/vendor/uploads', {
    method: 'POST',
    headers: {
      host: 'localhost', origin: 'http://localhost', cookie: 'fleetops_vendor=tok',
      'content-type': encoded.headers.get('content-type') ?? '', 'content-length': String(bytes.length),
    },
    body: bytes,
  });
}

interface Case { name: string; call: () => Promise<Response>; source: 'db' | 'service' }
const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) });

const CASES: Case[] = [
  { name: 'POST auth/login', source: 'service', call: () => h(login.POST)(req('POST', '/api/vendor/auth/login', { username: 'ali@ace', password: 'Correct-Horse-9' }), ctx({})) },
  { name: 'GET auth/me', source: 'db', call: () => h(me.GET)(req('GET', '/api/vendor/auth/me'), ctx({})) },
  { name: 'POST auth/password', source: 'service', call: () => h(password.POST)(req('POST', '/api/vendor/auth/password', { current: 'Correct-Horse-9', next: 'An0ther-Long-Phrase!' }), ctx({})) },
  { name: 'GET jobs', source: 'db', call: () => h(jobs.GET)(req('GET', '/api/vendor/jobs?bucket=AUTHORISED'), ctx({})) },
  { name: 'GET jobs/[id]', source: 'db', call: () => h(jobDetail.GET)(req('GET', '/api/vendor/jobs/job-a'), ctx({ id: 'job-a' })) },
  { name: 'POST jobs/[id]/ready-return', source: 'service', call: () => h(readyReturn.POST)(req('POST', '/api/vendor/jobs/job-a/ready-return', {}), ctx({ id: 'job-a' })) },
  { name: 'POST jobs/[id]/supplementary', source: 'service', call: () => h(supplementary.POST)(req('POST', '/api/vendor/jobs/job-a/supplementary', { lines: [] }), ctx({ id: 'job-a' })) },
  { name: 'GET kpis', source: 'db', call: () => h(kpis.GET)(req('GET', '/api/vendor/kpis'), ctx({})) },
  { name: 'PATCH quotations/[qid]/estimated-ready', source: 'service', call: () => h(estimatedReady.PATCH)(req('PATCH', '/api/vendor/quotations/11/estimated-ready', { estimatedReadyAt: null, expectedRevision: 2 }), ctx({ qid: '11' })) },
  ...(['draft', 'submit', 'amend', 'withdraw'] as const).map((action): Case => ({
    name: `PATCH quotations/[qid] ${action}`, source: 'service',
    call: () => h(quotation.PATCH)(req('PATCH', '/api/vendor/quotations/11',
      action === 'withdraw' ? { action, expectedRevision: 2 } : { action, lines: [], expectedRevision: 2 }), ctx({ qid: '11' })),
  })),
  { name: 'GET templates', source: 'db', call: () => h(templates.GET)(req('GET', '/api/vendor/templates'), ctx({})) },
  { name: 'POST uploads', source: 'service', call: async () => h(uploads.POST)(await uploadReq(), ctx({})) },
];

beforeEach(() => {
  m.dbError = null;
  m.error = null;
});

describe('fixtures are actually poisoned (guards the guard)', () => {
  it('the raw storage row trips every pattern the responses are checked against', () => {
    const raw = JSON.stringify(POISON);
    expect(raw).toMatch(FORBIDDEN_VENDOR_KEYS);
    expect(raw).toMatch(LEAK);
    expect(raw).toMatch(STORAGE);
    expect(raw).toMatch(PHONE);
  });
});

describe('the real mappers ran (not an empty response)', () => {
  it('job detail carries the vehicle, redacted CCR text and proxy photo URLs', async () => {
    const body = await (await CASES.find((c) => c.name === 'GET jobs/[id]')!.call()).text();
    expect(body).toContain('SGP1234A');
    expect(body).toContain('[hidden]');
    expect(body).toMatch(/\/api\/vendor\/jobs\/[^/]+\/photos\/0/);
    expect(body).toContain('Brake pads');
  });
  it('job list and quote responses carry vendor prices', async () => {
    expect(await (await CASES.find((c) => c.name === 'GET jobs')!.call()).text()).toContain('SGP1234A');
    expect(await (await CASES.find((c) => c.name === 'PATCH quotations/[qid] submit')!.call()).text()).toContain('"subtotal":640');
  });
});

describe.each(CASES)('$name — happy path', ({ call }) => {
  it('responds without markup, customer prices, staff identities, workflow keys, phones or storage URLs', async () => {
    const res = await call();
    expect(res.status).toBeLessThan(300);
    const body = await res.text();
    expect(body).not.toMatch(FORBIDDEN_VENDOR_KEYS);
    expect(body).not.toMatch(LEAK);
    expect(body).not.toMatch(STORAGE);
    expect(body).not.toMatch(PHONE);
    expect(body).not.toMatch(/\b(480|960)(\.0+)?\b/); // customer unit / total
  });
});

const MAPPED: Error[] = [
  new VendorQuoteError('Check the quote lines', 400),
  new VendorQuoteError('Quote not found', 404),
  new VendorQuoteError("This quote can't be changed now", 409),
  new VendorQuoteError('Vendor portal is not enabled', 503),
  new QuoteLockBusy(),
  new VendorUserError('Password does not meet the rules', 400),
];
const UNEXPECTED = Object.assign(
  new Error("SELECT q.markup_factor FROM quotations q WHERE q.vendor_id = 'vnd-A'; INSERT INTO x"),
  { stack: 'Error: boom\n    at readVendorQuotation (/app/src/server/vendorPortal/lifecycle.sql.ts:120:11)' },
);

describe.each(CASES)('$name — error responses', ({ call, source }) => {
  it.each([...MAPPED, UNEXPECTED].map((e) => [e.name + ': ' + e.message.slice(0, 30), e] as const))(
    'never leak internals (%s)',
    async (_label, error) => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      if (source === 'db') m.dbError = error;
      else m.error = error;
      const res = await call();
      const body = await res.text();
      expect(body).not.toMatch(INTERNALS);
      expect(body).not.toMatch(FORBIDDEN_VENDOR_KEYS);
      expect(body).not.toMatch(LEAK);
      if (error === UNEXPECTED) expect(res.status).toBe(500);
      spy.mockRestore();
    },
  );
});

describe('vendor e-mails', () => {
  const PRICE = /\$\s?\d/;
  const check = (msg: { subject: string; text: string; html: string }) => {
    for (const part of [msg.subject, msg.text, msg.html]) {
      expect(part).not.toMatch(PRICE);
      expect(part).not.toMatch(/markup|customer_?price|margin|GB_QUOTA|threshold/i);
      expect(part).not.toMatch(/@goldbell/i);
      expect(part).not.toMatch(PHONE);
    }
  };
  it('released', () => {
    check(releasedMessage({ quotationId: 11, vendorId: 'vnd-A', vehicleNumber: 'SGP1234A', workshopJobId: 'job-a' }, 'https://fleetops.example'));
  });
  it.each(['APPROVED', 'REJECTED'] as const)('%s', (decision) => {
    check(decisionMessage({
      decision, vehicleNumber: 'SGP1234A', kind: 'ORIGINAL', workshopJobId: 'job-a',
      reason: `Labour too high — ask ${STAFF_EMAIL} or call ${CUSTOMER_PHONE}`,
    }, 'https://fleetops.example'));
  });
});
