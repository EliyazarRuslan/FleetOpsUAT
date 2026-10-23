import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueuedItem } from '@/lib/offline/queue';

const m = vi.hoisted(() => ({
  submit: vi.fn(), request: vi.fn(), enqueue: vi.fn(), remove: vi.fn(), upload: vi.fn(), ids: [] as string[],
}));
vi.mock('@/lib/offline/submitOrQueue', () => ({ submitOrQueue: m.submit }));
vi.mock('@/lib/offline/queue', () => ({ enqueue: m.enqueue, removeQueued: m.remove, markInFlight: vi.fn(), clearInFlight: vi.fn() }));
vi.mock('@/lib/mobile/photoUpload', () => ({ uploadOrQueuePhotosDetailed: m.upload }));
vi.mock('@/lib/mobile/sessionOwner', () => ({ ownerScopedKey: (k: string) => `me:${k}`, currentOwnerId: () => 'me' }));
vi.mock('@/lib/mobile/client', async (orig) => {
  const real = await orig<typeof import('@/lib/mobile/client')>();
  return { ...real, genId: () => m.ids.shift() ?? 'x', getMobileToken: () => 'tok', mobileRequest: m.request };
});

import { MobileApiError, MobileNetworkError } from '@/lib/mobile/client';
import {
  generatePdf, OnlineOnlyError, saveDraft, signStatement, startStatement, statementQueueState, uploadSketch, uploadStatementFile,
} from './sync';

const CID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const REF = `cr-${CID}`;
const FORM = { driver: { name: 'Tan', nric: 'S1234567D' } };
const online = (v: boolean) => vi.stubGlobal('navigator', { onLine: v });

