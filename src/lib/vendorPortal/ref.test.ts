import { describe, it, expect } from 'vitest';
import { generateQuotationRef } from './ref';

describe('generateQuotationRef', () => {
  it('formats Q-yyMMdd-XXXX on the Singapore day', () => {
    // 2026-10-19 17:00 UTC is already 2026-10-20 in Singapore.
    expect(generateQuotationRef(new Date('2026-10-19T17:00:00Z'))).toMatch(/^Q-261020-[0-9A-F]{4}$/);
  });
});
