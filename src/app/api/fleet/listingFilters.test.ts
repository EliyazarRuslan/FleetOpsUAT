import { describe, expect, it } from 'vitest';
import { buildListingFilter, rawTypesFor, UNASSIGNED_CCE } from './listingFilters';

const sp = (o: Record<string, string>) => new URLSearchParams(o);

describe('rawTypesFor', () => {
  const distinct = ['PV', 'pv ', 'CV', '#N/A', null, 'JACKSONTAYJK', 'Panel Van'];
  it('matches every raw spelling of a normalised type', () => {
    expect(rawTypesFor('PV', distinct)).toEqual({ values: ['PV', 'pv '], includeNull: false });
  });
  it('folds blanks, errors and usernames into Unknown', () => {
    expect(rawTypesFor('Unknown', distinct)).toEqual({ values: ['#N/A', 'JACKSONTAYJK'], includeNull: true });
  });
  it('still matches a raw value that is not in the snapshot (old exact links)', () => {
    expect(rawTypesFor('BV', distinct)).toEqual({ values: ['BV'], includeNull: false });
  });
});

describe('buildListingFilter', () => {
  it('returns no conditions without filters', () => {
    expect(buildListingFilter(sp({}), [])).toEqual({ conditions: [], params: [] });
  });

  it('keeps the legacy params working', () => {
    const f = buildListingFilter(sp({ q: 'SBA', cce: 'ali', overdue: 'servicing', excludeCustomer: 'IDLE' }), []);
    expect(f.conditions).toHaveLength(4);
    expect(f.params.map((p) => p.value)).toEqual(['%SBA%', '%ali%', 'IDLE']);
  });

  it('filters by type through bound parameters', () => {
    const f = buildListingFilter(sp({ type: 'PV' }), ['PV', 'pv ']);
    expect(f.conditions[0]).toBe('(vehicle_type IN (@pVtype0, @pVtype1))');
    expect(f.params.map((p) => p.value)).toEqual(['PV', 'pv ']);
  });

  it('includes NULL types for Unknown', () => {
    const f = buildListingFilter(sp({ type: 'Unknown' }), ['#N/A']);
    expect(f.conditions[0]).toBe('(vehicle_type IN (@pVtype0) OR vehicle_type IS NULL)');
  });

  it('matches an exact CCE, or every unassigned placeholder', () => {
    expect(buildListingFilter(sp({ cceIs: 'ALICEHUNGYN' }), []).conditions[0]).toBe('cce_customer = @pCceIs');
    const none = buildListingFilter(sp({ cceIs: UNASSIGNED_CCE }), []);
    expect(none.conditions[0]).toMatch(/^\(cce_customer IS NULL OR UPPER\(LTRIM\(RTRIM\(cce_customer\)\)\) IN \(/);
    expect(none.params).toEqual([]);
  });

  it('filters one servicing level, none, or overdue-or-due', () => {
    const one = buildListingFilter(sp({ svc: '2.Due Soon' }), []);
    expect(one.conditions[0]).toBe('servicing_overdue = @pSvc');
    expect(one.params[0].value).toBe('2.Due Soon');
    expect(buildListingFilter(sp({ svc: '__none__' }), []).conditions[0]).toBe("(servicing_overdue IS NULL OR LTRIM(RTRIM(servicing_overdue)) = '')");
    expect(buildListingFilter(sp({ svc: 'due-or-overdue' }), []).conditions[0]).toBe("servicing_overdue IN ('3.Servicing Due', '4.Overdue')");
  });
});
