import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signingRow } from '@/server/agreementSigning/testing/routeHarness';
import {
  SHA, ctx, flushAfter, getReq, m, mobileModule, myPair, resetMobileHarness,
} from '@/server/agreementSigning/testing/mobileHarness';

vi.mock('@/lib/mobile-auth', () => mobileModule('auth'));
vi.mock('@/lib/db', () => mobileModule('db'));
vi.mock('@/server/agreementSigning/schema', () => mobileModule('schema'));
vi.mock('@/server/mobile/jobAssignment', () => mobileModule('jobAssignment'));
vi.mock('@/server/agreementSigning/store', () => mobileModule('store'));
vi.mock('@/server/agreementSigning/finishStamp', () => mobileModule('finishStamp'));
vi.mock('@/server/vehicleVoucherForms/signatureFile', () => mobileModule('signatureFile'));
vi.mock('@/server/agreementSigning/pageImages', () => mobileModule('pageImages'));
vi.mock('@/server/vehicleCondition/prefillQueries', () => mobileModule('prefillQueries'));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => mobileModule('uploadBytes'));
vi.mock('@/lib/rate-limit', () => mobileModule('rateLimit'));
vi.mock('@/lib/mailer', () => mobileModule('mailer'));
vi.mock('@/server/agreementSigning/sendCopy', () => mobileModule('sendCopy'));

import { GET } from './route';

beforeEach(resetMobileHarness);
afterEach(() => vi.unstubAllEnvs());

const awaiting = (o = {}) => signingRow({ status: 'awaiting', signPage: 1, boxX: 318, boxY: 570, boxW: 166, boxH: 110, pageCount: 2, ...o });
const read = async (res: Response) => ({ status: res.status, body: await res.json() });

describe('GET mobile agreement-signing', () => {
  it('401 without a mobile sign-in', async () => {
    m.user.mockResolvedValue(null);
    expect((await GET(getReq(), ctx())).status).toBe(401);
  });

  it('404 when the flag is off or the schema is missing', async () => {
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', 'false');
    expect((await GET(getReq(), ctx())).status).toBe(404);
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', 'true');
    m.ready.mockResolvedValue(false);
    expect((await GET(getReq(), ctx())).status).toBe(404);
  });

  it('404 for a CCR not assigned to the job', async () => {
    m.access.mockResolvedValue('NOT_ASSIGNED');
    m.getActiveForJob.mockResolvedValue(awaiting());
    expect((await GET(getReq(), ctx())).status).toBe(404);
    expect(m.getActiveForJob).not.toHaveBeenCalled();
  });

  it('answers signing: null with nothing to sign, or while staff are still placing', async () => {
    m.getActiveForJob.mockResolvedValue(null);
    expect((await read(await GET(getReq(), ctx()))).body.data).toEqual({ signing: null });
    m.getActiveForJob.mockResolvedValue(signingRow({ status: 'placing' }));
    expect((await read(await GET(getReq(), ctx()))).body.data).toEqual({ signing: null });
  });

  it('gives the phone what it needs to sign offline', async () => {
    m.getActiveForJob.mockResolvedValue(awaiting());
    const { status, body } = await read(await GET(getReq(), ctx()));
    expect(status).toBe(200);
    expect(body.data.signing).toEqual({
      signingId: 'sig1', status: 'awaiting', stampStatus: null, signerName: null, signedUrl: null,
      originalSha256: SHA, pageCount: 2, signPage: 1,
      box: { x: 318, y: 570, w: 166, h: 110 }, pageWidth: 595.44, pageHeight: 842.4,
      pageImageUrls: [
        '/api/mobile/assignments/JOB-1/agreement-signing/pages/1?v=sig1',
        '/api/mobile/assignments/JOB-1/agreement-signing/pages/2?v=sig1',
      ],
      prefill: { name: 'Tan Ah Kow', emails: ['hirer@example.com', 'billing@example.com'] },
      canSign: true,
    });
    expect(JSON.stringify(body)).not.toContain('signatureUrl');
  });

  it('turns the box upright on a rotated page', async () => {
    m.getSigningPages.mockResolvedValue([{ width: 842.4, height: 595.44, cropX: 0, cropY: 0, rotate: 90 }]);
    m.getActiveForJob.mockResolvedValue(awaiting({ boxX: 162.4, boxY: 318, boxW: 110, boxH: 166 }));
    const { body } = await read(await GET(getReq(), ctx()));
    expect(body.data.signing).toMatchObject({ box: { x: 318, y: 570, w: 166, h: 110 }, pageWidth: 595.44, pageHeight: 842.4 });
  });

  it('still answers when the page geometry cannot be read', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.getSigningPages.mockRejectedValue(new Error('unreadable'));
    m.getActiveForJob.mockResolvedValue(awaiting());
    const { status, body } = await read(await GET(getReq(), ctx()));
    expect(status).toBe(200);
    expect(body.data.signing).toMatchObject({ box: null, pageWidth: null });
    log.mockRestore();
  });

  it('cannot sign once the caller\'s visit is completed', async () => {
    myPair({ completed: true });
    m.getActiveForJob.mockResolvedValue(awaiting());
    expect((await read(await GET(getReq(), ctx()))).body.data.signing.canSign).toBe(false);
  });

  it('can still sign after delivery while the visit is open', async () => {
    myPair({ deliveredAt: '2026-12-17T02:00:00Z' });
    m.getActiveForJob.mockResolvedValue(awaiting());
    expect((await read(await GET(getReq(), ctx()))).body.data.signing.canSign).toBe(true);
  });

  it('links the signed copy once stamped', async () => {
    m.getActiveForJob.mockResolvedValue(awaiting({ status: 'signed', stampStatus: 'done', signerName: 'Tan', signedUrl: '/api/uploads/p2' }));
    const { body } = await read(await GET(getReq(), ctx()));
    expect(body.data.signing).toMatchObject({
      signerName: 'Tan', canSign: false, signedUrl: '/api/mobile/assignments/JOB-1/agreement-signing/signed?v=sig1',
    });
  });
});

