import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signingRow } from '@/server/agreementSigning/testing/routeHarness';
import {
  SHA, ctx, m, mobileModule, myPair, postReq, resetMobileHarness,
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
vi.mock('@/server/audit', () => mobileModule('audit'));

import { POST } from './route';

beforeEach(resetMobileHarness);
afterEach(() => vi.unstubAllEnvs());

const awaiting = (o = {}) => signingRow({ status: 'awaiting', ...o });
const body = (o: object = {}) => ({ signingId: 'sig1', originalSha256: SHA, clientId: 'u1', reason: 'customer_refused', ...o });
const unable = (o: object = {}) => POST(postReq('/unable', body(o)), ctx());

beforeEach(() => {
  m.getById.mockResolvedValue(awaiting());
  m.recordUnable.mockResolvedValue({ replay: false, row: awaiting({ status: 'unable', clientSignId: 'u1' }) });
});

describe('POST mobile unable', () => {
  it('records the reason witnessed by the caller', async () => {
    const res = await unable({ reason: 'other', note: 'Hirer abroad' });
    expect(res.status).toBe(200);
    expect((await res.json()).data.signing).toMatchObject({ status: 'unable' });
    expect(m.recordUnable).toHaveBeenCalledWith(expect.anything(), {
      signingId: 'sig1', originalSha256: SHA, clientId: 'u1', reason: 'other', note: 'Hirer abroad',
      witness: { mobileUserId: 'm1', name: 'CCR One' },
    });
  });

  it('400 for Other without a note', async () => {
    expect((await unable({ reason: 'other' })).status).toBe(400);
  });

  it('answers a replay with the current state', async () => {
    m.getById.mockResolvedValue(awaiting({ status: 'voided', clientSignId: 'u1' }));
    expect((await unable()).status).toBe(200);
    expect(m.recordUnable).not.toHaveBeenCalled();
  });

  it('409 when signed already or the caller has no open visit', async () => {
    m.getById.mockResolvedValue(awaiting({ status: 'signed', clientSignId: 'cs1' }));
    expect((await (await unable()).json()).code).toBe('AGREEMENT_SIGN_ALREADY_SIGNED');
    m.getById.mockResolvedValue(awaiting());
    myPair({ completed: true });
    expect((await (await unable()).json()).code).toBe('AGREEMENT_SIGN_NOT_OPEN_RENTAL');
  });
});

describe('POST mobile unable — hardening', () => {
  it('audits a fresh unable, not a replay', async () => {
    await unable({ reason: 'other', note: 'Hirer abroad' });
    expect(m.logAudit).toHaveBeenCalledTimes(1);
    expect(m.logAudit.mock.calls[0][0]).toMatchObject({ fieldName: 'AGREEMENT_UNABLE', userEmail: 'mobile:m1', recordId: 'sig1' });
    expect(JSON.parse(m.logAudit.mock.calls[0][0].newValue)).toEqual({ reason: 'other', note: 'Hirer abroad' });
    m.logAudit.mockClear();
    m.getById.mockResolvedValue(awaiting({ status: 'unable', clientSignId: 'u1' }));
    await unable();
    expect(m.logAudit).not.toHaveBeenCalled();
  });

  it('stores an empty note as null', async () => {
    await unable({ reason: 'customer_refused', note: '' });
    expect(m.recordUnable.mock.calls[0][1].note).toBeNull();
  });
});

describe('POST mobile unable — replay caught by the store lock', () => {
  it('no audit when recordUnable reports a replay', async () => {
    m.recordUnable.mockResolvedValue({ replay: true, row: awaiting({ status: 'unable', clientSignId: 'u1' }) });
    expect((await unable()).status).toBe(200);
    expect(m.logAudit).not.toHaveBeenCalled();
  });
});
