// Mobile vehicle-condition contract suite (plan Task 5.1, spec §7). Every
// mobile voucher-form route × method — plus the photo upload's
// `vehicle-condition` branch — is driven through its REAL handler. Only the
// session verifier and the data layer are stubbed; the stubs scope by the
// mobile user they are given, like the DB does, so a foreign voucher looks
// exactly like a missing one. Matrix: no token 401 · foreign voucher 404 ·
// locked 409 (where a lock applies) · bad input 400 · feature flag off 404
// (flag-gated routes) / unchanged (the rest). A meta-test fails when a route
// file or exported method is not in the table; a leak test pins what the
// condition GET / PUT / prefill answers may never carry.
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { findVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { lockedSectionChanges, sectionOfSlot } from '@/lib/vehicleVouchers/sectionLocks';
import { findBaseline } from '@/server/vehicleCondition/store.read';
import { W, C_OPEN, C_CLOSE, C_FOREIGN, FOREIGN_SECRETS, conditionDto, foreignBaseline } from './world';

vi.mock('@/lib/db', () => ({ getPool: vi.fn(async () => ({})), getReadPool: vi.fn(async () => ({})), sql: {} }));
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true, remaining: 9, resetIn: 0, justTripped: false })),
}));
vi.mock('@/lib/vehicleCondition/flag', () => ({ conditionEnabled: () => W.flag }));
vi.mock('@/lib/mobile-auth', () => ({
  getMobileUserFromRequest: vi.fn(async (req: NextRequest) => {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer /, '');
    return W.users[token] ?? null;
  }),
}));
vi.mock('@/lib/mailer', () => ({
  getMailerStatus: () => ({ enabled: W.mailer }),
  MAX_ATTACHMENT_BYTES: 10 * 1024 * 1024,
  MailAttachmentTooLarge: class extends Error {},
}));

vi.mock('@/server/vehicleVoucherForms/store', () => {
  class SectionLockedError extends Error {
    sections: string[];
    constructor(sections: string[]) { super('This part of the form was signed and is locked'); this.sections = sections; }
  }
  const tpl = (t: string) => findVoucherTemplate(t);
  const owned = (id: number) => W.vouchers.get(id) ?? null;
  return {
    SectionLockedError,
    findTemplate: tpl,
    getVoucherFormWithOwner: vi.fn(async (id: number) => {
      const v = owned(id);
      return v ? { form: structuredClone(v.form), createdByMobileUser: v.owner } : null;
    }),
    listVoucherForms: vi.fn(async (filter: { createdByMobileUserId: string }) =>
      [...W.vouchers.values()].filter((v) => v.owner === filter.createdByMobileUserId).map((v) => v.form)),
    createVoucherForm: vi.fn(async (input: { jobId: string | null; vehicleNumber: string | null }) =>
      ({ id: 99, status: 'DRAFT', jobId: input.jobId, vehicleNumber: input.vehicleNumber })),
    finalizeVoucher: vi.fn(async (id: number, pdfUrl: string) => ({ ...owned(id)!.form, status: 'SIGNED', pdfUrl })),
    voidUnsignedDraft: vi.fn(async (id: number) => ({ ...owned(id)!.form, status: 'VOID' })),
    updateVoucherFormDataGuarded: vi.fn(async (id: number, formData: Record<string, unknown>, mode: string) => {
      const v = owned(id)!;
      if (v.form.status !== 'DRAFT') return { status: 'not-draft' };
      const changed = lockedSectionChanges(v.form.formData, formData as never, v.form.sectionLocks ?? {});
      if (changed.length && mode === 'strict') return { status: 'section-locked', sections: changed };
      return { status: 'ok', form: v.form, droppedSections: changed };
    }),
    addSignature: vi.fn(async (id: number, input: { slotKey: string }) => {
      const v = owned(id)!;
      if (v.form.status !== 'DRAFT') return null;
      const section = sectionOfSlot(tpl(v.form.voucherType)!, input.slotKey);
      if (!section) throw new Error(`Unknown signature slot: ${input.slotKey}`);
      const signed = v.form.signatures.some((s) => s.slotKey === input.slotKey);
      if (Object.hasOwn(v.form.sectionLocks ?? {}, section) && signed) throw new SectionLockedError([section]);
      return v.form;
    }),
  };
});

