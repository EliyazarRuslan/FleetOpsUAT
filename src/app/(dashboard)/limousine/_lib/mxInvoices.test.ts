import { describe, expect, it } from 'vitest';
import type { InvoiceSummary } from '@/lib/limoInvoice/types';
import { formatMoney, formatSentAt, invoiceKey, invoiceStageOf, invoiceRefetchMs, invoicesByJob, panelStateOf, retryWaitOf, standingInvoice, waitText, type InvoicePreviewData } from './mxInvoices';

const JOB_ID = '6f1c2f7e-5b0a-4d53-9a53-1f0a8f3f2b11';

const invoice = (patch: Partial<InvoiceSummary> = {}): InvoiceSummary => ({
  kind: 'LIMOUSINE', jobId: JOB_ID, jobCode: 'L7P0AAH', status: 'SENT', mxCustomer: 'C00000430', expectedPreTax: '487.50',
  invoiceNo: 'CXI00191502', salesOrder: 'SO1228317', invoiceStatus: 'REVIEWED', preTax: '487.50', gst: '43.88', total: '531.38',
  amountMatches: true, attempts: 1, lastError: null, requestedAt: '2026-12-14T03:00:00.000Z', sentAt: '2026-12-14T03:01:00.000Z', test: false,
  retryInSeconds: null, sendNowInSeconds: null,
  ...patch,
});

const preview = (patch: Partial<InvoicePreviewData> = {}): InvoicePreviewData => ({
  mode: 'live', unavailable: null, jobCode: 'L7P0AAH', accountName: 'Example Mobility', mxCustomer: 'C00000430', mxCustomerName: 'Example Mobility Pte Ltd',
  feeType: 'MISC - TRANSFER SERVICE', costCentre: '015', description: 'BEING CHARGES', lines: [{ description: 'Base fare', amount: '487.50' }],
  total: '487.50', blockers: [], invoice: null, chargesChanged: false,
  ...patch,
});

describe('invoicesByJob', () => {
  it('keys by kind and lower-case job id, so the two job kinds never mix', () => {
    const map = invoicesByJob([invoice(), invoice({ kind: 'CHAUFFEUR', jobCode: 'C7P0AAH' })]);
    expect(map.get(invoiceKey('LIMOUSINE', JOB_ID.toUpperCase()))?.jobCode).toBe('L7P0AAH');
    expect(map.get(invoiceKey('CHAUFFEUR', JOB_ID))?.jobCode).toBe('C7P0AAH');
    expect(invoicesByJob(undefined).size).toBe(0);
  });
});

describe('invoiceStageOf', () => {
  it('reads Created once Maximo issued the invoice, Billed once its Maximo status is BILLED', () => {
    expect(invoiceStageOf(invoice())).toBe('created');
    expect(invoiceStageOf(invoice({ invoiceStatus: null }))).toBe('created');
    expect(invoiceStageOf(invoice({ invoiceStatus: 'BILLED' }))).toBe('billed');
    expect(invoiceStageOf(invoice({ invoiceStatus: ' billed ' }))).toBe('billed');
  });
  it('has no stage without an invoice in Maximo: none, sending, failed or test mode', () => {
    expect(invoiceStageOf(undefined)).toBeNull();
    expect(invoiceStageOf(invoice({ status: 'QUEUED', invoiceNo: null }))).toBeNull();
    expect(invoiceStageOf(invoice({ status: 'FAILED', invoiceNo: null }))).toBeNull();
    expect(invoiceStageOf(invoice({ test: true, invoiceNo: 'MOCK00000007', invoiceStatus: 'BILLED' }))).toBeNull();
  });
});

describe('invoiceRefetchMs', () => {
  it('polls faster while an invoice is on its way', () => {
    expect(invoiceRefetchMs([invoice({ status: 'QUEUED' })])).toBe(10_000);
    expect(invoiceRefetchMs([invoice()])).toBe(60_000);
    expect(invoiceRefetchMs(undefined)).toBe(60_000);
  });
});

describe('panelStateOf', () => {
  it('reads the invoice state first', () => {
    expect(panelStateOf(preview({ invoice: invoice() }))).toBe('sent');
    expect(panelStateOf(preview({ invoice: invoice({ status: 'QUEUED' }) }))).toBe('sending');
    expect(panelStateOf(preview({ invoice: invoice({ status: 'FAILED' }) }))).toBe('failed');
  });
  it('is ready only with nothing blocking and the server able to send', () => {
    expect(panelStateOf(preview())).toBe('ready');
    expect(panelStateOf(preview({ blockers: [{ code: 'NO_MX_CUSTOMER', message: 'x' }] }))).toBe('blocked');
    expect(panelStateOf(preview({ unavailable: 'switched off' }))).toBe('unavailable');
  });
  it('still shows a sent invoice while the server is switched off', () => {
    expect(panelStateOf(preview({ unavailable: 'switched off', invoice: invoice() }))).toBe('sent');
  });
});

