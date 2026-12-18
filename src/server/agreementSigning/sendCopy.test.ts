import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signingRow } from './testing/routeHarness';

const m = vi.hoisted(() => ({ sendMail: vi.fn(), recordSent: vi.fn(), logAudit: vi.fn() }));
vi.mock('@/lib/mailer', () => ({ sendMail: (...a: unknown[]) => m.sendMail(...a) }));
vi.mock('@/server/audit', () => ({ logAudit: (...a: unknown[]) => m.logAudit(...a) }));
vi.mock('./store', () => ({ recordSent: (...a: unknown[]) => m.recordSent(...a) }));
vi.mock('@/server/vehicleVoucherForms/sendCopy', () => ({ recordReplyTo: () => 'ops@example.com' }));

import { composeSigningEmail, sendSigningCopy, signedFilename } from './sendCopy';

beforeEach(() => {
  vi.clearAllMocks();
  m.sendMail.mockResolvedValue({ accepted: ['c@example.com'], rejected: [] });
  m.recordSent.mockResolvedValue(undefined);
  m.logAudit.mockResolvedValue(undefined);
});

const input = () => ({
  pool: {} as never, row: signingRow({ status: 'signed', stampStatus: 'done' }), plate: 'SLX1234A',
  pdf: Buffer.from('%PDF-'), to: ['c@example.com'], actor: { mobileUserId: 'm1', name: 'CCR One' },
});

describe('composeSigningEmail', () => {
  it('names the plate and keeps headers on one line', () => {
    const mail = composeSigningEmail('SLX\r\nBcc: x@evil.test');
    expect(mail.subject).toBe('Goldbell rental agreement — SLX Bcc: x@evil.test');
    expect(mail.subject).not.toMatch(/[\r\n]/);
  });

  it('escapes the plate in HTML', () => {
    expect(composeSigningEmail('<b>X</b>').html).toContain('&lt;b&gt;X&lt;/b&gt;');
  });

  it('reads without a plate', () => {
    expect(composeSigningEmail(null)).toMatchObject({ subject: 'Goldbell rental agreement' });
    expect(composeSigningEmail(null).text).toContain('Please find attached your signed rental agreement.');
  });

  it('makes a header-safe filename', () => {
    expect(signedFilename('SLX/12"34\r\nA')).toBe('Rental agreement SLX1234A.pdf');
    expect(signedFilename(null)).toBe('Rental agreement.pdf');
  });
});

describe('sendSigningCopy', () => {
  it('sends the PDF, records the recipients and audits', async () => {
    const result = await sendSigningCopy(input());
    expect(result.accepted).toEqual(['c@example.com']);
    expect(m.sendMail).toHaveBeenCalledWith(expect.objectContaining({
      to: ['c@example.com'], replyTo: 'ops@example.com',
      attachments: [expect.objectContaining({ filename: 'Rental agreement SLX1234A.pdf', contentType: 'application/pdf' })],
    }));
    expect(m.recordSent).toHaveBeenCalledWith(expect.anything(), 'sig1', ['c@example.com'], 'm1');
    expect(m.logAudit).toHaveBeenCalledWith(expect.objectContaining({
      userId: 0, userEmail: 'mobile:m1', fieldName: 'AGREEMENT_SENT', recordTable: 'fc_job_agreement_signings',
    }));
  });

  it('still succeeds when recording the send fails (the mail is out)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.recordSent.mockRejectedValue(new Error('db down'));
    await expect(sendSigningCopy(input())).resolves.toMatchObject({ accepted: ['c@example.com'] });
    expect(log).toHaveBeenCalledWith('[agreement-signing] send record failed', 'sig1', expect.any(Error));
    log.mockRestore();
  });

  it('does not record when the mail fails', async () => {
    m.sendMail.mockRejectedValue(new Error('smtp'));
    await expect(sendSigningCopy(input())).rejects.toThrow('smtp');
    expect(m.recordSent).not.toHaveBeenCalled();
  });
});
