// Offline replay of a pre-open voucher (plan Task 2.9) against a real (fake)
// IndexedDB queue. The chain is the one the phone builds: draft PATCH →
// bodywork condition PUT → 8 walk-around shots → signature PNG → sign →
// generate. The idempotency test replays the queued generate into the real
// generate route and the real ensurePreopenCheck (DB faked, never reached).
import 'fake-indexeddb/auto';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WALKAROUND_ANGLES, walkaroundPhotoId, type WalkaroundAngle } from '@/lib/damageBilling/walkaround';
import { PREOPEN_BODYWORK_SECTION, PREOPEN_VOUCHER_TYPE } from '@/lib/preopen/types';
import { db, onSql, resetDb } from '@/server/damageBilling/__fixtures__/fakeDb';
import { clearQueue, enqueue, flushQueue, listQueued, resetBackoff, retryQueued, type QueuedItem } from './queue';
import { GENERATE_STALLED_MESSAGE, WALKAROUND_INCOMPLETE_QUEUE_MESSAGE } from './conflict409';
import { describeQueuedItem } from './queueDescribe';

const m = vi.hoisted(() => ({ found: vi.fn(), ensure: vi.fn() }));
vi.mock('@/lib/mobile/sessionOwner', () => ({
  currentOwnerId: () => 'test-owner',
  ownerFromToken: () => 'test-owner',
  ownerScopedKey: (k: string) => `test-owner:${k}`,
}));
// Server side of the replayed generate: the real route and ensurePreopenCheck.
vi.mock('@/lib/db', async () => (await import('@/server/damageBilling/__fixtures__/fakeDb')).dbModule);
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: async () => ({ id: 'mu-1' }) }));
vi.mock('@/server/vehicleVoucherForms/store', () => ({ getVoucherFormWithOwner: m.found, finalizeVoucher: vi.fn(), findTemplate: vi.fn() }));
vi.mock('@/server/vehicleVoucherForms/pdf', () => ({ renderVoucherPdf: vi.fn() }));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: vi.fn() }));
vi.mock('@/server/vehicleVoucherForms/attach', () => ({ attachVoucherPdfToJob: vi.fn() }));
vi.mock('@/server/sharepoint/store', () => ({ putUpload: vi.fn() }));
vi.mock('@/server/detailingPhotos', () => ({ getDetailingJobPhotoUrls: vi.fn(async () => []) }));
vi.mock('@/server/vehicleCondition/pdfConditions', () => ({ loadVoucherPdfConditions: vi.fn() }));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: async () => true }));
vi.mock('@/server/preopen/create', async (orig) => {
  const real = await orig<typeof import('@/server/preopen/create')>();
  m.ensure.mockImplementation(real.ensurePreopenCheck);
  return { ...real, ensurePreopenCheck: m.ensure };
});

import { POST as generateRoute } from '@/app/api/mobile/voucher-forms/[id]/generate/route';
import { conditionPhotoPredecessor, generateOrQueue } from '@/app/m/(app)/voucher-forms/_components/voucherOfflineSign';

const getToken = () => 'tok';
const VID = 42;
const BASE = `/api/mobile/voucher-forms/${VID}`;
const CID = '11111111-1111-4111-8111-111111111111';
const PDF = '/uploads/vehicle-vouchers/2026/11/VF-000042.pdf';
const ANGLES = WALKAROUND_ANGLES.map((a) => a.code);
const SIGN_ID = 'test-owner:voucher-sign:cs-1';
const GENERATE_ID = `test-owner:voucher:${VID}:generate`;

let clock = 0;
const at = () => (clock += 1);

// Shaped exactly as the producers queue them (photo bodies carry no Blob — a stand-in, as in queue.voucherSign.test.ts).
const draft = (): QueuedItem => ({
  id: `test-owner:voucher:${VID}:draft`, url: BASE, method: 'PATCH', kind: 'voucher-draft', createdAt: at(),
  body: { formData: { 'tyres.fl.dot': '1224', 'kit.jack': 'OK' } },
});
const condition = (): QueuedItem => ({
  id: `test-owner:condition:${VID}:${PREOPEN_BODYWORK_SECTION}`, url: `${BASE}/conditions/${PREOPEN_BODYWORK_SECTION}`, method: 'PUT',
  kind: 'vehicle-condition', createdAt: at(), conflictOn409: true, adoptExistingIdOnce: true, body: { id: CID, marks: [] },
});
const shot = (angle: WalkaroundAngle): QueuedItem => {
  const id = walkaroundPhotoId(CID, angle);
  return {
    id, url: '/api/mobile/photos', method: 'POST', kind: 'mobile-photo', createdAt: at(),
    body: { fieldName: 'photo', fileName: 'photo.jpg', fields: { category: 'vehicle-condition', conditionId: CID, kind: 'WALKAROUND', angle, clientPhotoId: id } },
  };
};
const png = (): QueuedItem => ({
  id: 'png-1', url: '/api/mobile/photos', method: 'POST', kind: 'mobile-photo', createdAt: at(),
  body: { fieldName: 'photo', fileName: 'signature.png', fields: { clientPhotoId: 'png-1' } },
});
const sign = (waitsFor: string): QueuedItem => ({
  id: SIGN_ID, url: `${BASE}/sign`, method: 'POST', kind: 'voucher-sign', createdAt: at(), conflictOn409: true, waitsFor,
  body: { slotKey: 'preopen-staff', name: 'Tan', clientSignatureId: 'cs-1', signatureClientPhotoId: 'png-1' },
});

