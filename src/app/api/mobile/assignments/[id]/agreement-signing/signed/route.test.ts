import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signingRow } from '@/server/agreementSigning/testing/routeHarness';
import {
  ctx, getReq, m, mobileModule, resetMobileHarness,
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
import { GET } from './route';

beforeEach(resetMobileHarness);
afterEach(() => vi.unstubAllEnvs());

const pdf = Buffer.from('%PDF-signed');
const stamped = (o = {}) => signingRow({
  status: 'signed', stampStatus: 'done', signedUrl: '/api/uploads/p2',
  signedSha256: createHash('sha256').update(pdf).digest('hex'), ...o,
});

describe('GET mobile signed copy', () => {
  it('serves the stamped PDF', async () => {
    m.getActiveForJob.mockResolvedValue(stamped());
    m.uploadBytes.mockResolvedValue(pdf);
    const res = await GET(getReq('/signed'), ctx());
    expect(res.status).toBe(200);
    expect(m.getReadPool).toHaveBeenCalledOnce();
    expect(m.getPool).not.toHaveBeenCalled();
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
    expect(Buffer.from(await res.arrayBuffer())).toEqual(pdf);
  });

  it('404 before stamping, or when the stored file no longer matches', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.getActiveForJob.mockResolvedValue(stamped({ stampStatus: 'failed' }));
    expect((await GET(getReq('/signed'), ctx())).status).toBe(404);
    m.getActiveForJob.mockResolvedValue(stamped());
    m.uploadBytes.mockResolvedValue(Buffer.from('tampered'));
    expect((await GET(getReq('/signed'), ctx())).status).toBe(404);
    expect(log).toHaveBeenCalledWith('[agreement-signing] signed copy no longer matches its hash', 'sig1');
    log.mockRestore();
  });
});

describe('GET mobile signed copy — versions', () => {
  it('404 for a v naming another agreement', async () => {
    m.getActiveForJob.mockResolvedValue(stamped());
    m.uploadBytes.mockResolvedValue(pdf);
    expect((await GET(getReq('/signed?v=old-sig'), ctx())).status).toBe(404);
    expect(m.uploadBytes).not.toHaveBeenCalled();
    expect((await GET(getReq('/signed?v=sig1'), ctx())).status).toBe(200);
  });
});