beforeEach(() => {
  vi.clearAllMocks();
  m.ids = [];
  online(true);
  m.remove.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllGlobals());

describe('startStatement', () => {
  it('creates under a fresh client id and opens on its cr- ref', async () => {
    m.ids = [CID];
    m.submit.mockResolvedValue({ status: 'queued' });
    expect(await startStatement({ jobId: 'j1' })).toEqual({ ref: REF, queued: true });
    expect(m.submit).toHaveBeenCalledWith(expect.objectContaining({
      id: `me:accident:create:${CID}`, url: '/api/mobile/accidents', kind: 'accident-create', body: { clientReportId: CID, origin: { jobId: 'j1' } },
    }));
  });
});

describe('saveDraft', () => {
  it('online: PATCH with the typed NRIC and the revision; reports which NRICs went', async () => {
    m.request.mockResolvedValue({ revision: 4 });
    const out = await saveDraft(REF, FORM, { revision: 3, createQueued: false });
    expect(out).toEqual({ status: 'saved', revision: 4, sentNrics: { driver: 'S1234567D' } });
    expect(m.request.mock.calls[0][1].body).toEqual({ form: FORM, expectedRevision: 3, clientSeq: expect.any(Number) });
    expect(m.remove).toHaveBeenCalledWith(`me:accident:${REF}:draft`);
  });

  it('every save carries an increasing edit stamp, so an older queued copy can never overwrite a newer save (M4)', async () => {
    online(false);
    m.submit.mockResolvedValue({ status: 'queued' });
    await saveDraft(REF, FORM, { createQueued: false });
    online(true);
    m.request.mockResolvedValue({ revision: 4 });
    await saveDraft(REF, FORM, { createQueued: false });
    const queued = m.submit.mock.calls[0][0].body.clientSeq as number;
    const live = m.request.mock.calls[0][1].body.clientSeq as number;
    expect(Number.isInteger(queued)).toBe(true);
    expect(live).toBeGreaterThan(queued);
  });

  it('a 503 BUSY (case locked by another write) is retried before giving up', async () => {
    vi.useFakeTimers();
    try {
      m.request.mockRejectedValueOnce(new MobileApiError('The case is busy — try again', 503, 'BUSY')).mockResolvedValueOnce({ revision: 5 });
      const pending = saveDraft(REF, FORM, { createQueued: false });
      await vi.runAllTimersAsync();
      expect((await pending).status).toBe('saved');
      expect(m.request).toHaveBeenCalledTimes(2);
      m.request.mockReset().mockRejectedValue(new MobileApiError('The case is busy — try again', 503, 'BUSY'));
      const failing = saveDraft(REF, FORM, { createQueued: false }).catch((e: unknown) => e);
      await vi.runAllTimersAsync();
      expect(await failing).toBeInstanceOf(MobileApiError);
      expect(m.request).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('retries removing the stale queued twin after a live save', async () => {
    m.request.mockResolvedValue({ revision: 4 });
    m.remove.mockRejectedValueOnce(new Error('idb busy')).mockRejectedValueOnce(new Error('idb busy')).mockResolvedValue(true);
    await saveDraft(REF, FORM, { revision: 3, createQueued: false });
    expect(m.remove).toHaveBeenCalledTimes(3);
  });

  it('offline: queues without any NRIC, waiting for a queued create', async () => {
    online(false);
    m.submit.mockResolvedValue({ status: 'queued' });
    expect(await saveDraft(REF, FORM, { createQueued: true })).toEqual({ status: 'queued' });
    const input = m.submit.mock.calls[0][0];
    expect(JSON.stringify(input.body)).not.toContain('S1234567D');
    expect(input).toMatchObject({ method: 'PATCH', forceQueue: true, waitsFor: `me:accident:create:${CID}`, kind: 'accident-draft' });
  });

  it('a dropped connection mid-save falls back to the NRIC-free queue', async () => {
    m.request.mockRejectedValue(new MobileNetworkError('down'));
    m.submit.mockResolvedValue({ status: 'queued' });
    expect((await saveDraft(REF, FORM, { createQueued: false })).status).toBe('queued');
    expect(JSON.stringify(m.submit.mock.calls[0][0].body)).not.toContain('S1234567D');
  });

  it('409 is a conflict the screen shows', async () => {
    m.request.mockRejectedValue(new MobileApiError('The statement changed elsewhere — reload it', 409, 'CONFLICT'));
    expect(await saveDraft(REF, FORM, { createQueued: false })).toEqual({ status: 'conflict', message: 'The statement changed elsewhere — reload it' });
  });
});

describe('uploads', () => {
  const blob = new Blob(['x'], { type: 'image/jpeg' });

  it('damage photos queue offline behind the create', async () => {
    online(false);
    m.ids = ['f1'];
    expect(await uploadStatementFile(REF, 'PHOTO', blob, 'p.jpg', { createQueued: true, draftQueued: false })).toBe('queued');
    expect(m.enqueue.mock.calls[0][0]).toMatchObject({
      id: 'me:accident-file:f1', url: `/api/mobile/accidents/${REF}/files`, kind: 'accident-file', waitsFor: `me:accident:create:${CID}`,
      body: { fieldName: 'file', fileName: 'p.jpg', fields: { kind: 'PHOTO', clientFileId: 'f1' } },
    });
  });

  it('documents (IC / DL …) are never parked on the phone', async () => {
    online(false);
    await expect(uploadStatementFile(REF, 'IC_DL', blob, 'ic.jpg', { createQueued: false, draftQueued: false })).rejects.toBeInstanceOf(OnlineOnlyError);
    expect(m.enqueue).not.toHaveBeenCalled();
    online(true);
    m.request.mockRejectedValue(new MobileNetworkError('down'));
    await expect(uploadStatementFile(REF, 'POLICE_REPORT', blob, 'pr.pdf', { createQueued: false, draftQueued: false })).rejects.toBeInstanceOf(OnlineOnlyError);
    expect(m.enqueue).not.toHaveBeenCalled();
  });

  it('online uploads go straight to the files route as multipart', async () => {
    m.ids = ['f2'];
    m.request.mockResolvedValue({ id: 'x1' });
    expect(await uploadStatementFile(REF, 'IC_DL', blob, 'ic.jpg', { createQueued: false, draftQueued: false })).toBe('sent');
    const fd = m.request.mock.calls[0][1].formData as FormData;
    expect(fd.get('kind')).toBe('IC_DL');
    expect(fd.get('clientFileId')).toBe('f2');
  });

  it('the sketch replaces any queued one (one queue id per statement)', async () => {
    online(false);
    await uploadSketch(REF, blob, 'DRAWN', { createQueued: false });
    expect(m.enqueue.mock.calls[0][0]).toMatchObject({ id: `me:accident:${REF}:sketch`, kind: 'accident-sketch' });
  });
});

describe('signStatement', () => {
  const sigBlob = new Blob(['png'], { type: 'image/png' });

  it('refuses to queue a sign while an NRIC exists only on this phone', async () => {
    await expect(signStatement(REF, { driver: sigBlob, policyholder: null, nricPending: true, facts: { createQueued: false, draftQueued: false } }))
      .rejects.toBeInstanceOf(OnlineOnlyError);
    expect(m.upload).not.toHaveBeenCalled();
  });

  it('online: PNGs land, the sign goes live with their photo ids', async () => {
    m.ids = ['d1', 'h1'];
    m.upload.mockResolvedValue({ urls: ['/uploads/x.png'], queued: 0, rejected: [] });
    m.submit.mockResolvedValue({ status: 'sent', data: {} });
    expect(await signStatement(REF, { driver: sigBlob, policyholder: sigBlob, nricPending: false, facts: { createQueued: false, draftQueued: false } }))
      .toEqual({ status: 'signed' });
    expect(m.submit.mock.calls[0][0]).toMatchObject({
      url: `/api/mobile/accidents/${REF}/sign`, body: { driver: { clientPhotoId: 'd1' }, policyholder: { clientPhotoId: 'h1' } }, conflictOn409: true,
    });
    expect(m.submit.mock.calls[0][0].forceQueue).toBeUndefined();
  });

  it('a queued draft holds the sign back (waitsFor), then the PDF waits for the sign', async () => {
    m.ids = ['d1'];
    m.upload.mockResolvedValue({ urls: [], queued: 1, rejected: [] });
    m.submit.mockResolvedValue({ status: 'queued' });
    expect((await signStatement(REF, { driver: sigBlob, policyholder: null, nricPending: false, facts: { createQueued: false, draftQueued: true } })).status).toBe('queued');
    expect(m.submit.mock.calls[0][0]).toMatchObject({ forceQueue: true, waitsFor: `me:accident:${REF}:draft` });
    expect(await generatePdf(REF, true)).toBe('queued');
    expect(m.submit.mock.calls[1][0]).toMatchObject({ forceQueue: true, waitsFor: `me:accident:${REF}:sign`, kind: 'accident-pdf' });
  });
});

describe('statementQueueState', () => {
  it('counts this statement’s items, including its create by client id', () => {
    const item = (over: Partial<QueuedItem>): QueuedItem => ({ id: 'i', url: '', method: 'POST', body: null, kind: '', createdAt: 0, ...over });
    const items = [
      item({ kind: 'accident-create', url: '/api/mobile/accidents', body: { clientReportId: CID } }),
      item({ kind: 'accident-draft', url: `/api/mobile/accidents/${REF}` }),
      item({ kind: 'accident-file', url: `/api/mobile/accidents/${REF}/files`, failed: true }),
      item({ kind: 'accident-draft', url: '/api/mobile/accidents/cr-other' }),
    ];
    expect(statementQueueState(items, REF)).toEqual({ createQueued: true, draftQueued: true, signQueued: false, pdfQueued: false, failed: 1, waiting: 3 });
  });
});
