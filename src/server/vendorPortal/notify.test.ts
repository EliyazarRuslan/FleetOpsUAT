import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const m = vi.hoisted(() => ({
  rows: [] as { email: string | null }[],
  query: vi.fn(),
  sendMail: vi.fn(),
  status: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  getReadPool: async () => ({
    request: () => {
      const req = { input: () => req, query: m.query };
      return req;
    },
  }),
  sql: { NVarChar: (n: number) => `NVarChar(${n})` },
}));
vi.mock('@/lib/mailer', () => ({ sendMail: m.sendMail, getMailerStatus: m.status }));
vi.mock('@/server/quotationPortal', () => ({ resolveBaseUrl: () => 'https://internal.example' }));

import { escapeHtml, headerSafe, notifyVendorReleased, releasedMessage, resetNotifyWarnings } from './notify';

const NOTICE = { quotationId: 1, vendorId: 'v-1', vehicleNumber: 'SGP1234A', workshopJobId: 'wj-1' };
let errSpy: ReturnType<typeof vi.spyOn>;
let warnSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.clearAllMocks();
  resetNotifyWarnings();
  m.query.mockImplementation(async () => ({ recordset: m.rows }));
  m.rows = [{ email: 'Ops@Vendor.sg' }, { email: 'ops@vendor.sg' }, { email: 'b@vendor.sg' }];
  m.status.mockReturnValue({ enabled: true });
  m.sendMail.mockResolvedValue({ messageId: 'x', accepted: [], rejected: [] });
  errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  process.env.PORTAL_PUBLIC_URL = 'https://quote.example/';
});

afterEach(() => {
  errSpy.mockRestore();
  warnSpy.mockRestore();
  vi.unstubAllEnvs();
  delete process.env.PORTAL_PUBLIC_URL;
});

describe('notifyVendorReleased', () => {
  it('mails the de-duplicated recipients with the portal job link and no prices', async () => {
    await notifyVendorReleased(NOTICE);
    expect(m.sendMail).toHaveBeenCalledOnce();
    const mail = m.sendMail.mock.calls[0][0];
    expect(mail.to).toEqual(['ops@vendor.sg', 'b@vendor.sg']);
    expect(mail.subject).toBe('FleetOps: SGP1234A — new workshop job');
    expect(mail.text).toContain('https://quote.example/v/jobs/wj-1');
    expect(mail.html).toContain('https://quote.example/v/jobs/wj-1');
    expect(`${mail.text}${mail.html}`).not.toMatch(/\$|SGD|price|total/i);
  });

  it('dev without PORTAL_PUBLIC_URL: falls back to the app URL and warns once', async () => {
    delete process.env.PORTAL_PUBLIC_URL;
    vi.stubEnv('NODE_ENV', 'development');
    await notifyVendorReleased(NOTICE);
    await notifyVendorReleased(NOTICE);
    expect(m.sendMail).toHaveBeenCalledTimes(2);
    expect(m.sendMail.mock.calls[0][0].text).toContain('https://internal.example/v/jobs/wj-1');
    expect(warnSpy).toHaveBeenCalledOnce();
  });

  it('production without PORTAL_PUBLIC_URL: sends nothing and logs once', async () => {
    delete process.env.PORTAL_PUBLIC_URL;
    vi.stubEnv('NODE_ENV', 'production');
    await notifyVendorReleased(NOTICE);
    await notifyVendorReleased(NOTICE);
    expect(m.sendMail).not.toHaveBeenCalled();
    expect(errSpy).toHaveBeenCalledOnce();
    expect(errSpy).toHaveBeenCalledWith('[vendor-portal] PORTAL_PUBLIC_URL not set — vendor emails disabled');
  });

  it('strips CR/LF from header values', async () => {
    m.rows = [{ email: 'a@vendor.sg\r\nBcc: x@evil.example' }, { email: 'ok@vendor.sg' }];
    await notifyVendorReleased({ ...NOTICE, vehicleNumber: 'SGP1\r\nBcc: x@evil.example' });
    const mail = m.sendMail.mock.calls[0][0];
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.to).toEqual(['ok@vendor.sg']);
    expect(headerSafe('a\r\nb\nc')).toBe('a b c');
  });

  it('escapes dynamic values in the HTML body', () => {
    const { html } = releasedMessage({ ...NOTICE, vehicleNumber: '<b>X</b>', workshopJobId: 'a"b' }, 'https://quote.example');
    expect(html).not.toContain('<b>X</b>');
    expect(html).toContain('&lt;b&gt;X&lt;/b&gt;');
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });

  it('skips (logging once) when the mailer is not configured', async () => {
    m.status.mockReturnValue({ enabled: false });
    await notifyVendorReleased(NOTICE);
    await notifyVendorReleased(NOTICE);
    expect(m.sendMail).not.toHaveBeenCalled();
    expect(m.query).not.toHaveBeenCalled();
    expect(errSpy).toHaveBeenCalledOnce();
  });

  it('skips when the vendor has no recipient', async () => {
    m.rows = [];
    await notifyVendorReleased(NOTICE);
    expect(m.sendMail).not.toHaveBeenCalled();
  });

  it('never throws — mailer errors are logged', async () => {
    m.sendMail.mockRejectedValue(new Error('smtp down'));
    await expect(notifyVendorReleased(NOTICE)).resolves.toBeUndefined();
    expect(errSpy).toHaveBeenCalledWith('[vendor-portal] release notify failed:', expect.any(Error));
  });
});

describe('kill switch', () => {
  it('portal off → no release e-mail, no DB read', async () => {
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    await notifyVendorReleased(NOTICE);
    expect(m.sendMail).not.toHaveBeenCalled();
    expect(m.query).not.toHaveBeenCalled();
  });
});
