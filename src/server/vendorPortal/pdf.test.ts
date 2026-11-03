import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { buildStaffPricing, toStaffItemDto } from '@/lib/vendorPortal/staffDto';
import { CustomerPricesIncomplete, renderQuotationPdf, wrapText } from './pdf';
import { buildQuotationLayout, fileStemOf, isQuotationPdfVariant } from './pdf.layout';
import type { StaffQuotation } from './staffQuotation';

const MONEY = /\$|\b\d{1,3}(,\d{3})*\.\d{2}\b/;

function quote(o: { priced?: boolean; lines?: number } = {}): StaffQuotation {
  const priced = o.priced ?? true;
  const base = [
    { id: 1, item_type: 'material', description: 'Front brake pads (pair)', quantity: 1.25, unit_price: 120.5, total_price: 150.63, markup_factor: 1.5, customer_unit_price: 180.75, customer_total: 225.94 },
    { id: 2, item_type: 'labor', description: 'Labour — replace pads', quantity: 2, unit_price: 80, total_price: 160, markup_factor: priced ? 1.3 : null, customer_unit_price: priced ? 104 : null, customer_total: priced ? 208 : null },
  ];
  const extra = Array.from({ length: Math.max(0, (o.lines ?? 2) - 2) }, (_, i) => ({
    id: 10 + i, item_type: 'service', description: `Inspection item ${i + 1} with a reasonably long description that wraps`, quantity: 1, unit_price: 10, total_price: 10, markup_factor: 1.3, customer_unit_price: 13, customer_total: 13,
  }));
  const items = [...base, ...extra].map(toStaffItemDto);
  const vendorSubtotal = items.reduce((s, i) => s + i.totalPrice, 0);
  return {
    id: 5, ref: 'QT-2026/0005', kind: 'ORIGINAL', status: 'APPROVED', revision: 2,
    issuedAt: '2026-10-18T02:00:00.000Z', vendorId: 'vnd_1', vendorName: 'Ace Motors',
    plate: 'SGP1234A', model: 'Toyota Corolla', customerName: 'Acme Pte Ltd', jobRef: 'J-77',
    pricing: buildStaffPricing(items, { subtotal: vendorSubtotal, taxAmount: 0, totalAmount: vendorSubtotal }),
  };
}

describe('buildQuotationLayout', () => {
  it('VENDOR_COST: vendor prices, workshop named, internal notice', () => {
    const l = buildQuotationLayout(quote(), 'VENDOR_COST');
    expect(l.title).toBe('Repair quotation — vendor cost (internal)');
    expect(l.issuer).toBe('Issued by Goldbell Car Rental');
    expect(l.repairBy).toBe('Repair by Ace Motors');
    expect(l.notice).toMatch(/Internal/);
    expect(l.rows[0]).toMatchObject({ no: '1', type: 'Part', qty: '1.25', unit: '120.50', total: '150.63' });
    expect(l.rows[1]).toMatchObject({ type: 'Labour', unit: '80.00', total: '160.00' });
    expect(l.totals?.[0]).toEqual({ label: 'Subtotal', value: '310.63', strong: false });
    expect(l.footerNote).toBe('Prices in SGD');
  });

  it('CUSTOMER: marked-up prices + customer totals, Goldbell issues, workshop named', () => {
    const l = buildQuotationLayout(quote(), 'CUSTOMER');
    expect(l.title).toBe('Repair quotation');
    expect(l.rows.map((r) => [r.unit, r.total])).toEqual([['180.75', '225.94'], ['104.00', '208.00']]);
    // 433.94 + 9% GST 39.05 = 472.99
    expect(l.totals?.map((t) => t.value)).toEqual(['433.94', '39.05', '472.99']);
    expect(l.issuer).toBe('Issued by Goldbell Car Rental');
    expect(l.repairBy).toBe('Repair by Ace Motors');
    expect(l.notice).toBeNull();
  });

  it('no "Repair by" line when the vendor name is unknown', () => {
    expect(buildQuotationLayout({ ...quote(), vendorName: null }, 'CUSTOMER').repairBy).toBeNull();
  });

  it('CUSTOMER refuses while a line has no markup', () => {
    expect(() => buildQuotationLayout(quote({ priced: false }), 'CUSTOMER')).toThrow(CustomerPricesIncomplete);
    expect(() => buildQuotationLayout(quote({ priced: false }), 'NO_PRICES')).not.toThrow();
  });

  it('NO_PRICES: no money anywhere — no price columns, no totals; workshop named', () => {
    const l = buildQuotationLayout(quote(), 'NO_PRICES');
    expect(l.title).toBe('Scope of repair work');
    expect(l.columns.map((c) => c.key)).toEqual(['no', 'description', 'type', 'qty']);
    expect(l.totals).toBeNull();
    expect(l.footerNote).toBeNull();
    for (const row of l.rows) {
      expect(Object.keys(row).sort()).toEqual(['description', 'no', 'qty', 'type']);
      expect(`${row.description} ${row.type}`).not.toMatch(MONEY);
    }
    expect(JSON.stringify(l)).not.toMatch(/120\.50|180\.75/);
    expect([l.issuer, l.repairBy]).toEqual(['Issued by Goldbell Car Rental', 'Repair by Ace Motors']);
  });

  it('identity band and SGT subline', () => {
    const l = buildQuotationLayout(quote(), 'NO_PRICES');
    expect(l.identity).toEqual(['VEHICLE SGP1234A', 'Toyota Corolla', 'Acme Pte Ltd', 'JOB J-77']);
    expect(l.subline).toBe('Revision 2 · 18 Oct 2026, 10:00');
  });
});

