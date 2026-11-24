import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(), getVoucherFormForCaller: vi.fn(), voidUnsignedDraft: vi.fn(),
  checkRateLimit: vi.fn(), logAudit: vi.fn(),
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.checkRateLimit }));
vi.mock('@/server/audit', () => ({ logAudit: m.logAudit }));
vi.mock('@/server/vehicleVoucherForms/access', () => ({
  getVoucherFormForCaller: m.getVoucherFormForCaller,
  voucherCallerOf: (u: { id: string; fullName?: string }) => ({ mobileUserId: u.id, name: u.fullName ?? '' }),
}));
vi.mock('@/server/vehicleVoucherForms/store', () => ({ voidUnsignedDraft: m.voidUnsignedDraft }));

import { POST } from './route';

const DRAFT = {
  id: 26, voucherNo: 'VF-000026', voucherType: 'exchange-passenger', status: 'DRAFT', jobId: 'job-1',
  vehicleNumber: 'SNL451C', company: null, formData: {}, signatures: [], pdfUrl: null,
};
const params = (id = '26') => ({ params: Promise.resolve({ id }) });
const req = (body: unknown) => new NextRequest('http://x/api/mobile/voucher-forms/26/void', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const REASON = { reason: 'Wrong form — this is a rental' };

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'e@x.com', fullName: 'Effendy' });
  m.checkRateLimit.mockResolvedValue({ allowed: true });
  m.getVoucherFormForCaller.mockResolvedValue({ form: DRAFT, createdByMobileUser: 'mu-1', signaturesText: '[]' });
  m.voidUnsignedDraft.mockResolvedValue({ ...DRAFT, status: 'VOID' });
  m.logAudit.mockResolvedValue(undefined);
});

describe('POST voucher void', () => {
  it('voids an unsigned draft, guarded by the signatures it read, and audits the reason', async () => {
    const res = await POST(req(REASON), params());
    expect(res.status).toBe(200);
    expect((await res.json()).data.status).toBe('VOID');
    expect(m.voidUnsignedDraft).toHaveBeenCalledWith(26, '[]');
    expect(m.logAudit.mock.calls[0][0]).toMatchObject({
      module: 'vehicle-vouchers', recordTable: 'fc_vehicle_voucher_forms', recordId: '26', fieldName: 'VOUCHER_VOIDED',
      oldValue: 'DRAFT', newValue: 'VOID', userEmail: 'mobile:mu-1', userName: 'Effendy',
      summary: 'VOUCHER_VOIDED VF-000026: Wrong form — this is a rental',
    });
  });

  it('401 / 400 on auth, id and a missing or blank reason', async () => {
    m.getMobileUserFromRequest.mockResolvedValueOnce(null);
    expect((await POST(req(REASON), params())).status).toBe(401);
    expect((await POST(req(REASON), params('x'))).status).toBe(400);
    expect((await POST(req({}), params())).status).toBe(400);
    expect((await POST(req({ reason: ' \n ' }), params())).status).toBe(400);
    expect((await POST(req({ reason: 'x'.repeat(501) }), params())).status).toBe(400);
    expect(m.voidUnsignedDraft).not.toHaveBeenCalled();
  });

  it('404 for a voucher the caller may not use', async () => {
    m.getVoucherFormForCaller.mockResolvedValueOnce(null);
    expect((await POST(req(REASON), params())).status).toBe(404);
    expect(m.voidUnsignedDraft).not.toHaveBeenCalled();
  });

  it('refuses once anything is signed: a signature, an issued PDF, a locked stage, or a signed voucher', async () => {
    const sig = { slotKey: 'cust-in-customer', name: 'Lim', url: '/uploads/s.png', signedAt: '2026-11-24T02:00:00Z' };
    const cases = [
      { ...DRAFT, signatures: [sig] },
      { ...DRAFT, pdfUrl: '/uploads/voucher-forms/26/a.pdf' },
      { ...DRAFT, sectionLocks: { 'cust-in': '2026-11-24T02:00:00Z' } },
      { ...DRAFT, status: 'SIGNED' },
    ];
    for (const form of cases) {
      m.getVoucherFormForCaller.mockResolvedValueOnce({ form, createdByMobileUser: 'mu-1', signaturesText: '[]' });
      const res = await POST(req(REASON), params());
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code: 'VOUCHER_SIGNED', error: expect.stringContaining('Ask the office') });
    }
    expect(m.voidUnsignedDraft).not.toHaveBeenCalled();
    expect(m.logAudit).not.toHaveBeenCalled();
  });

  it('a signature landing in between: 409, nothing audited', async () => {
    m.voidUnsignedDraft.mockResolvedValueOnce(null);
    const res = await POST(req(REASON), params());
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('VOUCHER_CHANGED');
    expect(m.logAudit).not.toHaveBeenCalled();
  });

  it('already void: 200 without writing again (a retried press)', async () => {
    m.getVoucherFormForCaller.mockResolvedValueOnce({ form: { ...DRAFT, status: 'VOID' }, createdByMobileUser: 'mu-1', signaturesText: '[]' });
    const res = await POST(req(REASON), params());
    expect(res.status).toBe(200);
    expect(m.voidUnsignedDraft).not.toHaveBeenCalled();
    expect(m.logAudit).not.toHaveBeenCalled();
  });

  it('429 when the caller voids too often', async () => {
    m.checkRateLimit.mockResolvedValueOnce({ allowed: false });
    expect((await POST(req(REASON), params())).status).toBe(429);
    expect(m.checkRateLimit).toHaveBeenCalledWith('voucher-void:mu-1', { max: 20, windowMs: 3600000 });
  });

  it('strips control characters from the reason before it is stored', async () => {
    await POST(req({ reason: 'Wrong\u0007 job' }), params());
    expect(m.logAudit.mock.calls[0][0].summary).toBe('VOUCHER_VOIDED VF-000026: Wrong  job');
  });
});