describe('GET mobile agreement-signing — stamp retry', () => {
  const signed = (o = {}) => awaiting({ status: 'signed', clientSignId: 'cs1', ...o });

  it('retries a stamp that failed over 30 s ago, not a fresh failure', async () => {
    m.getActiveForJob.mockResolvedValue(signed({ stampStatus: 'failed', updatedAt: new Date() }));
    await GET(getReq(), ctx());
    await flushAfter();
    expect(m.getReadPool).toHaveBeenCalledOnce();
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.finishStamp).not.toHaveBeenCalled();
    m.getActiveForJob.mockResolvedValue(signed({ stampStatus: 'failed', updatedAt: new Date(Date.now() - 5 * 60_000) }));
    expect((await GET(getReq(), ctx())).status).toBe(200);
    await flushAfter();
    expect(m.getPool).toHaveBeenCalledOnce();
    expect(m.finishStamp).toHaveBeenCalledWith(expect.anything(), 'sig1');
  });

  it('retries a stamp stranded in pending, never a done one', async () => {
    m.getActiveForJob.mockResolvedValue(signed({ stampStatus: 'pending', updatedAt: new Date(Date.now() - 5 * 60_000) }));
    await GET(getReq(), ctx());
    await flushAfter();
    expect(m.finishStamp).toHaveBeenCalledTimes(1);
    m.finishStamp.mockClear();
    m.getActiveForJob.mockResolvedValue(signed({ stampStatus: 'done', signedUrl: '/api/uploads/p2', updatedAt: new Date(Date.now() - 5 * 60_000) }));
    await GET(getReq(), ctx());
    await flushAfter();
    expect(m.finishStamp).not.toHaveBeenCalled();
  });

  it('skips page geometry once there is nothing left to sign', async () => {
    m.getActiveForJob.mockResolvedValue(signed({ stampStatus: 'done', signedUrl: '/api/uploads/p2' }));
    const { body } = await read(await GET(getReq(), ctx()));
    expect(body.data.signing.box).toBeNull();
    expect(m.getSigningPages).not.toHaveBeenCalled();
  });

  it('reads box values the driver hands back as strings', async () => {
    m.getActiveForJob.mockResolvedValue(awaiting({ boxX: '318', boxY: '570', boxW: '166', boxH: '110' }));
    const { body } = await read(await GET(getReq(), ctx()));
    for (const k of ['x', 'y', 'w', 'h']) expect(typeof body.data.signing.box[k]).toBe('number');
  });
});
