import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class MailAttachmentTooLarge extends Error {}
  return {
    MailAttachmentTooLarge,
    getMobileUserFromRequest: vi.fn(), getVoucherFormWithOwner: vi.fn(), checkRateLimit: vi.fn(),
    getMailerStatus: vi.fn(), resolveServedBytes: vi.fn(), sendMail: vi.fn(), logAudit: vi.fn(),
    hasSchema: vi.fn(), queries: [] as { sql: string; inputs: Record<string, unknown> }[],
  };
});
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/server/vehicleVoucherForms/store', () => ({
  getVoucherFormWithOwner: m.getVoucherFormWithOwner,
  findTemplate: (id: string) => findVoucherTemplate(id),
}));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.checkRateLimit }));
vi.mock('@/lib/mailer', () => ({
  getMailerStatus: m.getMailerStatus, sendMail: m.sendMail, MAX_ATTACHMENT_BYTES: 10 * 1024 * 1024,
  MailAttachmentTooLarge: m.MailAttachmentTooLarge,
}));
vi.mock('@/server/sharepoint/serve', () => ({ resolveServedBytes: m.resolveServedBytes }));
vi.mock('@/server/audit', () => ({ logAudit: m.logAudit }));
vi.mock('@/server/vehicleCondition/schema', () => ({ hasVehicleConditionSchema: m.hasSchema }));
vi.mock('@/lib/db', () => {
  const pool = {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const r = {
        input(n: string, _t: unknown, v: unknown) { inputs[n] = v; return r; },
        query: async (q: string) => { m.queries.push({ sql: q, inputs }); return { recordset: [], rowsAffected: [1] }; },
      };
      return r;
    },
  };
  return { getPool: async () => pool, getReadPool: async () => pool, sql: { Int: 'Int', NVarChar: () => 'NVarChar' } };
});

import { findVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { issueFileName } from '@/server/vehicleVoucherForms/issue';
import { voucherPhotoKey } from '@/server/vehicleVoucherForms/jobPhotos';
import { POST } from './route';

const PDF_URL = '/uploads/voucher-forms/42/0f8fad5b-d9cb-469f-a165-70867728950e.pdf';
const FORM = {
  id: 42, voucherNo: 'VF-000042', voucherType: 'exchange-commercial', status: 'SIGNED', jobId: 'job-1',
  vehicleNumber: 'SNB4821K', company: 'Acme', formData: {}, signatures: [], pdfUrl: PDF_URL,
};
const params = (id = '42') => ({ params: Promise.resolve({ id }) });
const req = (body: unknown) => new NextRequest('http://x/api/mobile/voucher-forms/42/send', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const OK_BODY = { to: ['Ops@Acme.com'], note: 'Thanks' };

beforeEach(() => {
  vi.clearAllMocks();
  m.queries.length = 0;
  m.getMobileUserFromRequest.mockResolvedValue({ id: 'mu-1', email: 'ravi@x.com', fullName: 'Ravi Kumar' });
  m.getVoucherFormWithOwner.mockResolvedValue({ form: FORM, createdByMobileUser: 'mu-1' });
  m.checkRateLimit.mockResolvedValue({ allowed: true });
  m.getMailerStatus.mockReturnValue({ enabled: true });
  m.resolveServedBytes.mockResolvedValue({ buffer: Buffer.from('%PDF-1.7'), contentType: 'application/pdf' });
  m.sendMail.mockResolvedValue({ messageId: 'id', accepted: ['ops@acme.com'], rejected: [] });
  m.logAudit.mockResolvedValue(undefined);
  m.hasSchema.mockResolvedValue(true);
});

describe('POST voucher send', () => {
  it('sends the stored PDF, stamps the voucher and audits recipients', async () => {
    const res = await POST(req(OK_BODY), params());
    expect(res.status).toBe(200);
    expect((await res.json()).data.sentTo).toEqual(['ops@acme.com']);
    const mail = m.sendMail.mock.calls[0][0];
    expect(mail.to).toEqual(['ops@acme.com']);
    expect(mail.subject).toBe('Goldbell vehicle exchange record — SNB4821K');
    expect(mail.attachments[0]).toMatchObject({ filename: 'VF-000042.pdf', contentType: 'application/pdf' });
    expect(m.resolveServedBytes).toHaveBeenCalledWith({ appUrl: PDF_URL });
    expect(m.checkRateLimit).toHaveBeenCalledWith('voucher-send:mu-1', { max: 10, windowMs: 3600000 });
    const upd = m.queries.find((q) => q.sql.includes('UPDATE fc_vehicle_voucher_forms'));
    expect(upd?.inputs).toMatchObject({ id: 42, email: 'ops@acme.com', sent_to: 'ops@acme.com' });
    const audit = m.logAudit.mock.calls[0][0];
    expect(audit).toMatchObject({ fieldName: 'VOUCHER_SENT', recordId: '42', userEmail: 'mobile:mu-1' });
    expect(JSON.stringify(audit)).not.toContain('PDF-1.7');
  });

  it('401 / 400 on auth, id and body', async () => {
    m.getMobileUserFromRequest.mockResolvedValueOnce(null);
    expect((await POST(req(OK_BODY), params())).status).toBe(401);
    expect((await POST(req(OK_BODY), params('x'))).status).toBe(400);
    expect((await POST(req({ to: [] }), params())).status).toBe(400);
    expect((await POST(req({ to: ['a@b.co', 'c@d.co', 'e@f.co', 'g@h.co'] }), params())).status).toBe(400);
    expect((await POST(req({ to: ['not an email'] }), params())).status).toBe(400);
    expect((await POST(req({ to: ['a@b.co'], note: 'x'.repeat(501) }), params())).status).toBe(400);
    expect((await POST(req({ to: ['a@b.co'], cc: ['x@y.co'] }), params())).status).toBe(400);
    expect(m.sendMail).not.toHaveBeenCalled();
  });

  it('rejects header injection in recipients', async () => {
    expect((await POST(req({ to: ['a@b.co\r\nBcc: evil@x.com'] }), params())).status).toBe(400);
    expect((await POST(req({ to: ['a@b.co, evil@x.com'] }), params())).status).toBe(400);
    expect(m.sendMail).not.toHaveBeenCalled();
  });

  it('404 for a missing or foreign voucher', async () => {
    m.getVoucherFormWithOwner.mockResolvedValueOnce({ form: FORM, createdByMobileUser: 'mu-2' });
    expect((await POST(req(OK_BODY), params())).status).toBe(404);
    m.getVoucherFormWithOwner.mockResolvedValueOnce(null);
    expect((await POST(req(OK_BODY), params())).status).toBe(404);
  });

  it.each([
    ['a draft with no signed stage (no pdf)', { status: 'DRAFT', pdfUrl: null }],
    ['no pdf', { pdfUrl: null }],
    ['void', { status: 'VOID' }],
    ['foreign pdf path', { pdfUrl: '/uploads/voucher-forms/43/0f8fad5b-d9cb-469f-a165-70867728950e.pdf' }],
    ['tampered path', { pdfUrl: '/uploads/../etc/passwd' }],
  ])('409 NOT_SIGNED when %s', async (_l, over) => {
    m.getVoucherFormWithOwner.mockResolvedValueOnce({ form: { ...FORM, ...over }, createdByMobileUser: 'mu-1' });
    const res = await POST(req(OK_BODY), params());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'NOT_SIGNED', error: 'Sign a stage first' });
    expect(m.resolveServedBytes).not.toHaveBeenCalled();
    expect(m.sendMail).not.toHaveBeenCalled();
  });

  const OPEN = { slotKey: 'open-hirer', name: 'Tan', url: '/uploads/sig/a.png', signedAt: '2026-11-17T09:00:00.000Z' };
  const CLOSE = { slotKey: 'close-hirer', name: 'Tan', url: '/uploads/sig/b.png', signedAt: '2026-11-18T09:00:00.000Z' };
  // The job has no photos here (the DB mock answers no rows).
  const OPEN_PDF = `/uploads/voucher-forms/42/${issueFileName(42, [OPEN], { photoKey: voucherPhotoKey([]) })}`;

  it('a DRAFT with one signed stage sends its interim PDF, worded as in progress', async () => {
    const draft = { ...FORM, voucherType: 'rental-st-passenger', status: 'DRAFT', signatures: [OPEN], pdfUrl: OPEN_PDF };
    m.getVoucherFormWithOwner.mockResolvedValueOnce({ form: draft, createdByMobileUser: 'mu-1' });
    const res = await POST(req(OK_BODY), params());
    expect(res.status).toBe(200);
    expect(m.resolveServedBytes).toHaveBeenCalledWith({ appUrl: OPEN_PDF });
    const mail = m.sendMail.mock.calls[0][0];
    expect(mail.subject).toBe('Goldbell vehicle handover record — SNB4821K — Open rental signed (voucher in progress)');
    expect(mail.text).toContain('not complete yet');
    expect(mail.text).not.toMatch(/\bcomplete record\b|fully signed/i);
    expect(m.logAudit.mock.calls[0][0]).toMatchObject({ fieldName: 'VOUCHER_SENT', newValue: JSON.stringify({ to: ['ops@acme.com'] }) });
  });

  it('a DRAFT whose PDF predates a newer signature: 409 PDF_OUT_OF_DATE, nothing sent', async () => {
    const draft = { ...FORM, voucherType: 'rental-st-passenger', status: 'DRAFT', signatures: [OPEN, CLOSE], pdfUrl: OPEN_PDF };
    m.getVoucherFormWithOwner.mockResolvedValueOnce({ form: draft, createdByMobileUser: 'mu-1' });
    const res = await POST(req(OK_BODY), params());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false, code: 'PDF_OUT_OF_DATE',
      error: 'This voucher has changed since its PDF was made. Open it again to refresh the PDF, then send.',
    });
    expect(m.resolveServedBytes).not.toHaveBeenCalled();
    expect(m.checkRateLimit).not.toHaveBeenCalled();
    expect(m.sendMail).not.toHaveBeenCalled();
  });

  it('429 over the hourly limit', async () => {
    m.checkRateLimit.mockResolvedValueOnce({ allowed: false });
    expect((await POST(req(OK_BODY), params())).status).toBe(429);
    expect(m.sendMail).not.toHaveBeenCalled();
  });

  it('503 when the mailer is not configured', async () => {
    m.getMailerStatus.mockReturnValueOnce({ enabled: false });
    expect((await POST(req(OK_BODY), params())).status).toBe(503);
    expect(m.sendMail).not.toHaveBeenCalled();
  });

  it('413 for a PDF over 10 MB (pre-check and mailer guard)', async () => {
    m.resolveServedBytes.mockResolvedValueOnce({ buffer: Buffer.alloc(10 * 1024 * 1024 + 1), contentType: 'application/pdf' });
    expect((await POST(req(OK_BODY), params())).status).toBe(413);
    expect(m.sendMail).not.toHaveBeenCalled();
    m.sendMail.mockRejectedValueOnce(new m.MailAttachmentTooLarge());
    expect((await POST(req(OK_BODY), params())).status).toBe(413);
  });

  it('dedupes recipients; first one becomes customer_email', async () => {
    await POST(req({ to: ['B@x.co', 'b@x.co', 'c@x.co'] }), params());
    expect(m.sendMail.mock.calls[0][0].to).toEqual(['b@x.co', 'c@x.co']);
    const upd = m.queries.find((q) => q.sql.includes('UPDATE'));
    expect(upd?.inputs).toMatchObject({ email: 'b@x.co', sent_to: 'b@x.co, c@x.co' });
  });

  it('still succeeds (mail sent) when the stamp cannot be written', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.hasSchema.mockResolvedValueOnce(false);
    expect((await POST(req(OK_BODY), params())).status).toBe(200);
    expect(m.queries.some((q) => q.sql.includes('UPDATE'))).toBe(false);
    spy.mockRestore();
  });

  it('500 and logs when the mailer fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.sendMail.mockRejectedValueOnce(new Error('smtp down'));
    expect((await POST(req(OK_BODY), params())).status).toBe(500);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('POST voucher send — a voucher signed on an old form', () => {
  it('409 FORM_RETIRED, nothing sent or stamped', async () => {
    m.getVoucherFormWithOwner.mockResolvedValueOnce({ form: { ...FORM, voucherType: 'swop-commercial' }, createdByMobileUser: 'mu-1' });
    const res = await POST(req(OK_BODY), params());
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('FORM_RETIRED');
    expect(m.sendMail).not.toHaveBeenCalled();
    expect(m.queries).toHaveLength(0);
  });
});
