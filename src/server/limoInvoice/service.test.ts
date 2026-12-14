import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InvoiceJobFacts } from '@/lib/limoInvoice/draft';
import type { InvoiceRow } from './store';

const m = vi.hoisted(() => ({
  loadInvoiceJob: vi.fn(),
  findInvoice: vi.fn(),
  insertQueued: vi.fn(),
  requeueInvoice: vi.fn(),
  hasSchema: vi.fn(),
  findMxCustomerName: vi.fn(),
  sendQueuedNow: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ getPool: async () => ({ pool: 'write' }), getReadPool: async () => ({ pool: 'read' }) }));
vi.mock('./jobFacts', () => ({ loadInvoiceJob: m.loadInvoiceJob }));
vi.mock('./schema', () => ({ hasLimoInvoiceSchema: m.hasSchema, MISSING_LIMO_INVOICE_SCHEMA: 'not set up' }));
vi.mock('./store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./store')>()),
  findInvoice: m.findInvoice,
  insertQueued: m.insertQueued,
  requeueInvoice: m.requeueInvoice,
  findMxCustomerName: m.findMxCustomerName,
  sendQueuedNow: m.sendQueuedNow,
}));

import { INVOICING_NOT_CONFIGURED, INVOICING_OFF, previewInvoice, requestInvoice, sendInvoiceNow } from './service';

const JOB_ID = '6f1c2f7e-5b0a-4d53-9a53-1f0a8f3f2b11';

const facts: InvoiceJobFacts = {
  kind: 'LIMOUSINE', jobCode: 'L7P0AAH', serviceType: 'TRANSFER', jobDate: '2026-12-12', completed: true,
  mxCustomer: 'C00000430', cancellation: null,
  lines: [{ chargeType: 'BASE_FARE', description: '', amount: '487.50' }],
};
const job = (patch: Partial<InvoiceJobFacts> = {}) => ({ facts: { ...facts, ...patch }, accountId: 'acc-1', accountName: 'Example Mobility' });

const row = (patch: Partial<InvoiceRow> = {}): InvoiceRow => ({
  id: '7', job_kind: 'LIMOUSINE', job_id: JOB_ID.toUpperCase(), job_code: 'L7P0AAH', external_ref: 'L7P0AAH', mx_customer: 'C00000430',
  expected_pretax: 487.5, status: 'QUEUED', attempts: 0, last_error: null, mx_sales_order: null, mx_invoice: null, mx_invoice_status: null,
  mx_pretax: null, mx_gst: null, mx_total: null, amount_matches: null, requested_at: new Date('2026-12-14T03:00:00Z'), sent_at: null, gateway_mode: 'live',
  ...patch,
});

function stubLive() {
  vi.stubEnv('LIMO_MX_INVOICE_MODE', 'live');
  vi.stubEnv('LIMO_MX_INVOICE_URL', 'https://mx.example.test/script');
  vi.stubEnv('LIMO_MX_INVOICE_USER', 'fleetops');
  vi.stubEnv('LIMO_MX_INVOICE_PASSWORD', 'secret');
}

