import { describe, expect, it } from 'vitest';
import { FORBIDDEN_VENDOR_KEYS, toVendorLineDto, toVendorQuotationDto } from './dto';

const row = {
  id: 7,
  quotation_ref: 'Q-0007',
  kind: 'ORIGINAL',
  status: 'APPROVED',
  revision: 2,
  subtotal: '396.25',
  tax_amount: 35.66,
  total_amount: '431.91',
  rejection_reason: null,
  submitted_at: new Date('2026-10-01T02:00:00.000Z'),
  authorised_at: '2026-10-02T03:00:00.000Z',
  estimated_ready_at: null,
  approved_by: 'boss',
  rejected_by: 'x',
  assigned_approver: 'mgr',
  markup_factor: 1.2,
  customer_total: 999,
};
const line = (n: number, extra: object = {}) => ({
  item_type: 'material',
  description: `d${n}`,
  quantity: '2.00',
  unit_price: '120.50',
  total_price: '241.00',
  markup_factor: 1.3,
  customer_unit_price: 156.65,
  customer_total: 313.3,
  sort_order: n,
  ...extra,
});

const KEYS = [
  'id', 'ref', 'kind', 'status', 'statusLabel', 'revision', 'subtotal', 'taxAmount', 'totalAmount',
  'rejectionReason', 'submittedAt', 'authorisedAt', 'estimatedReadyAt', 'lines', 'draft',
].sort();

describe('vendor DTOs', () => {
  const dto = toVendorQuotationDto(row, [line(2), line(1)]);

  it('exposes exactly the allow-listed keys', () => {
    expect(Object.keys(dto).sort()).toEqual(KEYS);
    expect(Object.keys(dto.lines[0]).sort()).toEqual(
      ['description', 'itemType', 'quantity', 'totalPrice', 'unitPrice'],
    );
  });
  it('never leaks forbidden keys', () => {
    expect(JSON.stringify(dto)).not.toMatch(FORBIDDEN_VENDOR_KEYS);
  });
  it('coerces decimals and dates, sorts lines, labels status', () => {
    expect(dto.subtotal).toBe(396.25);
    expect(dto.totalAmount).toBe(431.91);
    expect(dto.submittedAt).toBe('2026-10-01T02:00:00.000Z');
    expect(dto.authorisedAt).toBe('2026-10-02T03:00:00.000Z');
    expect(dto.estimatedReadyAt).toBeNull();
    expect(dto.lines.map((l) => l.description)).toEqual(['d1', 'd2']);
    expect(dto.lines[0].unitPrice).toBe(120.5);
    expect(dto.statusLabel).toBe('Authorised — proceed');
  });
  it('maps a single line', () => {
    expect(toVendorLineDto(line(1))).toEqual({
      itemType: 'material', description: 'd1', quantity: 2, unitPrice: 120.5, totalPrice: 241,
    });
  });
});

describe('toVendorQuotationDto rejection reason', () => {
  it('redacts emails and Singapore phone numbers', () => {
    const dto = toVendorQuotationDto(
      { ...row, status: 'REJECTED', rejection_reason: 'Call Ben +65 9123 4567 or ben@goldbell.com' },
      [],
    );
    expect(dto.rejectionReason).toBe('Call Ben [phone hidden] or [hidden]');
  });
});

describe('toVendorQuotationDto draft', () => {
  it('returns the validated draft lines', () => {
    const draft = [{ itemType: 'labor', description: 'Respray', quantity: 1, unitPrice: null }];
    expect(toVendorQuotationDto({ ...row, draft_json: JSON.stringify(draft) }, []).draft).toEqual(draft);
  });
  it('reads a missing or malformed draft as null', () => {
    expect(toVendorQuotationDto(row, []).draft).toBeNull();
    expect(toVendorQuotationDto({ ...row, draft_json: '{oops' }, []).draft).toBeNull();
    expect(toVendorQuotationDto({ ...row, draft_json: '[{"itemType":"bogus"}]' }, []).draft).toBeNull();
  });
});
