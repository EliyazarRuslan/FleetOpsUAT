import { describe, expect, it } from 'vitest';
import {
  editModeFor, editorTotals, initialLines, lineErrors, moveLine, parseDecimal, sendBlocker, toDraftLines, toSubmitLines, type EditorLine,
} from './editorModel';

const line = (over: Partial<EditorLine> = {}): EditorLine => ({
  id: 'a', itemType: 'labor', description: 'Respray', quantity: '1', unitPrice: '100', ...over,
});

describe('quote editor model', () => {
  it('parses decimals strictly', () => {
    expect(parseDecimal('12.5')).toBe(12.5);
    expect(parseDecimal('.5')).toBe(0.5);
    expect(parseDecimal('12.')).toBe(12);
    expect(parseDecimal('1e3')).toBeNull();
    expect(parseDecimal('1,000')).toBeNull();
    expect(parseDecimal('')).toBeNull();
  });

  it('validates like the server', () => {
    expect(lineErrors(line())).toEqual({});
    expect(lineErrors(line({ description: '  ' })).description).toBe('Describe the work or part');
    expect(lineErrors(line({ quantity: '0' })).quantity).toBe('Quantity must be more than 0');
    expect(lineErrors(line({ quantity: '1.234' })).quantity).toBe('At most 2 decimal places');
    expect(lineErrors(line({ quantity: 'abc' })).quantity).toBe('Quantity must be a number');
    expect(lineErrors(line({ quantity: '100000' })).quantity).toBe('At most 99,999');
    expect(lineErrors(line({ unitPrice: '' })).unitPrice).toBe('Enter a unit price');
    expect(lineErrors(line({ unitPrice: '0' })).unitPrice).toBeUndefined();
    expect(lineErrors(line({ unitPrice: '9.999' })).unitPrice).toBe('At most 2 decimal places');
    expect(lineErrors(line({ description: 'x'.repeat(501) })).description).toBe('At most 500 characters');
  });

  it('totals with 9% GST over valid lines only', () => {
    const t = editorTotals([
      line({ quantity: '3', unitPrice: '1.01' }),
      line({ unitPrice: '' }),
      line({ quantity: '1.234', unitPrice: '50' }),
      line({ description: '', quantity: '1', unitPrice: '999' }),
      line({ quantity: '2', unitPrice: '450' }),
    ]);
    expect(t.subtotal).toBe(903.03);
    expect(t.taxAmount).toBe(81.27);
    expect(t.totalAmount).toBe(984.3);
  });

  it('explains why sending is blocked', () => {
    expect(sendBlocker([line()])).toBeNull();
    expect(sendBlocker([])).toBe('Add a line to send');
    expect(sendBlocker([line(), line({ unitPrice: '' })])).toBe('1 line needs fixing');
    expect(sendBlocker([line({ description: '' }), line({ quantity: '0' })])).toBe('2 lines need fixing');
  });

  it('builds submit and always-valid draft payloads', () => {
    expect(toSubmitLines([line({ description: ' Paint ' })])).toEqual([{ itemType: 'labor', description: 'Paint', quantity: 1, unitPrice: 100 }]);
    expect(toDraftLines([line({ quantity: 'abc', unitPrice: '12.' })])).toEqual([
      { itemType: 'labor', description: 'Respray', quantity: null, unitPrice: 12 },
    ]);
  });

  it('starts from the draft, else the stored lines, else one blank line', () => {
    const stored = [{ itemType: 'material', description: 'Lamp', quantity: 1, unitPrice: 320, totalPrice: 320 }];
    expect(initialLines({ lines: stored, draft: [{ description: 'Draft', quantity: null }] })[0]).toMatchObject({ description: 'Draft', quantity: '', itemType: 'labor' });
    expect(initialLines({ lines: stored, draft: null })[0]).toMatchObject({ description: 'Lamp', itemType: 'material', unitPrice: '320' });
    expect(initialLines({ lines: [], draft: [] })).toHaveLength(1);
  });

  it('moves lines without mutating', () => {
    const ls = [line({ id: '1' }), line({ id: '2' })];
    expect(moveLine(ls, 0, 1).map((l) => l.id)).toEqual(['2', '1']);
    expect(moveLine(ls, 0, -1).map((l) => l.id)).toEqual(['1', '2']);
    expect(ls.map((l) => l.id)).toEqual(['1', '2']);
  });

  it('maps status to an edit mode', () => {
    expect(editModeFor('AWAITING_VENDOR')).toBe('submit');
    expect(editModeFor('REJECTED')).toBe('submit');
    expect(editModeFor('WITHDRAWN')).toBe('submit');
    expect(editModeFor('PENDING')).toBe('amend');
    expect(editModeFor('APPROVED')).toBeNull();
  });
});
