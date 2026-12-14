import { describe, expect, it } from 'vitest';
import type { InvoiceSummary } from '@/lib/limoInvoice/types';
import { formatMoney, formatSentAt, invoiceBadgeOf, invoiceKey, invoiceRefetchMs, invoicesByJob, panelStateOf, standingInvoice, type InvoicePreviewData } from './mxInvoices';

const JOB_ID = '6f1c2f7e-5b0a-4d53-9a53-1f0a8f3f2b11';

const invoice = (patch: Partial<InvoiceSummary> = {}): InvoiceSummary => ({
  kind: 'LIMOUSINE', jobId: JOB_ID, jobCode: 'L7P0AAH', status: 'SENT', mxCustomer: 'C00000430', expectedPreTax: '487.50',
  invoiceNo: 'CXI00191502', salesOrder: 'SO1228317', invoiceStatus: 'REVIEWED', preTax: '487.50', gst: '43.88', total: '531.38',
  amountMatches: true, attempts: 1, lastError: null, requestedAt: '2026-12-14T03:00:00.000Z', sentAt: '2026-12-14T03:01:00.000Z', test: false,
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

describe('invoiceBadgeOf', () => {
  it('shows the invoice number once sent', () => {
    expect(invoiceBadgeOf(invoice())).toEqual({ label: 'CXI00191502', tone: 'success' });
  });
  it('warns when Maximo billed a different amount', () => {
    expect(invoiceBadgeOf(invoice({ amountMatches: false }))).toEqual({ label: 'CXI00191502', tone: 'warning' });
  });
  it('never shows a test row as invoiced', () => {
    expect(invoiceBadgeOf(invoice({ test: true, invoiceNo: 'MOCK00000007' }))).toEqual({ label: 'Test MOCK00000007', tone: 'neutral' });
  });
  it('shows sending and failed states, and nothing without an invoice', () => {
    expect(invoiceBadgeOf(invoice({ status: 'QUEUED', invoiceNo: null }))).toEqual({ label: 'Invoice sending', tone: 'info' });
    expect(invoiceBadgeOf(invoice({ status: 'FAILED', invoiceNo: null }))).toEqual({ label: 'Invoice failed', tone: 'danger' });
    expect(invoiceBadgeOf(undefined)).toBeNull();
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
    expect(formatMoney('1487.5')).toBe('S$1,487.50');
    expect(formatMoney('-50.00')).toBe('-S$50.00');
    expect(formatMoney(null)).toBe('—');
    expect(formatMoney('abc')).toBe('—');
  });
  it('shows the sent time on the Singapore clock', () => {
    expect(formatSentAt('2026-12-14T03:01:00.000Z')).toMatch(/14 Dec 2026.*11:01/);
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
