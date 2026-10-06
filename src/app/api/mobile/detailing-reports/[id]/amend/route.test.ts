import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ getMobileUserFromRequest: vi.fn(), amendDetailingReport: vi.fn() }));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/server/detailing/amendReport', async () => {
  const actual = await vi.importActual<typeof import('@/server/detailing/amendReport')>('@/server/detailing/amendReport');
  return { ...actual, amendDetailingReport: m.amendDetailingReport };
});

import { POST } from './route';
import { AmendError } from '@/server/detailing/amendReport';

const req = (body: unknown) =>
  new NextRequest('http://localhost/api/mobile/detailing-reports/r1/amend', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const params = Promise.resolve({ id: 'r1' });
const USER = { id: 'U1', email: 'yusni@gb.com', fullName: 'Yusni' };

describe('POST /api/mobile/detailing-reports/[id]/amend', () => {
  beforeEach(() => { vi.clearAllMocks(); m.getMobileUserFromRequest.mockResolvedValue(USER); });

  it('401 without a mobile session', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    expect((await POST(req({ numberOfDetail: 2, changeReason: 'customer added a car' }), { params })).status).toBe(401);
  });

  it('400 when the reason is too short', async () => {
    const res = await POST(req({ numberOfDetail: 2, changeReason: 'typo' }), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
  });

  it('amends as the mobile user and returns the result', async () => {
    m.amendDetailingReport.mockResolvedValue({ reportId: 'r2', supersededReportId: 'r1', deduped: false, previous: { numberOfDetail: 1 }, current: { numberOfDetail: 2 }, projection: { outcome: 'updated', claimId: 7 } });
    const res = await POST(req({ numberOfDetail: 2, changeReason: 'customer added a car', clientReportId: '3f0b1c2e-5d4a-4f6e-8a9b-0c1d2e3f4a5b' }), { params });
    expect(res.status).toBe(200);
    expect(m.amendDetailingReport).toHaveBeenCalledWith(expect.objectContaining({
      reportId: 'r1', actor: { kind: 'MOBILE', mobileUserId: 'U1', email: 'yusni@gb.com', fullName: 'Yusni' }, patch: expect.objectContaining({ numberOfDetail: 2 }), changeReason: 'customer added a car', clientReportId: '3f0b1c2e-5d4a-4f6e-8a9b-0c1d2e3f4a5b',
    }));
    expect((await res.json()).data.reportId).toBe('r2');
  });

  it('400 on a tier that is not 12, 25, 32 or 40', async () => {
    const res = await POST(req({ numberOfDetail: 2, majorJobClaim: '99', changeReason: 'customer added a car' }), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/12, 25, 32 or 40/);
    expect(m.amendDetailingReport).not.toHaveBeenCalled();
  });

  it('normalises a repeated tier token before amending', async () => {
    m.amendDetailingReport.mockResolvedValue({ reportId: 'r2' });
    expect((await POST(req({ numberOfDetail: 2, majorJobClaim: '40,40', changeReason: 'customer added a car' }), { params })).status).toBe(200);
    expect(m.amendDetailingReport).toHaveBeenCalledWith(expect.objectContaining({
      actor: expect.objectContaining({ fullName: 'Yusni' }),
      patch: expect.objectContaining({ majorJobClaim: '40' }),
    }));
  });

  it('maps AmendError to its status', async () => {
    m.amendDetailingReport.mockRejectedValue(new AmendError('already amended', 409));
    expect((await POST(req({ numberOfDetail: 2, changeReason: 'customer added a car' }), { params })).status).toBe(409);
  });
});
