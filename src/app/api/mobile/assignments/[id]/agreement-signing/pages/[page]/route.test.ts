import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signingRow } from '@/server/agreementSigning/testing/routeHarness';
import {
  m, mobileModule, pageCtx, resetMobileHarness,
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

import { NextRequest } from 'next/server';
import { GET } from './route';

beforeEach(resetMobileHarness);
afterEach(() => vi.unstubAllEnvs());

const req = (page: string, v = '') => new NextRequest(`http://localhost/api/mobile/assignments/JOB-1/agreement-signing/pages/${page}${v}`);

describe('GET mobile page image', () => {
  beforeEach(() => {
    m.getActiveForJob.mockResolvedValue(signingRow({ status: 'awaiting', pageCount: 2 }));
    m.getPageImage.mockResolvedValue(Buffer.from('jpeg'));
  });

  it('serves the page, cached only for the versioned URL', async () => {
    const res = await GET(req('2', '?v=sig1'), pageCtx('2'));
    expect(res.status).toBe(200);
    expect(m.getReadPool).toHaveBeenCalledOnce();
    expect(m.getPool).not.toHaveBeenCalled();
    expect(res.headers.get('Content-Type')).toBe('image/jpeg');
    expect(res.headers.get('Cache-Control')).toBe('private, max-age=86400');
    expect(m.getPageImage).toHaveBeenCalledWith('sig1', 2);
    expect((await GET(req('2'), pageCtx('2'))).headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('404 past the last page, for junk, or while staff are placing', async () => {
    expect((await GET(req('3'), pageCtx('3'))).status).toBe(404);
    expect((await GET(req('0x1'), pageCtx('0x1'))).status).toBe(404);
    m.getActiveForJob.mockResolvedValue(signingRow({ status: 'placing' }));
    expect((await GET(req('1'), pageCtx('1'))).status).toBe(404);
  });

  it('404 for a CCR not on the job', async () => {
    m.access.mockResolvedValue('NOT_ASSIGNED');
    expect((await GET(req('1'), pageCtx('1'))).status).toBe(404);
    expect(m.getPageImage).not.toHaveBeenCalled();
  });
});

describe('GET mobile page image — versions', () => {
  it('404 for a v naming a replaced agreement, never the new pages', async () => {
    m.getActiveForJob.mockResolvedValue(signingRow({ status: 'awaiting', pageCount: 2 }));
    m.getPageImage.mockResolvedValue(Buffer.from('jpeg'));
    const res = await GET(req('1', '?v=old-sig'), pageCtx('1'));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Agreement version changed');
    expect(m.getPageImage).not.toHaveBeenCalled();
  });
});
