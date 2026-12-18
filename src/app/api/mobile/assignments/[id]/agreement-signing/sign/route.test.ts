import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { signingRow } from '@/server/agreementSigning/testing/routeHarness';
import {
  ME, PNG, SHA, ctx, flushAfter, m, mobileModule, myPair, postReq, resetMobileHarness,
} from '@/server/agreementSigning/testing/mobileHarness';
import { SigningError } from '@/server/agreementSigning/types';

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
vi.mock('@/server/audit', () => mobileModule('audit'));

import { POST } from './route';

beforeEach(resetMobileHarness);
afterEach(() => vi.unstubAllEnvs());

const awaiting = (o = {}) => signingRow({ status: 'awaiting', signPage: 1, boxX: 318, boxY: 570, boxW: 166, boxH: 110, ...o });
const body = (o: object = {}) => ({
  signingId: 'sig1', originalSha256: SHA, clientSignId: 'cs1', signatureClientPhotoId: 'pad1',
  name: 'Tan Ah Kow', designation: 'Director', nricLast4: '123A', agreed: true,
  signedAt: '2026-12-17T01:00:00+08:00', ...o,
});
const sign = (o: object = {}) => POST(postReq('/sign', body(o)), ctx());
const read = async (res: Response) => ({ status: res.status, body: await res.json() });

beforeEach(() => {
  m.getById.mockResolvedValue(awaiting());
  m.signatureBytes.mockResolvedValue(PNG);
  m.recordSign.mockImplementation(async () => ({
    replay: false, row: awaiting({ status: 'signed', stampStatus: 'pending', signerName: 'Tan Ah Kow', clientSignId: 'cs1' }),
  }));
});

describe('POST mobile sign', () => {
  it('records the signature witnessed by the caller and stamps after answering', async () => {
    const { status, body: res } = await read(await sign());
    expect(status).toBe(200);
    expect(res.data.signing).toEqual({
      signingId: 'sig1', status: 'signed', stampStatus: 'pending', signerName: 'Tan Ah Kow', signedUrl: null,
    });
    expect(m.signatureBytes).toHaveBeenCalledWith('/uploads/breakdown-photos/unlinked/m1/pad1.png');
    expect(m.recordSign).toHaveBeenCalledWith(expect.anything(), {
      signingId: 'sig1', originalSha256: SHA, clientSignId: 'cs1',
      witness: { mobileUserId: 'm1', name: ME.fullName },
      signer: { name: 'Tan Ah Kow', designation: 'Director', nric: { last4: '123A' } },
      signatureUrl: '/uploads/breakdown-photos/unlinked/m1/pad1.png',
      signatureSha256: createHash('sha256').update(PNG).digest('hex'),
      signedAtDevice: new Date('2026-12-17T01:00:00+08:00'),
    });
    await flushAfter();
    expect(m.finishStamp).toHaveBeenCalledWith(expect.anything(), 'sig1');
  });

  it('passes the no-NRIC branch through', async () => {
    await sign({ nricLast4: undefined, noNric: true, idNote: 'k1234567' });
    expect(m.recordSign.mock.calls[0][1].signer.nric).toEqual({ noNric: true, idNote: 'k1234567' });
  });

  it('answers a replay with the current state, without reading the image again', async () => {
    m.getById.mockResolvedValue(awaiting({ status: 'signed', stampStatus: 'done', clientSignId: 'cs1', signerName: 'Tan', signedUrl: '/api/uploads/p2' }));
    const { status, body: res } = await read(await sign());
    expect(status).toBe(200);
    expect(res.data.signing).toMatchObject({ status: 'signed', stampStatus: 'done' });
    expect(m.signatureBytes).not.toHaveBeenCalled();
    expect(m.recordSign).not.toHaveBeenCalled();
    await flushAfter();
    expect(m.finishStamp).not.toHaveBeenCalled();
  });

  it('answers a replay after a later void with 200, not a conflict', async () => {
    m.getById.mockResolvedValue(awaiting({ status: 'voided', clientSignId: 'cs1' }));
    expect((await sign()).status).toBe(200);
  });

  it('picks up a stamp left pending by a restart when the replay arrives', async () => {
    m.getById.mockResolvedValue(awaiting({ status: 'signed', stampStatus: 'pending', clientSignId: 'cs1' }));
    await sign();
    await flushAfter();
    expect(m.finishStamp).toHaveBeenCalledWith(expect.anything(), 'sig1');
  });

  it('still answers 200 when stamping fails (the row goes to failed for Retry)', async () => {
    m.finishStamp.mockResolvedValue({ ok: false });
    expect((await sign()).status).toBe(200);
    await flushAfter();
    expect(m.finishStamp).toHaveBeenCalled();
  });

  it('409 NOT_OPEN_RENTAL when the caller has no open handover visit', async () => {
    myPair({ completed: true });
    const { status, body: res } = await read(await sign());
    expect(status).toBe(409);
    expect(res.code).toBe('AGREEMENT_SIGN_NOT_OPEN_RENTAL');
    expect(m.recordSign).not.toHaveBeenCalled();
  });

  it('409 SIGNATURE_PENDING until the PNG has synced', async () => {
    m.signatureBytes.mockResolvedValue(null);
    const { status, body: res } = await read(await sign());
    expect(status).toBe(409);
    expect(res.code).toBe('SIGNATURE_PENDING');
    expect(m.recordSign).not.toHaveBeenCalled();
  });

  it.each([
    ['already signed by another phone', { status: 'signed', clientSignId: 'other' }, SHA, 'AGREEMENT_SIGN_ALREADY_SIGNED'],
    ['replaced', { status: 'replaced' }, SHA, 'AGREEMENT_SIGN_REPLACED'],
    ['another document', {}, 'b'.repeat(64), 'AGREEMENT_SIGN_REPLACED'],
    ['voided', { status: 'voided' }, SHA, 'AGREEMENT_SIGN_VOIDED'],
  ])('409 when %s, before waiting on the image', async (_label, row, sha, code) => {
    m.getById.mockResolvedValue(awaiting(row));
    const { status, body: res } = await read(await sign({ originalSha256: sha }));
    expect(status).toBe(409);
    expect(res.code).toBe(code);
    expect(m.signatureBytes).not.toHaveBeenCalled();
  });

  it('409 with the store\'s code when another sign wins the race', async () => {
    m.recordSign.mockRejectedValue(new SigningError('AGREEMENT_SIGN_ALREADY_SIGNED'));
    const { status, body: res } = await read(await sign());
    expect(status).toBe(409);
    expect(res.code).toBe('AGREEMENT_SIGN_ALREADY_SIGNED');
  });

  it('404 for another job\'s signing or a non-assigned CCR', async () => {
    m.getById.mockResolvedValue(awaiting({ jobId: 'JOB-2' }));
    expect((await sign()).status).toBe(404);
    m.getById.mockResolvedValue(awaiting());
    m.access.mockResolvedValue('NOT_ASSIGNED');
    expect((await sign()).status).toBe(404);
  });

  it('400 for a body without agreement or with a non-Latin name', async () => {
    expect((await sign({ agreed: false })).status).toBe(400);
    const { status, body: res } = await read(await sign({ name: '陈' }));
    expect(status).toBe(400);
    expect(res.error).toBe("Use English letters for the name (other scripts can't be printed on the PDF yet).");
  });
});