vi.mock('@/server/vehicleCondition/store', async () => {
  const { ConditionError } = await vi.importActual<typeof import('@/server/vehicleCondition/errors')>('@/server/vehicleCondition/errors');
  return {
    ConditionError,
    conditionSpecFor: (tpl: { sections: { key: string; condition?: unknown }[] }, key: string) =>
      tpl.sections.find((s) => s.key === key)?.condition ?? null,
    getConditionsForVoucher: vi.fn(async (voucherId: number, caller: { mobileUserId: string }) => {
      if (W.vouchers.get(voucherId)?.owner !== caller.mobileUserId) throw new ConditionError('NOT_FOUND', 'Voucher or condition not found');
      return [...W.conditions.values()].filter((c) => c.voucherId === voucherId).map((c) => conditionDto(c));
    }),
    upsertCondition: vi.fn(async (caller: { mobileUserId: string }, voucherId: number, sectionKey: string) => {
      const v = W.vouchers.get(voucherId);
      if (v?.owner !== caller.mobileUserId) throw new ConditionError('NOT_FOUND', 'Voucher or condition not found');
      if (Object.hasOwn(v.form.sectionLocks ?? {}, sectionKey)) throw new ConditionError('SECTION_LOCKED', 'locked');
      return conditionDto([...W.conditions.values()].find((c) => c.voucherId === voucherId && c.sectionKey === sectionKey)!);
    }),
  };
});
vi.mock('@/server/vehicleCondition/store.read', () => ({ findBaseline: vi.fn(async () => foreignBaseline()) }));
vi.mock('@/server/vehicleCondition/schema', () => ({ hasVehicleConditionSchema: vi.fn(async () => true) }));
vi.mock('@/server/vehicleCondition/store.photos', async () => {
  const { ConditionError } = await vi.importActual<typeof import('@/server/vehicleCondition/errors')>('@/server/vehicleCondition/errors');
  return {
    getConditionPhotoContext: vi.fn(async (caller: { mobileUserId: string }, conditionId: string) => {
      const c = W.conditions.get(conditionId);
      if (!c || W.vouchers.get(c.voucherId)?.owner !== caller.mobileUserId) throw new ConditionError('NOT_FOUND', 'Voucher or condition not found');
      return {
        vehicleNumber: c.vehicleNumber, inspectorName: 'Ahmad', locked: c.locked, voucherStatus: 'DRAFT',
        gps: { status: 'DENIED', lat: null, lng: null, accuracyM: null }, existing: null,
      };
    }),
    linkConditionPhoto: vi.fn(async () => ({ created: true })),
  };
});
vi.mock('@/server/vehicleCondition/stamp', () => ({
  parseFormGps: () => null,
  pickStampGps: (a: unknown) => a ?? null,
  UnsupportedImageError: class extends Error {},
  stampConditionPhoto: vi.fn(async (buf: Buffer) => ({
    stamped: buf, original: buf, contentType: 'image/jpeg', originalContentType: 'image/jpeg', originalExtension: 'jpg',
  })),
}));
vi.mock('@/server/vehicleCondition/prefillQueries', () => ({
  loadPrefillJob: vi.fn(async (_p: unknown, jobId: string) => W.jobs[jobId] ?? null),
  loadFleetInfo: vi.fn(async () => new Map()),
  loadSignedStagePlates: vi.fn(async () => new Map()),
  loadAgreements: vi.fn(async () => new Map([['SNB4821K', { agreementNo: 'AG-OWN-1', customerEmail: 'own.customer@cust.test' }]])),
}));
vi.mock('@/server/mobile/jobAssignment', () => ({
  callerJobAccess: vi.fn(async (_p: unknown, jobId: string, who: { id: string }) =>
    (W.jobOwners[jobId] === who.id ? 'OK' : 'NOT_ASSIGNED')),
}));
vi.mock('@/server/vehicleReadings/latest', () => ({ listLatestReadings: vi.fn(async () => []) }));
vi.mock('@/server/vehicleCondition/pdfConditions', () => ({ loadVoucherPdfConditions: vi.fn(async () => ({})) }));
vi.mock('@/server/vehicleVoucherForms/pdf', () => ({ DRAFT_WATERMARK: 'DRAFT', renderVoucherPdf: vi.fn(async () => new Uint8Array([37, 80, 68, 70])) }));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: vi.fn(async () => Buffer.from([1])) }));
vi.mock('@/server/vehicleVoucherForms/attach', () => ({ attachVoucherPdfToJob: vi.fn(async () => {}) }));
vi.mock('@/server/vehicleVoucherForms/sendCopy', () => ({
  VOUCHER_PDF_URL: /^\/uploads\/voucher-forms\/(\d{1,10})\/([0-9a-f-]{36})\.pdf$/,
  sendVoucherCopy: vi.fn(async () => ({ accepted: ['c@cust.test'], rejected: [] })),
}));
vi.mock('@/server/sharepoint/store', () => ({
  putUpload: vi.fn(async (a: { relativeKey: string }) => ({ appUrl: `/uploads/${a.relativeKey}` })),
}));
vi.mock('@/server/sharepoint/serve', () => ({
  resolveServedBytes: vi.fn(async () => ({ buffer: Buffer.from('%PDF-1.7'), contentType: 'application/pdf' })),
}));
vi.mock('@/server/detailingPhotos', () => ({ getDetailingJobPhotoUrls: vi.fn(async () => []) }));
vi.mock('@/server/db', () => ({ db: {} }));
vi.mock('@/server/customerClaims', () => ({ attachClaimPhotos: vi.fn() }));
vi.mock('@/server/vehicleReadings/store', () => ({ attachReadingPhoto: vi.fn() }));