beforeEach(() => {
  vi.clearAllMocks();
  stubLive();
  m.hasSchema.mockResolvedValue(true);
  m.loadInvoiceJob.mockResolvedValue(job());
  m.findInvoice.mockResolvedValue(null);
  m.insertQueued.mockResolvedValue(true);
  m.requeueInvoice.mockResolvedValue(true);
  m.findMxCustomerName.mockResolvedValue('Example Mobility Pte Ltd');
  m.sendQueuedNow.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());

describe('requestInvoice', () => {
  it('queues a new invoice with the request built from the job', async () => {
    m.findInvoice.mockResolvedValueOnce(null).mockResolvedValueOnce(row());
    const result = await requestInvoice('LIMOUSINE', JOB_ID, 12);

    expect(result).toMatchObject({ ok: true, queued: 'new', invoice: { jobId: JOB_ID, status: 'QUEUED', expectedPreTax: '487.50' } });
    expect(m.insertQueued).toHaveBeenCalledTimes(1);
    expect(m.insertQueued.mock.calls[0][1]).toMatchObject({
      kind: 'LIMOUSINE', jobId: JOB_ID, jobCode: 'L7P0AAH', accountId: 'acc-1', expectedPreTax: 487.5, requestedBy: 12, mode: 'live',
      request: { externalRef: 'L7P0AAH', customer: 'C00000430', costCentre: '015' },
    });
    expect(m.requeueInvoice).not.toHaveBeenCalled();
  });

  it('refuses while invoicing is off, before touching the database', async () => {
    vi.stubEnv('LIMO_MX_INVOICE_MODE', 'off');
    expect(await requestInvoice('LIMOUSINE', JOB_ID, 12)).toEqual({ ok: false, status: 503, error: INVOICING_OFF });
    expect(m.loadInvoiceJob).not.toHaveBeenCalled();
  });

  it('refuses live mode without a configured Maximo connection', async () => {
    vi.stubEnv('LIMO_MX_INVOICE_PASSWORD', '');
    expect(await requestInvoice('LIMOUSINE', JOB_ID, 12)).toEqual({ ok: false, status: 503, error: INVOICING_NOT_CONFIGURED });
  });

  it('allows mock mode without a Maximo connection', async () => {
    vi.stubEnv('LIMO_MX_INVOICE_MODE', 'mock');
    vi.stubEnv('LIMO_MX_INVOICE_URL', '');
    m.findInvoice.mockResolvedValueOnce(null).mockResolvedValueOnce(row());
    expect((await requestInvoice('LIMOUSINE', JOB_ID, 12)).ok).toBe(true);
  });

  it('reports a missing migration', async () => {
    m.hasSchema.mockResolvedValue(false);
    expect(await requestInvoice('LIMOUSINE', JOB_ID, 12)).toEqual({ ok: false, status: 503, error: 'not set up' });
  });

  it('answers 404 for an unknown job', async () => {
    m.loadInvoiceJob.mockResolvedValue(null);
    expect(await requestInvoice('CHAUFFEUR', JOB_ID, 12)).toMatchObject({ ok: false, status: 404 });
  });

  it('refuses a job that is already invoiced, naming the invoice', async () => {
    m.findInvoice.mockResolvedValue(row({ status: 'SENT', mx_invoice: 'CXI00191502' }));
    const result = await requestInvoice('LIMOUSINE', JOB_ID, 12);
    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(!result.ok && result.error).toContain('CXI00191502');
    expect(m.insertQueued).not.toHaveBeenCalled();
  });

  it('returns the queued invoice unchanged on a repeat click', async () => {
    m.findInvoice.mockResolvedValue(row());
    expect(await requestInvoice('LIMOUSINE', JOB_ID, 12)).toMatchObject({ ok: true, queued: 'already' });
    expect(m.insertQueued).not.toHaveBeenCalled();
    expect(m.requeueInvoice).not.toHaveBeenCalled();
  });

  it('requeues a failed invoice with the charges as they are now', async () => {
    m.findInvoice.mockResolvedValueOnce(row({ status: 'FAILED', last_error: 'customer missing' })).mockResolvedValueOnce(row());
    const result = await requestInvoice('LIMOUSINE', JOB_ID, 12);
    expect(result).toMatchObject({ ok: true, queued: 'retry' });
    expect(m.requeueInvoice).toHaveBeenCalledTimes(1);
    expect(m.insertQueued).not.toHaveBeenCalled();
  });

  it('answers 422 with every blocker when the job cannot be invoiced', async () => {
    m.loadInvoiceJob.mockResolvedValue(job({ completed: false, mxCustomer: null }));
    const result = await requestInvoice('LIMOUSINE', JOB_ID, 12);
    expect(result).toMatchObject({ ok: false, status: 422 });
    expect(!result.ok && result.error).toContain('Completed');
    expect(!result.ok && result.error).toContain('Maximo customer number');
    expect(m.insertQueued).not.toHaveBeenCalled();
  });

  it('reports the existing invoice when another user queued it first', async () => {
    m.insertQueued.mockResolvedValue(false);
    m.findInvoice.mockResolvedValueOnce(null).mockResolvedValueOnce(row());
    expect(await requestInvoice('LIMOUSINE', JOB_ID, 12)).toMatchObject({ ok: true, queued: 'already' });
  });

  describe('the total the user confirmed', () => {
    it('queues when it equals the job total', async () => {
      m.findInvoice.mockResolvedValueOnce(null).mockResolvedValueOnce(row());
      expect(await requestInvoice('LIMOUSINE', JOB_ID, 12, '487.50')).toMatchObject({ ok: true, queued: 'new' });
    });

    it('queues nothing when the charges changed after the preview, and says the new total', async () => {
      const result = await requestInvoice('LIMOUSINE', JOB_ID, 12, '400.00');
      expect(result).toMatchObject({ ok: false, status: 409 });
      expect(!result.ok && result.error).toContain('S$487.50');
      expect(m.insertQueued).not.toHaveBeenCalled();
    });

    it('applies to a retry of a failed invoice too', async () => {
      m.findInvoice.mockResolvedValue(row({ status: 'FAILED' }));
      expect(await requestInvoice('LIMOUSINE', JOB_ID, 12, '1.00')).toMatchObject({ ok: false, status: 409 });
      expect(m.requeueInvoice).not.toHaveBeenCalled();
    });
  });

  it('refuses a retry when the job code is no longer the reference Maximo was given', async () => {
    m.findInvoice.mockResolvedValue(row({ status: 'FAILED', external_ref: 'LOLDREF' }));
    const result = await requestInvoice('LIMOUSINE', JOB_ID, 12);
    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(!result.ok && result.error).toContain('LOLDREF');
    expect(m.requeueInvoice).not.toHaveBeenCalled();
  });

  it('queues in the mode the server runs in', async () => {
    vi.stubEnv('LIMO_MX_INVOICE_MODE', 'mock');
    m.findInvoice.mockResolvedValueOnce(null).mockResolvedValueOnce(row({ gateway_mode: 'mock' }));
    const result = await requestInvoice('LIMOUSINE', JOB_ID, 12);
    expect(m.insertQueued.mock.calls[0][1].mode).toBe('mock');
    expect(result).toMatchObject({ ok: true, invoice: { test: true } });
  });

  describe('a test row made in mock mode', () => {
    it.each(['SENT', 'QUEUED', 'FAILED'] as const)('is replaced by the real invoice on a live server (%s)', async (status) => {
      m.findInvoice.mockResolvedValueOnce(row({ status, gateway_mode: 'mock', mx_invoice: 'MOCK00000007' })).mockResolvedValueOnce(row());
      expect(await requestInvoice('LIMOUSINE', JOB_ID, 12)).toMatchObject({ ok: true, queued: 'retry' });
      expect(m.requeueInvoice).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ mode: 'live' }), true);
    });

    it('still counts as the job\'s invoice while the server is in mock mode', async () => {
      vi.stubEnv('LIMO_MX_INVOICE_MODE', 'mock');
      m.findInvoice.mockResolvedValue(row({ status: 'SENT', gateway_mode: 'mock', mx_invoice: 'MOCK00000007' }));
      expect(await requestInvoice('LIMOUSINE', JOB_ID, 12)).toMatchObject({ ok: false, status: 409 });
    });

    it('never lets mock mode replace a real invoice', async () => {
      vi.stubEnv('LIMO_MX_INVOICE_MODE', 'mock');
      m.findInvoice.mockResolvedValue(row({ status: 'SENT', gateway_mode: 'live', mx_invoice: 'CXI00191502' }));
      expect(await requestInvoice('LIMOUSINE', JOB_ID, 12)).toMatchObject({ ok: false, status: 409 });
      expect(m.requeueInvoice).not.toHaveBeenCalled();
    });
  });

  describe('a unique index refusing the row', () => {
    const duplicate = Object.assign(new Error('Cannot insert duplicate key row'), { number: 2601 });

    it('is the other click winning the race: report the invoice as it stands', async () => {
      m.insertQueued.mockRejectedValue(duplicate);
      m.findInvoice.mockResolvedValueOnce(null).mockResolvedValueOnce(row());
      expect(await requestInvoice('LIMOUSINE', JOB_ID, 12)).toMatchObject({ ok: true, queued: 'already' });
    });

    it('is a job code already used by another job: 409 with the reason, not a 500', async () => {
      m.insertQueued.mockRejectedValue(Object.assign(new Error('Violation of UNIQUE KEY'), { number: 2627 }));
      m.findInvoice.mockResolvedValue(null);
      const result = await requestInvoice('LIMOUSINE', JOB_ID, 12);
      expect(result).toMatchObject({ ok: false, status: 409 });
      expect(!result.ok && result.error).toContain('L7P0AAH');
    });

    it('lets any other database error through', async () => {
      m.insertQueued.mockRejectedValue(new Error('deadlock'));
      await expect(requestInvoice('LIMOUSINE', JOB_ID, 12)).rejects.toThrow('deadlock');
    });
  });
});

