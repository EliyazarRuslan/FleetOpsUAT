import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signBodySchema, unableBodySchema } from '@/server/agreementSigning/schemas';
import type { QueuedItem } from '@/lib/offline/queue';

const m = vi.hoisted(() => ({
  upload: vi.fn(), submit: vi.fn(), flush: vi.fn(), ids: [] as string[], token: 'tok' as string | null,
  listQueued: vi.fn(async (): Promise<unknown[]> => []),
}));
vi.mock('@/lib/offline/queue', async (orig) => ({ ...(await orig<object>()), listQueued: m.listQueued }));
vi.mock('@/lib/offline/useOfflineQueue', () => ({ requestImmediateFlush: m.flush }));
vi.mock('@/lib/mobile/photoUpload', () => ({ uploadOrQueuePhotosDetailed: m.upload }));
vi.mock('@/lib/offline/submitOrQueue', () => ({ submitOrQueue: m.submit }));
vi.mock('@/lib/mobile/client', async (orig) => ({ ...(await orig<object>()), genId: () => m.ids.shift() ?? 'x', getMobileToken: () => m.token }));
vi.mock('@/lib/mobile/sessionOwner', () => ({ ownerScopedKey: (k: string) => `me:${k}` }));

import {
  AGREEMENT_SIGN_KIND, AGREEMENT_UNABLE_KIND, flushSigningFor, markUnableOffline, pendingSigningFor,
  queuedSigningItems, signAgreementOffline,
} from './agreementOfflineSign';

const CSID = '11111111-1111-4111-8111-111111111111';
const PNG = '22222222-2222-4222-8222-222222222222';
const SHA = 'A'.repeat(64);
const BASE = '/api/mobile/assignments/JOB%201/agreement-signing';
const blob = new Blob(['png'], { type: 'image/png' });
const input = (fields: object = {}) => ({
  assignmentId: 'JOB 1', signingId: 'sig1', originalSha256: SHA, png: blob,
  fields: { name: ' Tan Ah Kow ', designation: 'Director', nricLast4: '123a', signedAt: '2026-12-18T10:00:00+08:00', ...fields },
});
const item = (kind: string, url: string, createdAt: number, over: Partial<QueuedItem> = {}): QueuedItem =>
  ({ id: `${kind}-${createdAt}`, url, method: 'POST', kind, createdAt, body: {}, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  m.ids = [CSID, PNG];
  m.token = 'tok';
  m.listQueued.mockResolvedValue([]);
  m.flush.mockResolvedValue({ sent: 1, failed: 0 });
});
afterEach(() => vi.restoreAllMocks());

describe('signAgreementOffline', () => {
  it('offline: PNG queued under the minted id; sign force-queued behind it, conflictOn409', async () => {
    m.upload.mockResolvedValue({ urls: [], queued: 1, rejected: [] });
    m.submit.mockResolvedValue({ status: 'queued' });
    expect(await signAgreementOffline(input())).toEqual({ status: 'queued', queueId: `me:agreement-sign:${CSID}` });
    expect(m.upload.mock.calls[0][3]).toEqual({ clientPhotoIds: [PNG] });
    expect(m.submit).toHaveBeenCalledWith(expect.objectContaining({
      id: `me:agreement-sign:${CSID}`, url: `${BASE}/sign`, kind: AGREEMENT_SIGN_KIND,
      conflictOn409: true, forceQueue: true, waitsFor: PNG,
      body: {
        signingId: 'sig1', originalSha256: SHA.toLowerCase(), clientSignId: CSID, signatureClientPhotoId: PNG,
        name: 'Tan Ah Kow', designation: 'Director', agreed: true, signedAt: '2026-12-18T10:00:00+08:00', nricLast4: '123A',
      },
    }));
  });

  it('online: sends live, no waitsFor; returns the server state', async () => {
    m.upload.mockResolvedValue({ urls: ['/uploads/x.png'], queued: 0, rejected: [] });
    const signing = { signingId: 'sig1', status: 'signed', stampStatus: 'pending', signerName: 'Tan', signedUrl: null };
    m.submit.mockResolvedValue({ status: 'sent', data: { signing } });
    expect(await signAgreementOffline(input())).toEqual({ status: 'signed', signing });
    expect(m.submit.mock.calls[0][0].waitsFor).toBeUndefined();
    expect(m.submit.mock.calls[0][0].forceQueue).toBeUndefined();
  });

  it('no NRIC: sends the noNric branch only', async () => {
    m.upload.mockResolvedValue({ urls: ['/uploads/x.png'], queued: 0, rejected: [] });
    m.submit.mockResolvedValue({ status: 'queued' });
    await signAgreementOffline(input({ nricLast4: undefined, noNric: true, idNote: ' Passport K123 ' }));
    const body = m.submit.mock.calls[0][0].body;
    expect(body).toMatchObject({ noNric: true, idNote: 'Passport K123' });
    expect(body).not.toHaveProperty('nricLast4');
  });

  it('live SIGNATURE_PENDING re-queues the same sign', async () => {
    m.upload.mockResolvedValue({ urls: ['/uploads/x.png'], queued: 0, rejected: [] });
    m.submit.mockResolvedValueOnce({ status: 'conflict', code: 'SIGNATURE_PENDING' }).mockResolvedValueOnce({ status: 'queued' });
    expect((await signAgreementOffline(input())).status).toBe('queued');
    expect(m.submit.mock.calls[1][0]).toMatchObject({ id: m.submit.mock.calls[0][0].id, forceQueue: true });
  });

  it('a live refusal throws the same line the sync screen shows', async () => {
    m.upload.mockResolvedValue({ urls: ['/uploads/x.png'], queued: 0, rejected: [] });
    m.submit.mockResolvedValue({ status: 'conflict', code: 'AGREEMENT_SIGN_ALREADY_SIGNED' });
    await expect(signAgreementOffline(input())).rejects.toThrow('This agreement was already signed on another phone.');
    m.ids = [CSID, PNG];
    m.submit.mockResolvedValue({ status: 'conflict', code: 'SOMETHING_ELSE', message: 'Server words' });
    await expect(signAgreementOffline(input())).rejects.toThrow('Server words');
  });

  it('a PNG that could not be parked throws before any sign', async () => {
    m.upload.mockResolvedValue({ urls: [], queued: 0, rejected: [{}] });
    await expect(signAgreementOffline(input())).rejects.toThrow('The signature could not be saved — sign again.');
    expect(m.submit).not.toHaveBeenCalled();
  });

  it('signed out: throws, nothing written', async () => {
    m.token = null;
    await expect(signAgreementOffline(input())).rejects.toThrow('Your session expired — sign in again.');
    expect(m.upload).not.toHaveBeenCalled();
  });
});

