import { describe, expect, it } from 'vitest';
import { ITEM_TYPES, blankLine, draftTotals, lineIssue, lineTouched, quotationMissing, toApiItems } from './quotationForm';

const line = (over: Partial<ReturnType<typeof blankLine>> = {}) => ({ ...blankLine('k'), ...over });

describe('ITEM_TYPES', () => {
  it('uses British spelling for labour but keeps the stored code', () => {
    expect(ITEM_TYPES[0]).toEqual({ label: 'Labour', value: 'labor' });
  });
});

describe('draftTotals', () => {
  it('adds 9% GST in whole cents', () => {
    const t = draftTotals([line({ quantity: '2', unitPrice: '10.005' }), line({ quantity: '1', unitPrice: '5' })]);
    expect(t).toEqual({ subtotal: 25.01, gst: 2.25, total: 27.26 });
  });
});

describe('lineIssue', () => {
  it('flags a line that would cost $0', () => {
    expect(lineIssue(line({ description: 'Wash', quantity: '1', unitPrice: '0' }))).toBe('Enter a price above SGD 0.00');
    expect(lineIssue(line({ description: 'Wash', quantity: '0', unitPrice: '5' }))).toBe('Enter a quantity above 0');
  });
  it('asks for a description', () => {
    expect(lineIssue(line({ quantity: '1', unitPrice: '5' }))).toBe('Add a description');
  });
  it('passes a complete line', () => {
    expect(lineIssue(line({ description: 'Wash', quantity: '1', unitPrice: '5' }))).toBeNull();
  });
});

describe('quotationMissing', () => {
  it('names what blocks saving', () => {
    expect(quotationMissing('', [line()])).toEqual(['Customer', 'Line 1']);
    expect(quotationMissing('ACME', [line({ description: 'Wash', quantity: '1', unitPrice: '5' })])).toEqual([]);
  });
});

describe('toApiItems', () => {
  it('sends numbers and trimmed text, without the client key', () => {
    expect(toApiItems([line({ item_type: 'material', description: ' Pads ', quantity: '2', unitPrice: '45.5' })]))
      .toEqual([{ item_type: 'material', description: 'Pads', quantity: 2, unit_price: 45.5 }]);
  });
});

describe('lineTouched', () => {
  it('is false for the untouched starter line', () => {
    expect(lineTouched(blankLine('a'))).toBe(false);
    expect(lineTouched(line({ unitPrice: '0' }))).toBe(true);
  });
});
