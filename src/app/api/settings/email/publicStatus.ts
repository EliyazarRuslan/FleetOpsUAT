import type { MailerStatus } from '@/lib/mailer';

/**
 * What Settings → Email Settings may show. The SMTP host and login name are
 * reconnaissance data (same rule as System Info's DB host/user), so they are
 * reduced to "configured" flags; the password was never returned. Everything
 * here is read-only — the mailer is configured through server environment
 * variables, so nothing needs the raw values in the browser.
 */
export interface PublicMailerStatus extends Omit<MailerStatus, 'smtp'> {
  smtp: {
    hostConfigured: boolean;
    userConfigured: boolean;
    port: string | null;
    secure: boolean;
    passwordConfigured: boolean;
  };
}

export function publicMailerStatus(status: MailerStatus): PublicMailerStatus {
  const { host, user, ...rest } = status.smtp;
  return {
    ...status,
    smtp: {
      ...rest,
      hostConfigured: Boolean(host?.trim()),
      userConfigured: Boolean(user?.trim()),
    },
  };
}