/** Draft, condition and the eight shots — the part of the chain before the signature. */
async function enqueueWalkaround(): Promise<void> {
  await enqueue(draft());
  await enqueue(condition());
  for (const angle of ANGLES) await enqueue(shot(angle));
}

const res = (status: number, body: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ success: status < 300, ...body }), { status });

/** `METHOD url` per request; photos as `PHOTO <angle>` / `PHOTO png`. */
function sent(spy: { mock: { calls: unknown[][] } }): string[] {
  return spy.mock.calls.map(([input, init]) => {
    const url = String(input);
    if (url !== '/api/mobile/photos') return `${(init as RequestInit).method} ${url}`;
    const fields = JSON.parse(String((init as RequestInit).body)).fields as { angle?: string };
    return `PHOTO ${fields.angle ?? 'png'}`;
  });
}

const CHAIN_HEAD = [`PATCH ${BASE}`, `PUT ${BASE}/conditions/bodywork`, ...ANGLES.map((a) => `PHOTO ${a}`)];

beforeEach(async () => {
  clock = Date.now() - 60_000; // hand-built items predate the generate that generateOrQueue stamps with Date.now()
  await clearQueue();
  resetBackoff();
  resetDb();
  vi.clearAllMocks();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('pre-open offline chain', () => {
  it('fully offline: replays draft → condition → 8 shots → PNG → sign → generate, in order', async () => {
    await enqueueWalkaround();
    await enqueue(png());
    await enqueue(sign('png-1'));
    await generateOrQueue(String(VID), SIGN_ID);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => res(200, { data: {} }));

    await flushQueue(getToken);

    expect(sent(fetchMock)).toEqual([...CHAIN_HEAD, 'PHOTO png', `POST ${BASE}/sign`, `POST ${BASE}/generate`]);
    expect(await listQueued()).toEqual([]);
  });

  it('PNG live: the sign waits for the newest walk-around shot, and a dropped link mid-walk-around never lets it overtake', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    await enqueueWalkaround();
    const pred = await conditionPhotoPredecessor(PREOPEN_VOUCHER_TYPE);
    expect(pred).toBe(walkaroundPhotoId(CID, ANGLES[ANGLES.length - 1]));
    await enqueue(sign(pred!));
    await generateOrQueue(String(VID), SIGN_ID, [], PREOPEN_VOUCHER_TYPE);

    let calls = 0;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      calls += 1;
      if (calls === 6) throw new TypeError('Failed to fetch'); // the link drops on the 4th shot
      return res(200, { data: {} });
    });
    await flushQueue(getToken);
    expect(sent(fetchMock)).toEqual(CHAIN_HEAD.slice(0, 6));
    expect((await listQueued()).map((i) => i.kind)).not.toContain('voucher-draft');

    fetchMock.mockClear();
    await flushQueue(getToken);
    expect(sent(fetchMock)).toEqual([...CHAIN_HEAD.slice(5), `POST ${BASE}/sign`, `POST ${BASE}/generate`]);
    expect(await listQueued()).toEqual([]);
  });

  it('409 WALKAROUND_INCOMPLETE on the sign: set aside with its message; the generate behind it stalls, nothing is issued', async () => {
    await enqueueWalkaround();
    await enqueue(sign(walkaroundPhotoId(CID, ANGLES[ANGLES.length - 1])));
    await generateOrQueue(String(VID), SIGN_ID);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/sign')) return res(409, { code: 'WALKAROUND_INCOMPLETE', missing: ['BOOT'] });
      if (url.endsWith('/generate')) return res(409, { code: 'SIGNATURE_PENDING' });
      return res(200, { data: {} });
    });

    await flushQueue(getToken);

    const byId = Object.fromEntries((await listQueued()).map((i) => [i.id, i]));
    expect(Object.keys(byId)).toEqual(expect.arrayContaining([SIGN_ID, GENERATE_ID]));
    expect(byId[SIGN_ID]).toMatchObject({ failed: true, lastStatus: 409, lastError: WALKAROUND_INCOMPLETE_QUEUE_MESSAGE });
    expect(byId[GENERATE_ID]).toMatchObject({ failed: true, lastError: GENERATE_STALLED_MESSAGE });

    // Retaking the shots and retrying the sign from /m/sync re-queues the generate with it.
    expect(await retryQueued(SIGN_ID)).toBe('reset');
    expect((await listQueued()).every((i) => !i.failed)).toBe(true);
  });
});