import * as list from '../route';
import * as one from '../[id]/route';
import * as conditions from '../[id]/conditions/route';
import * as conditionPut from '../[id]/conditions/[sectionKey]/route';
import * as prefill from '../[id]/prefill/route';
import * as sign from '../[id]/sign/route';
import * as generate from '../[id]/generate/route';
import * as send from '../[id]/send/route';
import * as voidRoute from '../[id]/void/route';
import * as pdf from '../[id]/pdf/route';
import * as preview from '../[id]/preview/route';
import * as photos from '../../photos/route';
import { createVoucherForm, listVoucherForms } from '@/server/vehicleVoucherForms/store';

type Handler = (req: NextRequest, ctx: { params: Promise<{ id: string; sectionKey: string }> }) => Promise<Response>;
interface Input { id?: string; body?: unknown; qs?: string }
interface Route {
  file: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH';
  handler: Handler;
  url: (id: string) => string;
  params?: Record<string, string>;
  /** VEHICLE_CONDITION_ENABLED off → 404 (else: answers as with the flag on, or `flagOffStatus`). */
  gated: boolean;
  /** Ungated route that still answers differently with the flag off (create: 409 CONDITION_REQUIRED). */
  flagOffStatus?: number;
  ok: Input & { status: number };
  foreign?: Input;
  locked?: Input & { code?: string };
  bad?: Input;
  multipart?: boolean;
}

const PHOTO_FIELDS = (conditionId: string, clientPhotoId = 'b6b1f2c4-6a0e-4d55-9f3a-1c2d3e4f5a6b') =>
  ({ category: 'vehicle-condition', clientPhotoId, conditionId, kind: 'MARK' });
const COND_BODY = {
  id: C_CLOSE, odometerKm: 1500, energy: 'FUEL', fuelEighths: 5, batteryPct: null, remarks: '',
  gps: { status: 'DENIED' }, capturedAt: '2026-10-21T02:00:00.000Z', marks: [],
};
const SIGN = (slotKey: string) => ({ slotKey, name: 'Ahmad', signatureClientPhotoId: 'sig-1' });

