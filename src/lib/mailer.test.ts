import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.mock('nodemailer', () => ({
  default: { createTransport: vi.fn(() => ({ sendMail: m.sendMail, verify: vi.fn() })) },
}));

import { MAX_ATTACHMENT_BYTES, MailAttachmentTooLarge, sendMail, toNodemailerAttachments } from './mailer';

beforeEach(() => {
  m.sendMail.mockReset().mockResolvedValue({ messageId: 'id-1', accepted: ['a@x.com'], rejected: [] });
  vi.stubEnv('SMTP_HOST', 'smtp.example.com');
  vi.stubEnv('SMTP_USER', 'bot@example.com');
  vi.stubEnv('SMTP_PASS', 'pw');
  vi.stubEnv('MAIL_FROM', 'bot@example.com');
});

describe('mailer transport', () => {
  it('bounds connect, greeting and socket waits so a dead relay cannot hang a request', async () => {
    const nodemailer = (await import('nodemailer')).default;
    await sendMail({ to: 'a@x.com', subject: 's', text: 't' });
    const opts = vi.mocked(nodemailer.createTransport).mock.calls[0]?.[0] as Record<string, unknown>;
    expect(opts).toMatchObject({ connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000 });
  });
});

describe('mailer attachments', () => {
  it('passes attachments to nodemailer as Buffers', async () => {
    const pdf = new Uint8Array([37, 80, 68, 70]);
    const res = await sendMail({
      to: 'a@x.com', subject: 's', text: 't',
      attachments: [{ filename: 'QT-5-CUSTOMER.pdf', content: pdf, contentType: 'application/pdf' }],
    });
    expect(res.messageId).toBe('id-1');
    const sent = m.sendMail.mock.calls[0][0];
    expect(sent.attachments).toHaveLength(1);
    expect(sent.attachments[0]).toMatchObject({ filename: 'QT-5-CUSTOMER.pdf', contentType: 'application/pdf' });
    expect(Buffer.isBuffer(sent.attachments[0].content)).toBe(true);
    expect([...sent.attachments[0].content]).toEqual([37, 80, 68, 70]);
  });

  it('no attachments → undefined (unchanged behaviour)', async () => {
    await sendMail({ to: 'a@x.com', subject: 's', text: 't' });
    expect(m.sendMail.mock.calls[0][0].attachments).toBeUndefined();
  });

  it('rejects more than 10 MB in total, before sending', async () => {
    const half = Buffer.alloc(MAX_ATTACHMENT_BYTES / 2 + 1);
    await expect(sendMail({
      to: 'a@x.com', subject: 's',
      attachments: [
        { filename: 'a.pdf', content: half, contentType: 'application/pdf' },
        { filename: 'b.pdf', content: half, contentType: 'application/pdf' },
      ],
    })).rejects.toBeInstanceOf(MailAttachmentTooLarge);
    expect(m.sendMail).not.toHaveBeenCalled();
  });

  it('exactly 10 MB is allowed', () => {
    expect(toNodemailerAttachments([{ filename: 'a', content: Buffer.alloc(MAX_ATTACHMENT_BYTES), contentType: 'x/y' }])).toHaveLength(1);
  });

  it('strips CR/LF and quotes from filename and content type', () => {
    const [a] = toNodemailerAttachments([{ filename: 'a"\r\nBcc: x@y.com.pdf', content: Buffer.alloc(1), contentType: 'application/pdf\r\nX: y' }])!;
    expect(a.filename).not.toMatch(/[\r\n"]/);
    expect(a.contentType).toBe('application/octet-stream');
  });
});