describe('POST mobile sign — hardening', () => {
  it.each(['../other/pad1', './pad1', 'a/b', 'pad 1'])('400 for an unsafe signature photo id %j, image never read', async id => {
    expect((await sign({ signatureClientPhotoId: id })).status).toBe(400);
    expect(m.signatureBytes).not.toHaveBeenCalled();
  });

  it('audits a fresh sign without the NRIC or the signature location', async () => {
    await sign();
    expect(m.logAudit).toHaveBeenCalledTimes(1);
    const entry = m.logAudit.mock.calls[0][0];
    expect(entry).toMatchObject({
      fieldName: 'AGREEMENT_SIGNED', userId: 0, userEmail: 'mobile:m1', module: 'detailing',
      recordTable: 'fc_job_agreement_signings', recordId: 'sig1',
    });
    expect(entry.newValue).not.toMatch(/123A|pad1|uploads/);
  });

  it('does not audit a replay', async () => {
    m.getById.mockResolvedValue(awaiting({ status: 'signed', stampStatus: 'done', clientSignId: 'cs1' }));
    await sign();
    expect(m.logAudit).not.toHaveBeenCalled();
  });

  it('still answers 200 when the audit write fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.logAudit.mockRejectedValue(new Error('audit down'));
    expect((await sign()).status).toBe(200);
    await flushAfter();
    log.mockRestore();
  });

  it('a replay retries a failed stamp once it has cooled down, not before', async () => {
    m.getById.mockResolvedValue(awaiting({ status: 'signed', stampStatus: 'failed', clientSignId: 'cs1', updatedAt: new Date() }));
    await sign();
    await flushAfter();
    expect(m.finishStamp).not.toHaveBeenCalled();
    m.getById.mockResolvedValue(awaiting({ status: 'signed', stampStatus: 'failed', clientSignId: 'cs1', updatedAt: new Date(Date.now() - 5 * 60_000) }));
    await sign();
    await flushAfter();
    expect(m.finishStamp).toHaveBeenCalledWith(expect.anything(), 'sig1');
  });
});

describe('POST mobile sign — replay caught by the store lock', () => {
  it('no audit and no fresh stamp when recordSign reports a replay', async () => {
    m.recordSign.mockResolvedValue({ replay: true, row: awaiting({ status: 'signed', stampStatus: 'pending', clientSignId: 'cs1', updatedAt: new Date() }) });
    expect((await sign()).status).toBe(200);
    await flushAfter();
    expect(m.logAudit).not.toHaveBeenCalled();
    expect(m.finishStamp).not.toHaveBeenCalled();
  });
});