describe('markUnableOffline', () => {
  it('queues or sends the unable with a minted client id; empty note left out', async () => {
    m.ids = ['u-1'];
    m.submit.mockResolvedValue({ status: 'queued' });
    const r = await markUnableOffline({ assignmentId: 'JOB 1', signingId: 'sig1', originalSha256: SHA, reason: 'customer_refused', note: '  ' });
    expect(r).toEqual({ status: 'queued', queueId: 'me:agreement-unable:u-1' });
    expect(m.submit).toHaveBeenCalledWith(expect.objectContaining({
      url: `${BASE}/unable`, kind: AGREEMENT_UNABLE_KIND, conflictOn409: true,
      body: { signingId: 'sig1', originalSha256: SHA.toLowerCase(), clientId: 'u-1', reason: 'customer_refused' },
    }));
  });

  it('a live refusal throws its line', async () => {
    m.submit.mockResolvedValue({ status: 'conflict', code: 'AGREEMENT_SIGN_VOIDED' });
    await expect(markUnableOffline({ assignmentId: 'J', signingId: 's', originalSha256: SHA, reason: 'other', note: 'x' }))
      .rejects.toThrow('The office voided this agreement.');
  });
});

describe('queued state per job', () => {
  const sign = item(AGREEMENT_SIGN_KIND, `${BASE}/sign`, 1);
  const unable = item(AGREEMENT_UNABLE_KIND, `${BASE}/unable`, 2);
  const otherJob = item(AGREEMENT_SIGN_KIND, '/api/mobile/assignments/JOB%2010/agreement-signing/sign', 3);

  it('queuedSigningItems keeps only this job, both kinds, not set aside, oldest first', () => {
    const aside = item(AGREEMENT_SIGN_KIND, `${BASE}/sign`, 0, { failed: true });
    expect(queuedSigningItems([unable, otherJob, aside, sign], 'JOB 1').map((i) => i.id)).toEqual([sign.id, unable.id]);
  });

  it('pendingSigningFor reports the newest queued kind', async () => {
    m.listQueued.mockResolvedValue([sign]);
    expect(await pendingSigningFor('JOB 1')).toBe('sign');
    m.listQueued.mockResolvedValue([sign, unable]);
    expect(await pendingSigningFor('JOB 1')).toBe('unable');
    m.listQueued.mockResolvedValue([otherJob]);
    expect(await pendingSigningFor('JOB 1')).toBeNull();
  });

  it('flushSigningFor: clear without flushing when nothing is queued', async () => {
    expect(await flushSigningFor('JOB 1')).toBe('clear');
    expect(m.flush).not.toHaveBeenCalled();
  });

  it('flushSigningFor: clear once the queued sign drains, pending while it stays', async () => {
    m.listQueued.mockResolvedValueOnce([sign]).mockResolvedValueOnce([]);
    expect(await flushSigningFor('JOB 1')).toBe('clear');
    expect(m.flush).toHaveBeenCalledTimes(1);
    m.flush.mockClear();
    m.flush.mockResolvedValue({ sent: 0, failed: 1 });
    m.listQueued.mockResolvedValue([sign]);
    expect(await flushSigningFor('JOB 1')).toBe('pending');
    expect(m.flush).toHaveBeenCalledTimes(1);
  });

  it('flushSigningFor: a second pass sends a sign whose PNG drained on the first', async () => {
    m.listQueued.mockResolvedValueOnce([sign]).mockResolvedValueOnce([sign]).mockResolvedValueOnce([]);
    expect(await flushSigningFor('JOB 1')).toBe('clear');
    expect(m.flush).toHaveBeenCalledTimes(2);
  });

  it('flushSigningFor: never more than two passes', async () => {
    m.listQueued.mockResolvedValue([sign]);
    expect(await flushSigningFor('JOB 1')).toBe('pending');
    expect(m.flush).toHaveBeenCalledTimes(2);
  });

  it('flushSigningFor: a write set aside is not pending (the server decides on Delivered)', async () => {
    m.listQueued.mockResolvedValueOnce([sign]).mockResolvedValueOnce([{ ...sign, failed: true }]);
    expect(await flushSigningFor('JOB 1')).toBe('clear');
  });

  it('flushSigningFor: an unreadable queue is logged and reads as pending', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.listQueued.mockRejectedValue(new Error('idb'));
    expect(await flushSigningFor('JOB 1')).toBe('pending');
    expect(log).toHaveBeenCalledWith('[agreement-signing] could not read the queue', expect.any(Error));
  });

  it('pendingSigningFor: an unreadable queue is logged and reads as nothing queued', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.listQueued.mockRejectedValue(new Error('idb'));
    expect(await pendingSigningFor('JOB 1')).toBeNull();
    expect(log).toHaveBeenCalledWith('[agreement-signing] could not read the queue', expect.any(Error));
  });
});