const V = '/api/mobile/voucher-forms';
const ROUTES: Route[] = [
  { file: 'voucher-forms/route.ts', method: 'POST', handler: list.POST as Handler, url: () => V, gated: false,
    ok: { body: { voucherType: 'rental-st-commercial', vehicleNumber: 'SNB4821K', formData: {} }, status: 201 },
    flagOffStatus: 409, bad: { body: { formData: {} } } },
  { file: 'voucher-forms/route.ts', method: 'GET', handler: list.GET as Handler, url: () => V, gated: false, ok: { status: 200 } },
  { file: 'voucher-forms/[id]/route.ts', method: 'GET', handler: one.GET as Handler, url: (id) => `${V}/${id}`, gated: false,
    ok: { id: '42', status: 200 }, foreign: { id: '77' }, bad: { id: 'abc' } },
  { file: 'voucher-forms/[id]/route.ts', method: 'PATCH', handler: one.PATCH as Handler, url: (id) => `${V}/${id}`, gated: false,
    ok: { id: '42', body: { formData: { 'close.remoteKeySet': 'Qty 1' } }, status: 200 },
    foreign: { id: '77', body: { formData: {} } },
    locked: { id: '42', body: { formData: { 'open.staff': 'Changed' }, mode: 'strict' }, code: 'SECTION_LOCKED' },
    bad: { id: '42', body: { formData: 'nope' } } },
  { file: 'voucher-forms/[id]/conditions/route.ts', method: 'GET', handler: conditions.GET as Handler, url: (id) => `${V}/${id}/conditions`,
    gated: true, ok: { id: '42', status: 200 }, foreign: { id: '77' }, bad: { id: 'abc' } },
  { file: 'voucher-forms/[id]/conditions/[sectionKey]/route.ts', method: 'PUT', handler: conditionPut.PUT as Handler,
    url: (id) => `${V}/${id}/conditions/close`, params: { sectionKey: 'close' }, gated: true,
    ok: { id: '42', body: COND_BODY, status: 200 }, foreign: { id: '77', body: COND_BODY },
    bad: { id: '42', body: { ...COND_BODY, id: 'not-a-uuid' } } },
  { file: 'voucher-forms/[id]/prefill/route.ts', method: 'GET', handler: prefill.GET as Handler, url: (id) => `${V}/${id}/prefill`,
    gated: false, ok: { id: '42', status: 200 }, foreign: { id: '77' }, bad: { id: '42', qs: '?visitSeq=0' } },
  { file: 'voucher-forms/[id]/sign/route.ts', method: 'POST', handler: sign.POST as Handler, url: (id) => `${V}/${id}/sign`, gated: false,
    ok: { id: '42', body: SIGN('close-hirer'), status: 200 }, foreign: { id: '77', body: SIGN('close-hirer') },
    locked: { id: '42', body: SIGN('open-hirer'), code: 'SECTION_LOCKED' }, bad: { id: '42', body: { slotKey: 'close-hirer' } } },
  { file: 'voucher-forms/[id]/generate/route.ts', method: 'POST', handler: generate.POST as Handler, url: (id) => `${V}/${id}/generate`,
    gated: false, ok: { id: '43', body: {}, status: 200 }, foreign: { id: '77', body: {} },
    locked: { id: '45', body: {}, code: 'VOUCHER_LOCKED' }, bad: { id: '42', body: { surprise: true } } },
  { file: 'voucher-forms/[id]/send/route.ts', method: 'POST', handler: send.POST as Handler, url: (id) => `${V}/${id}/send`, gated: false,
    ok: { id: '43', body: { to: ['c@cust.test'] }, status: 200 }, foreign: { id: '77', body: { to: ['c@cust.test'] } },
    locked: { id: '42', body: { to: ['c@cust.test'] }, code: 'NOT_SIGNED' }, bad: { id: '43', body: { to: ['not-an-email'] } } },
  { file: 'voucher-forms/[id]/void/route.ts', method: 'POST', handler: voidRoute.POST as Handler, url: (id) => `${V}/${id}/void`, gated: false,
    ok: { id: '44', body: { reason: 'Wrong form' }, status: 200 }, foreign: { id: '77', body: { reason: 'Wrong form' } },
    locked: { id: '42', body: { reason: 'Wrong form' }, code: 'VOUCHER_SIGNED' }, bad: { id: '44', body: {} } },
  { file: 'voucher-forms/[id]/preview/route.ts', method: 'GET', handler: preview.GET as Handler, url: (id) => `${V}/${id}/preview`, gated: false,
    ok: { id: '42', status: 200 }, foreign: { id: '77' }, locked: { id: '43', code: 'VOUCHER_LOCKED' }, bad: { id: 'abc' } },
  { file: 'voucher-forms/[id]/pdf/route.ts', method: 'GET', handler: pdf.GET as Handler, url: (id) => `${V}/${id}/pdf`, gated: false,
    ok: { id: '43', status: 200 }, foreign: { id: '77' }, bad: { id: 'abc' } },
  { file: 'photos/route.ts', method: 'POST', handler: photos.POST as unknown as Handler, url: () => '/api/mobile/photos',
    gated: true, multipart: true, ok: { body: PHOTO_FIELDS(C_CLOSE), status: 201 }, foreign: { body: PHOTO_FIELDS(C_FOREIGN) },
    locked: { body: PHOTO_FIELDS(C_OPEN), code: 'SECTION_LOCKED' }, bad: { body: PHOTO_FIELDS(C_CLOSE, 'not-a-uuid') } },
];

