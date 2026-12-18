import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signingRow } from '@/server/agreementSigning/testing/routeHarness';
import {
  ctx, m, mobileModule, postReq, resetMobileHarness,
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

import { createHash } from 'node:crypto';
import { POST } from './route';

beforeEach(resetMobileHarness);
afterEach(() => vi.unstubAllEnvs());

const pdf = Buffer.from('%PDF-signed');
const stamped = (o = {}) => signingRow({
  status: 'signed', stampStatus: 'done', signedUrl: '/api/uploads/p2',
  signedSha256: createHash('sha256').update(pdf).digest('hex'), ...o,
});
const send = (body: unknown = { to: ['Hirer@Example.com', 'hirer@example.com'] }) => POST(postReq('/send', body), ctx());

beforeEach(() => {
  m.getActiveForJob.mockResolvedValue(stamped());
  m.uploadBytes.mockResolvedValue(pdf);
  m.sendSigningCopy.mockResolvedValue({ accepted: ['hirer@example.com'], rejected: [] });
});

describe('POST mobile send', () => {
  it('emails the signed copy once per address', async () => {
    const res = await send();
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ sentTo: ['hirer@example.com'], accepted: ['hirer@example.com'] });
    expect(m.sendSigningCopy).toHaveBeenCalledWith(expect.objectContaining({
      plate: 'SLX1234A', pdf, to: ['hirer@example.com'], actor: { mobileUserId: 'm1', name: 'CCR One' },
    }));
    expect(m.rate).toHaveBeenCalledWith('agreement-send:m1', { max: 10, windowMs: 3_600_000 });
  });

  it('409 NOT_STAMPED without a stamped copy', async () => {
    m.getActiveForJob.mockResolvedValue(stamped({ stampStatus: 'pending', signedUrl: null }));
    const res = await send();
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('AGREEMENT_SIGN_NOT_STAMPED');
    expect(m.sendSigningCopy).not.toHaveBeenCalled();
  });

  it('429 on the 11th send in an hour', async () => {
    m.rate.mockImplementation(async () => ({ allowed: m.rate.mock.calls.length <= 10, resetIn: 1000 }));
    for (let i = 0; i < 10; i += 1) expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(429);
    expect(m.sendSigningCopy).toHaveBeenCalledTimes(10);
  });

  it('503 when email is not set up', async () => {
    m.mailerEnabled = false;
    expect((await send()).status).toBe(503);
  });

  it('400 for no address, more than 3, or a header-injection attempt', async () => {
    expect((await send({ to: [] })).status).toBe(400);
    expect((await send({ to: ['a@x.co', 'b@x.co', 'c@x.co', 'd@x.co'] })).status).toBe(400);
    expect((await send({ to: ['a@x.co\r\nBcc: e@evil.test'] })).status).toBe(400);
  });

  it('404 for a CCR not on the job', async () => {
    m.access.mockResolvedValue('NOT_ASSIGNED');
    expect((await send()).status).toBe(404);
  });
});