describe('queued bodies pass the server schemas', () => {
  beforeEach(() => {
    m.upload.mockResolvedValue({ urls: [], queued: 1, rejected: [] });
    m.submit.mockResolvedValue({ status: 'queued' });
  });

  it('NRIC branch', async () => {
    await signAgreementOffline(input());
    expect(signBodySchema.safeParse(m.submit.mock.calls[0][0].body).success).toBe(true);
  });

  it('no-NRIC branch, default signedAt', async () => {
    await signAgreementOffline(input({ nricLast4: undefined, noNric: true, idNote: 'Passport K123', signedAt: undefined }));
    const parsed = signBodySchema.safeParse(m.submit.mock.calls[0][0].body);
    expect(parsed.success).toBe(true);
  });

  it('unable, with and without a note', async () => {
    m.ids = ['u-1', 'u-2'];
    await markUnableOffline({ assignmentId: 'J', signingId: 'sig1', originalSha256: SHA, reason: 'other', note: '  Hirer abroad ' });
    await markUnableOffline({ assignmentId: 'J', signingId: 'sig1', originalSha256: SHA, reason: 'signatory_absent' });
    expect(m.submit.mock.calls[0][0].body.note).toBe('Hirer abroad');
    for (const [call] of m.submit.mock.calls) expect(unableBodySchema.safeParse(call.body).success).toBe(true);
  });
});

describe('markUnableOffline — more branches', () => {
  it('live send returns the server state', async () => {
    const signing = { signingId: 'sig1', status: 'unable', stampStatus: null, signerName: null, signedUrl: null };
    m.submit.mockResolvedValue({ status: 'sent', data: { signing } });
    expect(await markUnableOffline({ assignmentId: 'J', signingId: 'sig1', originalSha256: SHA, reason: 'customer_refused' }))
      .toEqual({ status: 'unable', signing });
  });

  it('signed out: throws, nothing written', async () => {
    m.token = null;
    await expect(markUnableOffline({ assignmentId: 'J', signingId: 's', originalSha256: SHA, reason: 'customer_refused' }))
      .rejects.toThrow('Your session expired — sign in again.');
    expect(m.submit).not.toHaveBeenCalled();
  });

  it('a refusal whose only text is its code shows the generic line, never the code', async () => {
    m.submit.mockResolvedValue({ status: 'conflict', code: 'AGREEMENT_SIGN_BAD_STATE', message: 'AGREEMENT_SIGN_BAD_STATE' });
    await expect(markUnableOffline({ assignmentId: 'J', signingId: 's', originalSha256: SHA, reason: 'customer_refused' }))
      .rejects.toThrow('This agreement changed in the office — reload it.');
  });
});

it('reads the newest queued write without toSorted or at on older iOS', async () => {
  const items = [item(AGREEMENT_SIGN_KIND, `${BASE}/sign`, 2), item(AGREEMENT_UNABLE_KIND, `${BASE}/unable`, 1)];
  m.listQueued.mockResolvedValue(items);
  const keys = ['toSorted', 'at'] as const;
  const descriptors = keys.map(key => Object.getOwnPropertyDescriptor(Array.prototype, key));
  let pending;
  try {
    for (const key of keys) Reflect.deleteProperty(Array.prototype, key);
    pending = await pendingSigningFor('JOB 1');
  } finally {
    keys.forEach((key, i) => {
      const descriptor = descriptors[i];
      if (descriptor) Object.defineProperty(Array.prototype, key, descriptor);
    });
  }
  expect(pending).toBe('sign');
  expect(items[0].createdAt).toBe(2);
});
