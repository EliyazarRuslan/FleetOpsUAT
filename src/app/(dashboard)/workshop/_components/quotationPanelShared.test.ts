import { describe, expect, it } from 'vitest';
import { isBlankItem, quotationLinesHint } from './quotationPanelShared';

const line = (description: string, quantity: string, unitPrice: string) => ({ key: 0, description, quantity, unitPrice });

describe('quotationLinesHint', () => {
  it('asks for a description first', () => {
    expect(quotationLinesHint([line('', '1', '10')])).toMatch(/description/);
  });
  it('blocks $0 lines', () => {
    expect(quotationLinesHint([line('Brake pads', '1', '0')])).toMatch(/above SGD 0\.00/);
    expect(quotationLinesHint([line('Brake pads', '0', '10')])).toMatch(/above SGD 0\.00/);
  });
  it('is empty when every line is complete', () => {
    expect(quotationLinesHint([line('Brake pads', '2', '45.50')])).toBe('');
  });
});

describe('isBlankItem', () => {
  it('treats the untouched starter line as blank', () => {
    expect(isBlankItem(line('', '1', ''))).toBe(true);
    expect(isBlankItem(line('x', '1', ''))).toBe(false);
  });
});
