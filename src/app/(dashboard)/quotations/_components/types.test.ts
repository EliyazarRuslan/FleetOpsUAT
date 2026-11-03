import { describe, expect, it } from 'vitest';
import { quotationsHeaderDescription } from './types';

describe('quotationsHeaderDescription', () => {
  it('shows the plain count on a single page', () => {
    expect(quotationsHeaderDescription(1, 1)).toBe('1 quotation');
    expect(quotationsHeaderDescription(0, 0)).toBe('0 quotations');
  });
  it('notes page-scoped figures when there are several pages', () => {
    expect(quotationsHeaderDescription(120, 3)).toBe('120 quotations · figures cover this page');
  });
});
