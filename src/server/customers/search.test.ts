import { describe, expect, it } from 'vitest';
import { customerSearchParams, CUSTOMER_SEARCH_WHERE } from './search';

describe('customer search', () => {
  it('matches name, code and agreement plates / vehicle numbers', () => {
    expect(CUSTOMER_SEARCH_WHERE).toContain('c.customer_name LIKE @q');
    expect(CUSTOMER_SEARCH_WHERE).toContain('c.customer_code LIKE @q');
    expect(CUSTOMER_SEARCH_WHERE).toContain('a.asset_num LIKE @q');
    expect(CUSTOMER_SEARCH_WHERE).toContain("REPLACE(a.asset_registration_no, ' ', '') LIKE @qPlate");
  });
  it('builds LIKE params; the plate param ignores spaces', () => {
    expect(customerSearchParams(' SNC 1234 ')).toEqual({ q: '%SNC 1234%', qPlate: '%SNC1234%' });
  });
  it('returns null for an empty query', () => {
    expect(customerSearchParams('   ')).toBeNull();
  });
});
