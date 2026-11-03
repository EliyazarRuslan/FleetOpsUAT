import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const m = vi.hoisted(() => ({
  quote: [] as Record<string, unknown>[],
  recipients: [] as { email: string | null }[],
  sendMail: vi.fn(),
  status: vi.fn(),
  queries: [] as string[],
}));

vi.mock('@/lib/db', () => ({
  getReadPool: async () => ({
    request: () => {
      const req = {
        input: () => req,
        query: async (q: string) => {
          m.queries.push(q);
          return { recordset: q.includes('FROM quotations q') ? m.quote : m.recipients };
        },
      };
      return req;
    },
  }),
  sql: { NVarChar: (n: number) => `NVarChar(${n})`, Int: 'Int' },
}));
vi.mock('@/lib/mailer', () => ({ sendMail: m.sendMail, getMailerStatus: m.status }));
vi.mock('@/server/quotationPortal', () => ({ resolveBaseUrl: () => 'https://internal.example' }));

import {
  afterQuotationDecided, afterWorkflowDecided, decisionMessage, notifyVendorDecision, resetNotifyWarnings,
} from './notify';

const quoteRow = (over: Record<string, unknown> = {}) => ({
  vendor_id: 'v-1', workshop_job_id: 'wj-1', kind: 'ORIGINAL', status: 'APPROVED',
  rejection_reason: null, vehicle_number: 'SGP1234A', ...over,
});
let errSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
  vi.clearAllMocks();
  resetNotifyWarnings();
  m.queries.length = 0;
  m.quote = [quoteRow()];
  m.recipients = [{ email: 'Ops@Vendor.sg' }, { email: 'b@vendor.sg' }];
  m.status.mockReturnValue({ enabled: true });
  m.sendMail.mockResolvedValue({ messageId: 'x', accepted: [], rejected: [] });
  errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  process.env.PORTAL_PUBLIC_URL = 'https://quote.example';
});

afterEach(() => {
  errSpy.mockRestore();
  delete process.env.PORTAL_PUBLIC_URL;
});

describe('notifyVendorDecision', () => {
  it('approved: mails the vendor users "authorised to proceed" with the job link and no prices', async () => {
    await notifyVendorDecision({ quotationId: 5, decision: 'APPROVED' });
    const mail = m.sendMail.mock.calls[0][0];
    expect(mail.to).toEqual(['ops@vendor.sg', 'b@vendor.sg']);
    expect(mail.subject).toBe('FleetOps: SGP1234A — quote approved');
    expect(mail.text).toContain('You are authorised to proceed');
    expect(mail.text).toContain('https://quote.example/v/jobs/wj-1');
    expect(`${mail.text}${mail.html}`).not.toMatch(/\$|SGD|price|total/i);
  });

  it('rejected: subject "needs changes", reason redacted and escaped', async () => {
    m.quote = [quoteRow({ status: 'REJECTED' })];
    await notifyVendorDecision({
      quotationId: 5, decision: 'REJECTED', reason: 'Call Tan at 9123 4567 or tan@gbcr.sg <b>now</b>',
    });
    const mail = m.sendMail.mock.calls[0][0];
    expect(mail.subject).toBe('FleetOps: SGP1234A — quote needs changes');
    expect(mail.text).toContain('[phone hidden]');
    expect(mail.text).toContain('[hidden]');
    expect(`${mail.text}${mail.html}`).not.toMatch(/9123|tan@gbcr/);
    expect(mail.html).toContain('&lt;b&gt;now&lt;/b&gt;');
    expect(mail.html).not.toContain('<b>now</b>');
  });

  it('rejected without a passed reason falls back to the stored rejection_reason', async () => {
    m.quote = [quoteRow({ status: 'REJECTED', rejection_reason: 'Labour too high' })];
    await notifyVendorDecision({ quotationId: 5, decision: 'REJECTED' });
    expect(m.sendMail.mock.calls[0][0].text).toContain('Reason: Labour too high');
  });

  it('legacy quote (no vendor_id) is a no-op', async () => {
    m.quote = [quoteRow({ vendor_id: null })];
    await notifyVendorDecision({ quotationId: 5, decision: 'APPROVED' });
    expect(m.sendMail).not.toHaveBeenCalled();
    expect(m.queries).toHaveLength(1);
  });

  it('skips when the stored status does not match (mid-chain approval)', async () => {
    m.quote = [quoteRow({ status: 'PENDING' })];
    await notifyVendorDecision({ quotationId: 5, decision: 'APPROVED' });
    expect(m.sendMail).not.toHaveBeenCalled();
  });

  it('strips CR/LF from the subject', async () => {
    m.quote = [quoteRow({ vehicle_number: 'SGP1\r\nBcc: x@evil.example' })];
    await notifyVendorDecision({ quotationId: 5, decision: 'APPROVED' });
    expect(m.sendMail.mock.calls[0][0].subject).not.toMatch(/[\r\n]/);
  });

  it('never throws — mailer and DB errors are logged', async () => {
    m.sendMail.mockRejectedValue(new Error('smtp down'));
    await expect(notifyVendorDecision({ quotationId: 5, decision: 'APPROVED' })).resolves.toBeUndefined();
    expect(errSpy).toHaveBeenCalledWith('[vendor-portal] decision notify failed:', expect.any(Error));
  });

  it('decisionMessage names a supplementary quote', () => {
    const { text } = decisionMessage(
      { decision: 'APPROVED', vehicleNumber: 'X1', kind: 'SUPPLEMENTARY', workshopJobId: 'wj-1', reason: null },
      'https://quote.example',
    );
    expect(text).toContain('supplementary quote');
  });
});

describe('afterQuotationDecided / afterWorkflowDecided', () => {
  it('afterQuotationDecided forwards to the vendor notice and ignores bad ids', async () => {
    await afterQuotationDecided(5, 'APPROVED');
    expect(m.sendMail).toHaveBeenCalledOnce();
    await afterQuotationDecided(Number.NaN, 'APPROVED');
    expect(m.sendMail).toHaveBeenCalledOnce();
  });

  it('afterWorkflowDecided only forwards terminal QUOTATION instances', async () => {
    await afterWorkflowDecided({ objectType: 'DETAILING_REOPEN', objectId: '5', status: 'approved' });
    await afterWorkflowDecided({ objectType: 'QUOTATION', objectId: '5', status: 'pending' });
    await afterWorkflowDecided(undefined);
    expect(m.queries).toHaveLength(0);
    await afterWorkflowDecided({ objectType: 'QUOTATION', objectId: '5', status: 'approved' });
    expect(m.sendMail).toHaveBeenCalledOnce();
    m.quote = [quoteRow({ status: 'REJECTED' })];
    await afterWorkflowDecided({ objectType: 'QUOTATION', objectId: '5', status: 'rejected' }, 'Too high');
    expect(m.sendMail).toHaveBeenCalledTimes(2);
    expect(m.sendMail.mock.calls[1][0].text).toContain('Reason: Too high');
  });
});

describe('kill switch', () => {
  it('portal off → decision notices and both hooks are no-ops', async () => {
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    await notifyVendorDecision({ quotationId: 5, decision: 'APPROVED' });
    await afterQuotationDecided(5, 'REJECTED', 'x');
    await afterWorkflowDecided({ objectType: 'QUOTATION', objectId: '5', status: 'approved' });
    expect(m.sendMail).not.toHaveBeenCalled();
    expect(m.queries).toEqual([]);
  });
});
