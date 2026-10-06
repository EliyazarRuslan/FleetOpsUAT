import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ requireModuleAction: vi.fn(), amendDetailingReport: vi.fn() }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/detailing/amendReport', async () => {
  const actual = await vi.importActual<typeof import('@/server/detailing/amendReport')>('@/server/detailing/amendReport');
  return { ...actual, amendDetailingReport: m.amendDetailingReport };
});
import { POST } from './route';

const req = (body: unknown) => new NextRequest('http://localhost/api/detailing/reports/r1/amend', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const params = Promise.resolve({ id: 'r1' });

describe('POST /api/detailing/reports/[id]/amend', () => {
  beforeEach(() => { vi.clearAllMocks(); m.requireModuleAction.mockResolvedValue({ userId: 3, email: 'cce@gb.com' }); });

  it('requires incentives:ccr-amend', async () => {
    m.amendDetailingReport.mockResolvedValue({ reportId: 'r2' });
    await POST(req({ numberOfDetail: 2, changeReason: 'customer added a car' }), { params });
    expect(m.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'incentives', 'ccr-amend', expect.objectContaining({ legacyRoles: expect.arrayContaining(['cce']) }));
  });

  it('amends as a WEB actor and ignores clientReportId', async () => {
    m.amendDetailingReport.mockResolvedValue({ reportId: 'r2' });
    const res = await POST(req({ numberOfDetail: 2, changeReason: 'customer added a car', clientReportId: '3f0b1c2e-5d4a-4f6e-8a9b-0c1d2e3f4a5b' }), { params });
    expect(res.status).toBe(200);
    const call = m.amendDetailingReport.mock.calls[0][0];
    expect(call.actor).toEqual({ kind: 'WEB', userId: 3, email: 'cce@gb.com' });
    expect(call.clientReportId).toBeUndefined();
  });

  it('propagates AuthError status', async () => {
    const { AuthError } = await import('@/lib/auth');
    m.requireModuleAction.mockRejectedValue(new AuthError('Forbidden', 403));
    expect((await POST(req({ numberOfDetail: 2, changeReason: 'customer added a car' }), { params })).status).toBe(403);
  });
});