describe('previewInvoice', () => {
  it('shows what would be sent and that nothing blocks it', async () => {
    const preview = await previewInvoice('LIMOUSINE', JOB_ID);
    expect(preview).toMatchObject({
      mode: 'live', unavailable: null, jobCode: 'L7P0AAH', accountName: 'Example Mobility', mxCustomer: 'C00000430',
      feeType: 'MISC - TRANSFER SERVICE', costCentre: '015', total: '487.50', blockers: [], invoice: null, chargesChanged: false,
      lines: [{ description: 'Base fare', amount: '487.50' }],
    });
  });

  it('lists the blockers and still shows the lines', async () => {
    m.loadInvoiceJob.mockResolvedValue(job({ mxCustomer: null }));
    const preview = await previewInvoice('LIMOUSINE', JOB_ID);
    expect(preview?.blockers.map((b) => b.code)).toEqual(['NO_MX_CUSTOMER']);
    expect(preview?.lines).toHaveLength(1);
    expect(preview?.description).toBeNull();
  });

  it('says why the server cannot send', async () => {
    vi.stubEnv('LIMO_MX_INVOICE_MODE', 'off');
    expect((await previewInvoice('LIMOUSINE', JOB_ID))?.unavailable).toBe(INVOICING_OFF);
  });

  it('flags charges changed after the invoice was sent', async () => {
    m.findInvoice.mockResolvedValue(row({ status: 'SENT', mx_invoice: 'CXI00191502', expected_pretax: 400 }));
    const preview = await previewInvoice('LIMOUSINE', JOB_ID);
    expect(preview?.chargesChanged).toBe(true);
    expect(preview?.invoice?.invoiceNo).toBe('CXI00191502');
  });

  it('returns null for an unknown job, and a plain notice before the migration', async () => {
    m.loadInvoiceJob.mockResolvedValue(null);
    expect(await previewInvoice('LIMOUSINE', JOB_ID)).toBeNull();
    m.hasSchema.mockResolvedValue(false);
    expect((await previewInvoice('LIMOUSINE', JOB_ID))?.unavailable).toBe('not set up');
  });
});

