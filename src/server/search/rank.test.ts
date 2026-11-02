import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', async () => {
  const { sqlTypesMock } = await import('@/test/sqlRecorder');
  return { sql: sqlTypesMock() };
});

import {
  bindExclusions, chips, likePatterns, matchOf, mergeVehicles, normalizePlate, normalizeTerm,
  stripVisitSuffix, textParamType, CUSTOMER_MATCH, JOB_MATCH, VEHICLE_MATCH, type VehicleRow,
} from './rank';

describe('normalizeTerm', () => {
  it('applies NFKC, collapses whitespace and trims', () => {
    expect(normalizeTerm('  ＳＢＡ\t 1234 \n X  ')).toBe('SBA 1234 X');
  });
});

describe('plate term', () => {
  it('strips whitespace and upper-cases', () => {
    expect(normalizePlate('sba 1234 x')).toBe('SBA1234X');
  });
});

describe('stripVisitSuffix', () => {
  it('drops a mobile visit suffix', () => {
    expect(stripVisitSuffix('CRSVC00184-03')).toBe('CRSVC00184');
    expect(stripVisitSuffix('CRBD00002-1')).toBe('CRBD00002');
  });
  it('leaves plain refs and other text alone', () => {
    expect(stripVisitSuffix('CRSR0000001')).toBe('CRSR0000001');
    expect(stripVisitSuffix('ABC-01')).toBe('ABC-01');
    expect(stripVisitSuffix('CRSVC00184-0001')).toBe('CRSVC00184-0001');
  });
});

describe('likePatterns', () => {
  it('escapes %, _ and [ with brackets', () => {
    expect(likePatterns('5%_[x')).toEqual({
      exact: '5%_[x',
      prefix: '5[%][_][[]x%',
      contains: '%5[%][_][[]x%',
    });
  });
});

describe('likePatterns — other LIKE metacharacters', () => {
  // No ESCAPE clause: outside [...] SQL Server treats ^ and ] literally, and
  // \ has no meaning at all, but [\] keeps it unambiguous.
  it('brackets \\ and leaves ^ and ] literal', () => {
    expect(likePatterns('a^b')).toEqual({ exact: 'a^b', prefix: 'a^b%', contains: '%a^b%' });
    expect(likePatterns('a]b')).toEqual({ exact: 'a]b', prefix: 'a]b%', contains: '%a]b%' });
    expect(likePatterns('a\\b').prefix).toBe('a[\\]b%');
    expect(likePatterns('[^]').prefix).toBe('[[]^]%');
    expect(likePatterns('%_[^]\\').contains).toBe('%[%][_][[]^][\\]%');
  });
});

describe('textParamType', () => {
  it('binds ASCII as VarChar and non-ASCII as NVarChar', () => {
    expect(textParamType('ACME Pte')).toEqual({ type: 'VarChar', length: 200 });
    expect(textParamType('金辉')).toEqual({ type: 'NVarChar', length: 200 });
  });
});

describe('bindExclusions', () => {
  it('binds every value and returns a NOT IN over parameter names only', () => {
    const inputs: unknown[][] = [];
    const req = { input: (...a: unknown[]) => { inputs.push(a); return req; }, query: vi.fn() };
    const frag = bindExclusions(req as never, 'c.code', 'ex', ["A'1", 'B2'], () => 'T');
    expect(frag).toBe(' AND c.code NOT IN (@ex0, @ex1)');
    expect(inputs).toEqual([['ex0', 'T', "A'1"], ['ex1', 'T', 'B2']]);
    expect(bindExclusions(req as never, 'c.code', 'ex', [], () => 'T')).toBe('');
  });
});

describe('matchOf', () => {
  it('maps ranks per entity and clamps unknown ranks to the weakest', () => {
    expect(VEHICLE_MATCH.map((_, i) => matchOf(VEHICLE_MATCH, i))).toEqual(['exact', 'prefix', 'contains']);
    expect(matchOf(JOB_MATCH, 1)).toBe('exact');
    expect(matchOf(JOB_MATCH, 2)).toBe('prefix');
    expect(matchOf(CUSTOMER_MATCH, 3)).toBe('prefix');
    expect(matchOf(CUSTOMER_MATCH, 4)).toBe('contains');
    expect(matchOf(CUSTOMER_MATCH, 99)).toBe('contains');
  });
});

describe('mergeVehicles', () => {
  const row = (plate: string, rank: number, model: string | null = null, customer: string | null = null): VehicleRow =>
    ({ plate, model, customer_name: customer, match_rank: rank });

  it('de-dupes across masters, canonical wins, legacy fills nulls, min rank', () => {
    const merged = mergeVehicles(
      [row('SBA1', 1, 'Hiace', null), row('SBA2', 1, null, 'Canon Co')],
      [row('SBA1', 0, 'Legacy model', 'ACME'), row('SBA2', 1, 'NV200', 'Legacy Co')],
      10,
    );
    expect(merged).toEqual([
      { plate: 'SBA1', model: 'Hiace', customer_name: 'ACME', match_rank: 0, listingCustomer: 'ACME' },
      { plate: 'SBA2', model: 'NV200', customer_name: 'Canon Co', match_rank: 1, listingCustomer: 'Legacy Co' },
    ]);
  });

  it('sorts by (rank, plate) and slices to take', () => {
    const merged = mergeVehicles([row('SBC', 2), row('SBB', 1)], [row('SBA', 1), row('SBD', 0)], 3);
    expect(merged.map((v) => v.plate)).toEqual(['SBD', 'SBA', 'SBB']);
  });
});

describe('chips', () => {
  it('drops blanks and caps at three', () => {
    expect(chips(['a', '', null, undefined, 'b', 'c', 'd'])).toEqual(['a', 'b', 'c']);
  });
});
