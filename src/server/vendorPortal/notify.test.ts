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

import { escapeHtml, notifyVendorReleased, releasedMessage, resetNotifyWarnings } from './notify';

const NOTICE = { quotationId: 1, vendorId: 'v-1', vehicleNumber: 'SGP1234A', workshopJobId: 'wj-1' };
let errSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  resetNotifyWarnings();
  m.query.mockImplementation(async () => ({ recordset: m.rows }));
  m.rows = [{ email: 'Ops@Vendor.sg' }, { email: 'ops@vendor.sg' }, { email: 'b@vendor.sg' }];
  m.status.mockReturnValue({ enabled: true });
  m.sendMail.mockResolvedValue({ messageId: 'x', accepted: [], rejected: [] });
  errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  process.env.PORTAL_PUBLIC_URL = 'https://quote.example/';
});

afterEach(() => {
  errSpy.mockRestore();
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

  it('falls back to the internal base URL without PORTAL_PUBLIC_URL', () => {
    delete process.env.PORTAL_PUBLIC_URL;
    expect(releasedMessage(NOTICE).text).toContain('https://internal.example/v/jobs/wj-1');
  });

  it('escapes dynamic values in the HTML body', () => {
    const { html } = releasedMessage({ ...NOTICE, vehicleNumber: '<b>X</b>', workshopJobId: 'a"b' });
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