describe('sendInvoiceNow', () => {
  const waiting = (patch: Partial<InvoiceRow> = {}) => row({ attempts: 4, last_error: 'Could not reach Maximo: fetch failed', retry_in_seconds: 1620, send_now_in_seconds: 0, ...patch });

  it('makes the waiting invoice due now, in the server mode', async () => {
    m.findInvoice.mockResolvedValue(waiting());
    const result = await sendInvoiceNow('LIMOUSINE', JOB_ID);

    expect(result).toMatchObject({ ok: true, hurried: true, invoice: { jobId: JOB_ID, status: 'QUEUED', attempts: 4, retryInSeconds: null, sendNowInSeconds: null } });
    expect(m.sendQueuedNow).toHaveBeenCalledWith({ pool: 'write' }, 'LIMOUSINE', JOB_ID, 'live');
    // It moves the try forward and nothing else: the request that was confirmed is sent as it is.
    expect(m.requeueInvoice).not.toHaveBeenCalled();
    expect(m.insertQueued).not.toHaveBeenCalled();
  });

  it.each([
    ['off', INVOICING_OFF],
    ['live', INVOICING_NOT_CONFIGURED],
  ])('refuses while invoices cannot be sent from this server (%s)', async (mode, message) => {
    vi.stubEnv('LIMO_MX_INVOICE_MODE', mode);
    vi.stubEnv('LIMO_MX_INVOICE_URL', '');
    expect(await sendInvoiceNow('LIMOUSINE', JOB_ID)).toEqual({ ok: false, status: 503, error: message });
    expect(m.findInvoice).not.toHaveBeenCalled();
    expect(m.sendQueuedNow).not.toHaveBeenCalled();
  });

  it('refuses before the tables exist', async () => {
    m.hasSchema.mockResolvedValue(false);
    expect(await sendInvoiceNow('LIMOUSINE', JOB_ID)).toEqual({ ok: false, status: 503, error: 'not set up' });
    expect(m.sendQueuedNow).not.toHaveBeenCalled();
  });

  it('answers 404 for a job with no invoice', async () => {
    m.findInvoice.mockResolvedValue(null);
    expect(await sendInvoiceNow('LIMOUSINE', JOB_ID)).toEqual({ ok: false, status: 404, error: 'This job has no invoice.' });
    expect(m.sendQueuedNow).not.toHaveBeenCalled();
  });

  it.each([
    ['already invoiced', { status: 'SENT', mx_invoice: 'CXI00191502' }, 'This job is already invoiced — CXI00191502.'],
    ['failed', { status: 'FAILED' }, 'This invoice failed — open it and use Send again.'],
    ['queued in another mode', waiting({ gateway_mode: 'mock' }), 'This invoice was queued in test mode, and this server sends to Maximo. Create the invoice again to replace it.'],
    ['still settling in Maximo', waiting({ send_now_in_seconds: 140 }), 'Maximo may still be working on the last try. Wait a few minutes, then send it now.'],
  ] as const)('refuses an invoice that is %s, and changes nothing', async (_name, patch, error) => {
    m.findInvoice.mockResolvedValue(row(patch));
    expect(await sendInvoiceNow('LIMOUSINE', JOB_ID)).toEqual({ ok: false, status: 409, error });
    expect(m.sendQueuedNow).not.toHaveBeenCalled();
  });

  it('is content when the invoice is already on its way (a second click, or the sender got there first)', async () => {
    m.findInvoice.mockResolvedValue(row({ attempts: 4, last_error: 'x' }));
    expect(await sendInvoiceNow('LIMOUSINE', JOB_ID)).toMatchObject({ ok: true, hurried: false, invoice: { status: 'QUEUED' } });
    expect(m.sendQueuedNow).not.toHaveBeenCalled();

    // Waiting when read, taken by the sender before the update: nothing was hurried.
    m.findInvoice.mockResolvedValue(waiting());
    m.sendQueuedNow.mockResolvedValue(false);
    expect(await sendInvoiceNow('LIMOUSINE', JOB_ID)).toMatchObject({ ok: true, hurried: false });
  });
});