function call(route: Route, input: Input, token: string | null = 'tok-a'): Promise<Response> {
  const id = input.id ?? '';
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  let body: BodyInit | undefined;
  if (route.multipart) {
    const form = new FormData();
    form.append('photo', new File([new Uint8Array([255, 216, 255, 217])], 'p.jpg', { type: 'image/jpeg' }));
    for (const [k, v] of Object.entries((input.body ?? {}) as Record<string, string>)) form.append(k, v);
    body = form;
  } else if (route.method !== 'GET') {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(input.body ?? {});
  }
  const req = new NextRequest(`http://x${route.url(id)}${input.qs ?? ''}`, { method: route.method, headers, body });
  return route.handler(req, { params: Promise.resolve({ id, sectionKey: route.params?.sectionKey ?? '' }) });
}

const label = (r: Route) => `${r.method} ${r.file}`;
const text = async (res: Response) => (res.headers.get('content-type')?.includes('json') ? JSON.stringify(await res.json()) : '');

beforeEach(() => {
  W.reset();
  vi.clearAllMocks();
});

describe('mobile voucher-form + condition photo routes — contract matrix', () => {
  it.each(ROUTES.map((r) => [label(r), r] as const))('%s · own request succeeds (harness sanity)', async (_l, r) => {
    expect((await call(r, r.ok)).status).toBe(r.ok.status);
  });

  it.each(ROUTES.map((r) => [label(r), r] as const))('%s · no token → 401', async (_l, r) => {
    const res = await call(r, r.ok, null);
    expect(res.status).toBe(401);
  });

  it.each(ROUTES.filter((r) => r.foreign).map((r) => [label(r), r] as const))(
    '%s · another CCR\'s voucher → 404, nothing of it in the answer', async (_l, r) => {
      const res = await call(r, r.foreign!);
      expect(res.status).toBe(404);
      const out = await text(res);
      for (const secret of FOREIGN_SECRETS) expect(out).not.toContain(secret);
    });

  it.each(ROUTES.filter((r) => r.locked).map((r) => [label(r), r] as const))('%s · locked / wrong state → 409', async (_l, r) => {
    const res = await call(r, r.locked!);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ success: false, code: r.locked!.code });
  });

  it.each(ROUTES.filter((r) => r.bad).map((r) => [label(r), r] as const))('%s · bad input → 400', async (_l, r) => {
    expect((await call(r, r.bad!)).status).toBe(400);
  });

  it.each(ROUTES.map((r) => [label(r), r] as const))('%s · flag off → 404 when gated, else unchanged', async (_l, r) => {
    W.flag = false;
    const res = await call(r, r.ok);
    expect(res.status).toBe(r.gated ? 404 : r.flagOffStatus ?? r.ok.status);
  });

  it('flag off: prefill answers enabled:false with no sections', async () => {
    W.flag = false;
    const r = ROUTES.find((x) => x.file.includes('prefill'))!;
    expect(await (await call(r, r.ok)).json()).toEqual({ success: true, data: { enabled: false, sections: [] } });
  });

  it('list is scoped to the caller; create drops a job the caller is not on', async () => {
    await call(ROUTES[1], {});
    expect(listVoucherForms).toHaveBeenCalledWith(expect.objectContaining({ createdByMobileUserId: 'mu-a' }));
    await call(ROUTES[0], { body: { voucherType: 'rental-st-commercial', jobId: 'job-b', formData: {} } });
    expect(createVoucherForm).toHaveBeenCalledWith(expect.objectContaining({ jobId: null }));
  });

  it('send with the mailer off → 503 (never a silent success)', async () => {
    W.mailer = false;
    const r = ROUTES.find((x) => x.file.includes('send'))!;
    expect((await call(r, r.ok)).status).toBe(503);
  });

  it('meta: every route file + exported method under voucher-forms/** and photos is in the table', () => {
    const root = path.resolve(__dirname, '..', '..');
    const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name === 'route.ts' ? [path.join(dir, e.name)] : []));
    const files = [...walk(path.join(root, 'voucher-forms')), path.join(root, 'photos', 'route.ts')];
    const found = files.flatMap((f) => {
      const src = fs.readFileSync(f, 'utf8');
      const rel = path.relative(root, f).split(path.sep).join('/');
      return [...src.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => `${m[1]} ${rel}`);
    });
    expect(found.sort()).toEqual(ROUTES.map(label).sort());
  });
});

