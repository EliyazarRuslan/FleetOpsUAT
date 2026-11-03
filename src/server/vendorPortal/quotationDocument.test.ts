import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('./staffQuotation', () => ({ getStaffQuotation: m.get }));

import { PDFDocument } from 'pdf-lib';
import { buildStaffPricing, toStaffItemDto } from '@/lib/vendorPortal/staffDto';
import { DOCUMENT_MSG, QuotationDocumentError, loadQuotationDocument } from './quotationDocument';

const item = (o: Record<string, unknown> = {}) =>
  toStaffItemDto({ id: 1, item_type: 'material', description: 'Pad', quantity: 1, unit_price: 10, total_price: 10, ...o });

function quote(o: Record<string, unknown> = {}, items = [item()]) {
  return {
    id: 5, ref: 'QT/5', kind: 'ORIGINAL', status: 'PENDING', revision: 1, issuedAt: null,
    vendorId: 'vnd_1', vendorName: 'Ace', plate: 'SGP1A', model: null, customerName: null, jobRef: null,
    pricing: buildStaffPricing(items, { subtotal: 10, taxAmount: 0.9, totalAmount: 10.9 }),
    ...o,
  };
}

async function errorOf(p: Promise<unknown>): Promise<QuotationDocumentError> {
  try { await p; } catch (e) { return e as QuotationDocumentError; }
  throw new Error('expected an error');
}

beforeEach(() => m.get.mockReset());

describe('loadQuotationDocument', () => {
  it('renders the PDF with a sanitised filename', async () => {
    m.get.mockResolvedValue(quote());
    const doc = await loadQuotationDocument(5, 'NO_PRICES');
    expect(doc.filename).toBe('QT_5-NO_PRICES.pdf');
    expect((await PDFDocument.load(doc.bytes)).getPageCount()).toBe(1);
  });
  it('404 missing, 409 non-vendor, 409 no lines', async () => {
    m.get.mockResolvedValue(null);
    expect((await errorOf(loadQuotationDocument(5, 'NO_PRICES'))).status).toBe(404);
    m.get.mockResolvedValue(quote({ vendorId: null }));
    expect(await errorOf(loadQuotationDocument(5, 'NO_PRICES'))).toMatchObject({ status: 409, message: DOCUMENT_MSG.notVendor });
    m.get.mockResolvedValue(quote({}, []));
    expect(await errorOf(loadQuotationDocument(5, 'NO_PRICES'))).toMatchObject({ status: 409, message: DOCUMENT_MSG.noLines });
  });
  it('CUSTOMER without markup on every line → 409 with the user-facing message', async () => {
    m.get.mockResolvedValue(quote());
    expect(await errorOf(loadQuotationDocument(5, 'CUSTOMER'))).toMatchObject({ status: 409, message: 'Set the markup on every line first' });
  });
});
