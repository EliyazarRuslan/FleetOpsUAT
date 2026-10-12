import { describe, expect, it } from 'vitest';
import type { MailerStatus } from '@/lib/mailer';
import { publicMailerStatus } from './publicStatus';

const status: MailerStatus = {
  enabled: true,
  transport: 'SMTP',
  transportConfigured: true,
  fromAddress: 'noreply@example.com',
  replyTo: null,
  smtp: { host: 'smtp.internal.example', port: '587', user: 'svc-mailer', secure: true, passwordConfigured: true },
};

describe('publicMailerStatus', () => {
  it('never exposes the SMTP host or login name', () => {
    const out = publicMailerStatus(status);
    expect(out.smtp).not.toHaveProperty('host');
    expect(out.smtp).not.toHaveProperty('user');
    expect(JSON.stringify(out)).not.toContain('smtp.internal.example');
    expect(JSON.stringify(out)).not.toContain('svc-mailer');
  });

  it('says whether host and user are set, and keeps the non-sensitive fields', () => {
    expect(publicMailerStatus(status)).toEqual({
      enabled: true,
      transport: 'SMTP',
      transportConfigured: true,
      fromAddress: 'noreply@example.com',
      replyTo: null,
      smtp: { hostConfigured: true, userConfigured: true, port: '587', secure: true, passwordConfigured: true },
    });
  });

  it('reports missing host / user as not configured', () => {
    const out = publicMailerStatus({ ...status, smtp: { ...status.smtp, host: null, user: ' ' } });
    expect(out.smtp).toMatchObject({ hostConfigured: false, userConfigured: false });
  });
});