describe('leaks — condition GET / PUT / prefill', () => {
  const NEVER = [...FOREIGN_SECRETS, '.orig.'];
  const byFile = (needle: string) => ROUTES.find((r) => r.file.includes(needle))!;

  it('conditions GET: baseline from another voucher carries readings + marks only; no originals', async () => {
    const res = await call(byFile('conditions/route'), { id: '42' });
    expect(res.status).toBe(200);
    const out = await text(res);
    expect(out).toContain(foreignBaseline().marks[0].id); // the pre-existing pin is there…
    for (const s of NEVER) expect(out, s).not.toContain(s); // …nothing else of the other voucher
  });

  it('cross-voucher baseline: full for a job the caller is on, marks-only for a manual voucher (spec §7)', async () => {
    const NOTE = 'FOREIGN-NOTE-scratched-by-hirer';
    const withNote = () => ({ ...foreignBaseline(), odometerKm: 98765, marks: foreignBaseline().marks.map((mk) => ({ ...mk, note: NOTE })) });
    vi.mocked(findBaseline).mockImplementation(async () => withNote() as never);
    try {
      const r = byFile('conditions/route');
      const onJob = await text(await call(r, { id: '42' }));
      expect(onJob).toContain(NOTE);
      expect(onJob).toContain('98765');
      W.vouchers.set(46, { owner: 'mu-a', form: { ...structuredClone(W.vouchers.get(42)!.form), id: 46, jobId: null, sectionLocks: {} } });
      const res = await call(r, { id: '46' });
      expect(res.status).toBe(200);
      const manual = await text(res);
      expect(manual).toContain(foreignBaseline().marks[0].id);
      for (const s of [...NEVER, NOTE, '98765']) expect(manual, s).not.toContain(s);
    } finally {
      vi.mocked(findBaseline).mockImplementation(async () => foreignBaseline() as never);
    }
  });

  it('condition PUT: the saved condition comes back without original photo urls', async () => {
    const r = byFile('[sectionKey]');
    const out = await text(await call(r, r.ok));
    expect(out).toContain('/uploads/vehicle-condition/');
    for (const s of NEVER) expect(out, s).not.toContain(s);
  });

  it('prefill: a voucher on a job the caller is not on gets no job email / agreement', async () => {
    const res = await call(byFile('prefill'), { id: '44' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.sections.length).toBeGreaterThan(0);
    for (const s of body.data.sections) expect(s).toMatchObject({ agreementNo: null, customerEmail: null, readings: null });
    const out = JSON.stringify(body);
    for (const s of [...NEVER, 'AG-OWN-1', 'own.customer@cust.test']) expect(out, s).not.toContain(s);
  });

  it('photo upload answer carries the stamped url only', async () => {
    const r = byFile('photos');
    const out = await text(await call(r, r.ok));
    expect(out).toContain('/uploads/vehicle-condition/');
    expect(out).not.toContain('.orig.');
  });
});