describe('helpers', () => {
  it('fileStemOf sanitises the ref', () => {
    expect(fileStemOf('QT-2026/0005', 'CUSTOMER')).toBe('QT-2026_0005-CUSTOMER');
    expect(fileStemOf('../"x"\r\n', 'NO_PRICES')).toBe('x_-NO_PRICES');
    expect(fileStemOf('', 'VENDOR_COST')).toBe('quotation-VENDOR_COST');
  });
  it('isQuotationPdfVariant is strict', () => {
    expect(isQuotationPdfVariant('CUSTOMER')).toBe(true);
    expect(isQuotationPdfVariant('customer')).toBe(false);
    expect(isQuotationPdfVariant(undefined)).toBe(false);
  });
  it('wrapText wraps words and breaks over-long words', () => {
    const measure = (s: string) => s.length;
    expect(wrapText('aa bb cc', measure, 5)).toEqual(['aa bb', 'cc']);
    expect(wrapText('abcdefghij', measure, 4)).toEqual(['abcd', 'efgh', 'ij']);
    expect(wrapText('', measure, 4)).toEqual(['']);
  });
});

describe('renderQuotationPdf', () => {
  it.each(['VENDOR_COST', 'CUSTOMER', 'NO_PRICES'] as const)('%s renders a loadable A4 PDF', async (variant) => {
    const bytes = await renderQuotationPdf(quote(), variant);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toContain('QT-2026/0005');
  });
  it('long quotes break across pages', async () => {
    const doc = await PDFDocument.load(await renderQuotationPdf(quote({ lines: 50 }), 'CUSTOMER'));
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });
  it('CUSTOMER with an unpriced line throws the typed error', async () => {
    await expect(renderQuotationPdf(quote({ priced: false }), 'CUSTOMER')).rejects.toBeInstanceOf(CustomerPricesIncomplete);
  });
});

describe('renderQuotationPdf — hostile text', () => {
  it('control chars, emoji and CJK in descriptions never break rendering', async () => {
    const q = quote();
    const items = q.pricing.items.map((it, i) => (i === 0 ? { ...it, description: 'Pad\u0085\u007f\u009b 🔧 中文 刹车片' } : it));
    const hostile = { ...q, ref: 'QT-\u0085-5', plate: 'SGP\u007f1', customerName: '客户 🚗', pricing: { ...q.pricing, items } };
    for (const v of ['VENDOR_COST', 'CUSTOMER', 'NO_PRICES'] as const) {
      const doc = await PDFDocument.load(await renderQuotationPdf(hostile, v));
      expect(doc.getPageCount()).toBe(1);
    }
  });
});