describe('formatMoney / formatSentAt', () => {
  it('formats SGD amounts, a discount, and a missing value', () => {
    expect(formatMoney('1487.5')).toBe('SGD 1,487.50');
    expect(formatMoney('-50.00')).toBe('-SGD 50.00');
    expect(formatMoney(null)).toBe('—');
    expect(formatMoney('abc')).toBe('—');
  });
  it('shows the sent time on the Singapore clock', () => {
    expect(formatSentAt('2026-12-14T03:01:00.000Z')).toMatch(/14 Dec 2026.*11:01/);
    expect(formatSentAt('2026-09-01T07:01:00Z')).toBe('1 Sep 2026, 15:01');
    expect(formatSentAt('1900-01-01')).toBe('—');
    expect(formatSentAt(null)).toBe('—');
    expect(formatSentAt('nope')).toBe('—');
  });
});

describe('a test row made in mock mode', () => {
  const test = invoice({ test: true, invoiceNo: 'MOCK00000007' });

  it('does not count on a live server: the job can be invoiced for real', () => {
    expect(standingInvoice(preview({ mode: 'live', invoice: test }))).toBeNull();
    expect(panelStateOf(preview({ mode: 'live', invoice: test }))).toBe('ready');
    expect(panelStateOf(preview({ mode: 'live', invoice: test, blockers: [{ code: 'NO_MX_CUSTOMER', message: 'x' }] }))).toBe('blocked');
  });

  it('is the job\'s invoice while the server is in mock mode', () => {
    expect(standingInvoice(preview({ mode: 'mock', invoice: test }))).toBe(test);
    expect(panelStateOf(preview({ mode: 'mock', invoice: test }))).toBe('sent');
  });

  it('a real invoice always counts', () => {
    expect(panelStateOf(preview({ mode: 'mock', invoice: invoice() }))).toBe('sent');
    expect(panelStateOf(preview({ mode: 'off', invoice: invoice(), unavailable: 'off' }))).toBe('sent');
  });
});

describe('waitText', () => {
  it.each([
    [0, 'less than a minute'],
    [59, 'less than a minute'],
    [60, 'about 1 minute'],
    [61, 'about 2 minutes'],
    [1620, 'about 27 minutes'],
    [3600, 'about 60 minutes'],
  ])('%i seconds reads "%s"', (seconds, text) => {
    expect(waitText(seconds)).toBe(text);
  });
});

describe('retryWaitOf', () => {
  const queued = (patch: Partial<InvoiceSummary> = {}) => invoice({ status: 'QUEUED', invoiceNo: null, attempts: 4, lastError: 'Could not reach Maximo: fetch failed', ...patch });

  it('is nothing for an invoice that is not waiting on a retry', () => {
    expect(retryWaitOf(preview(), queued())).toBeNull();
    expect(retryWaitOf(preview(), invoice())).toBeNull();
  });

  it('offers Send now once the last try has settled', () => {
    expect(retryWaitOf(preview(), queued({ retryInSeconds: 1620, sendNowInSeconds: 0 }))).toEqual({ nextTry: 'about 27 minutes', canSendNow: true, sendNowIn: null });
  });

  it('says how long until Send now, while Maximo may still be working on the last try', () => {
    expect(retryWaitOf(preview(), queued({ retryInSeconds: 3500, sendNowInSeconds: 200 }))).toEqual({ nextTry: 'about 59 minutes', canSendNow: false, sendNowIn: 'about 4 minutes' });
  });

  it('says nothing about Send now when the automatic try comes first anyway', () => {
    expect(retryWaitOf(preview(), queued({ retryInSeconds: 40, sendNowInSeconds: 280 }))).toEqual({ nextTry: 'less than a minute', canSendNow: false, sendNowIn: null });
    expect(retryWaitOf(preview(), queued({ retryInSeconds: 280, sendNowInSeconds: 280 }))).toEqual({ nextTry: 'about 5 minutes', canSendNow: false, sendNowIn: null });
  });

  it('is nothing for an invoice that is no longer queued, whatever it carries', () => {
    expect(retryWaitOf(preview(), invoice({ status: 'FAILED', retryInSeconds: 100, sendNowInSeconds: 0 }))).toBeNull();
  });

  it('never offers Send now while this server cannot send at all', () => {
    const settling = retryWaitOf(preview({ unavailable: 'switched off' }), queued({ retryInSeconds: 3500, sendNowInSeconds: 200 }));
    expect(settling).toEqual({ nextTry: 'about 59 minutes', canSendNow: false, sendNowIn: null });

    const wait = retryWaitOf(preview({ unavailable: 'Maximo invoicing is switched off on this server.' }), queued({ retryInSeconds: 1620, sendNowInSeconds: 0 }));
    expect(wait).toEqual({ nextTry: 'about 27 minutes', canSendNow: false, sendNowIn: null });
  });
});