describe('pre-open replayed generate is idempotent', () => {
  const signedForm = {
    id: VID, voucherNo: 'VF-000042', voucherType: PREOPEN_VOUCHER_TYPE, status: 'SIGNED', jobId: null,
    vehicleNumber: 'SBZ1234A', company: null, formData: {}, signatures: [], pdfUrl: PDF,
    createdByName: 'Field Ong', createdAt: '2026-11-04T09:30:00.000Z', updatedAt: null, signedAt: '2026-11-04T09:30:00.000Z',
  };
  const route = (input: unknown, init?: RequestInit) =>
    generateRoute(new NextRequest(`http://fleetops.test${String(input)}`, init as ConstructorParameters<typeof NextRequest>[1]), {
      params: Promise.resolve({ id: String(VID) }),
    });

  it('the response was lost: the replay gets the existing pdfUrl and ensurePreopenCheck is a no-op EXISTS', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    m.found.mockResolvedValue({ form: signedForm, createdByMobileUser: 'mu-1' });
    onSql(/SELECT id FROM fc_preopen_checks WHERE voucher_id = @voucher_id/, [{ id: 'chk-1' }]);
    await generateOrQueue(String(VID), 'test-owner:voucher-sign:gone');
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('Failed to fetch')) // issued on the server; the answer never arrived
      .mockImplementation(route as typeof fetch);

    await flushQueue(getToken);
    expect(await listQueued()).toHaveLength(1);
    resetBackoff();
    await flushQueue(getToken);

    expect(await listQueued()).toEqual([]);
    const reply = await (fetchMock.mock.results[1].value as Promise<Response>);
    expect(reply.status).toBe(200);
    expect((await reply.json()).data.pdfUrl).toBe(PDF);
    expect(m.ensure).toHaveBeenCalledTimes(1);
    expect(m.ensure).toHaveBeenCalledWith(VID);
    await expect(m.ensure.mock.results[0].value).resolves.toEqual({ created: false, reason: 'EXISTS', checkId: 'chk-1' });
    expect(db.calls.some((c) => /INSERT|UPDATE|MERGE|DELETE/.test(c.sql))).toBe(false);
    expect(db.begins).toBe(0);
    const bodies = fetchMock.mock.calls.map((c) => (c[1] as RequestInit).body);
    const sent = JSON.stringify({ awaitSignatures: true, expectSlots: [] });
    expect(bodies).toEqual([sent, sent]);
  });
});

describe('pre-open queue labels', () => {
  const queuedGenerate = async (): Promise<QueuedItem> => (await listQueued()).find((i) => i.id === GENERATE_ID)!;

  it('a queued pre-open issue reads "Issue Pre-Open Check"', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    await generateOrQueue(String(VID), SIGN_ID, [], PREOPEN_VOUCHER_TYPE);
    expect(describeQueuedItem(await queuedGenerate())).toEqual({ label: 'Issue Pre-Open Check', target: `voucher ${VID}` });
  });

  it('flag off, or another template: the queued item and its label are unchanged', async () => {
    await generateOrQueue(String(VID), SIGN_ID, [], PREOPEN_VOUCHER_TYPE);
    const off = await queuedGenerate();
    expect(off).not.toHaveProperty('voucherType');
    expect(describeQueuedItem(off)).toEqual({ label: 'Issue voucher', target: `voucher ${VID}` });

    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    await generateOrQueue(String(VID), SIGN_ID, [], 'rental-st-passenger');
    const other = await queuedGenerate();
    expect(other).not.toHaveProperty('voucherType');
    expect(describeQueuedItem(other).label).toBe('Issue voucher');
  });

  it('the rest of the chain reads sensibly', () => {
    expect(describeQueuedItem(draft())).toEqual({ label: 'Voucher draft', target: `voucher ${VID}` });
    expect(describeQueuedItem(condition())).toEqual({ label: 'Vehicle condition', target: `voucher ${VID} · bodywork` });
    expect(describeQueuedItem(sign('png-1'))).toEqual({ label: 'Voucher signature', target: `voucher ${VID}` });
    expect(describeQueuedItem(shot('FRONT')).label).toBe('Photo');
  });
});
