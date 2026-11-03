import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ sendMail: vi.fn(), load: vi.fn(), audit: vi.fn(async () => {}) }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(), getPool: vi.fn(), sql: {} }));
vi.mock('@/lib/mailer', () => ({ sendMail: m.sendMail, getMailerStatus: vi.fn() }));
vi.mock('./quotationDocument', () => ({ loadQuotationDocument: m.load }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.audit }));

import { composeCustomerEmail, sendCustomerQuotation } from './customerEmail';

const user = { userId: 9, email: 'cce@goldbell.com.sg', fullName: 'Siti CCE', role: 'cce', branchId: null } as never;
const PDF = new Uint8Array([37, 80, 68, 70]);

beforeEach(() => {
  vi.clearAllMocks();
  m.sendMail.mockResolvedValue({ messageId: 'm1', accepted: ['c@x.com'], rejected: [] });
  m.load.mockResolvedValue({
    quotation: { ref: 'QT-5', plate: 'SGP1234A', model: 'Corolla' },
    bytes: PDF,
    filename: 'QT-5-CUSTOMER.pdf',
  });
});

describe('composeCustomerEmail', () => {
  it('subject names the plate; CR/LF stripped (header injection)', () => {
    const { subject } = composeCustomerEmail({ ref: 'QT-5', plate: 'SGP1\r\nBcc: evil@x.com', model: null }, 'CUSTOMER', user);
    expect(subject).toBe('Goldbell repair quotation — SGP1 Bcc: evil@x.com');
    expect(subject).not.toMatch(/[\r\n]/);
  });
  it('falls back to the ref when there is no plate', () => {
    expect(composeCustomerEmail({ ref: 'QT-5', plate: null, model: null }, 'NO_PRICES', user).subject).toBe('Goldbell repair quotation — QT-5');
  });
  it('HTML-escapes the staff message; text part keeps it verbatim', () => {
    const msg = '<script>alert(1)</script> & "quotes"';
    const mail = composeCustomerEmail({ ref: 'QT-5', plate: 'SGP1', model: null }, 'CUSTOMER', user, msg);
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quotes&quot;');
    expect(mail.text).toContain(msg);
    expect(mail.text).toContain('Siti CCE');
  });
  it('NO_PRICES wording', () => {
    expect(composeCustomerEmail({ ref: 'QT-5', plate: 'SGP1', model: 'Corolla' }, 'NO_PRICES', user).text)
      .toContain('scope of repair work QT-5 for SGP1 Corolla');
  });
});

describe('sendCustomerQuotation', () => {
  it('attaches the PDF, replies to the sender and audits recipients only', async () => {
    const res = await sendCustomerQuotation(user, 5, { to: ['c@x.com'], cc: ['d@x.com'], message: 'Hi', variant: 'CUSTOMER' });
    expect(res.messageId).toBe('m1');
    expect(m.load).toHaveBeenCalledWith(5, 'CUSTOMER');
    const sent = m.sendMail.mock.calls[0][0];
    expect(sent).toMatchObject({ to: ['c@x.com'], cc: ['d@x.com'], replyTo: 'cce@goldbell.com.sg', subject: 'Goldbell repair quotation — SGP1234A' });
    expect(sent.attachments).toEqual([{ filename: 'QT-5-CUSTOMER.pdf', content: PDF, contentType: 'application/pdf' }]);
    const [, entry] = m.audit.mock.calls[0] as unknown as [unknown, Record<string, string>];
    expect(entry).toMatchObject({ module: 'workshop', recordTable: 'quotations', recordId: '5', fieldName: 'QUOTATION_SENT' });
    expect(JSON.parse(entry.newValue)).toEqual({ variant: 'CUSTOMER', to: ['c@x.com'], cc: ['d@x.com'] });
    expect(JSON.stringify(entry)).not.toMatch(/%PDF|JVBER/);
  });
  it('empty cc is omitted', async () => {
    await sendCustomerQuotation(user, 5, { to: ['c@x.com'], cc: [], variant: 'NO_PRICES' });
    expect(m.sendMail.mock.calls[0][0].cc).toBeUndefined();
  });
  it('no audit when sending fails', async () => {
    m.sendMail.mockRejectedValue(new Error('smtp down'));
    await expect(sendCustomerQuotation(user, 5, { to: ['c@x.com'], variant: 'CUSTOMER' })).rejects.toThrow('smtp down');
    expect(m.audit).not.toHaveBeenCalled();
  });
});
