import { describe, expect, it } from 'vitest';
import type { SearchGroup, SearchHit } from '@/lib/search/constants';
import { buildOptionGroups, liveMessage, optionId, PAGES_WITH_RECORDS } from './search-options';
import type { RecordSearchState } from './useRecordSearch';

const page = (label: string) => ({ href: `/${label.toLowerCase()}`, label, icon: '', group: 'today' as const });
const PAGES = ['Sales 1', 'Sales 2', 'Sales 3', 'Sales 4', 'Sales 5', 'Sales 6'].map(page);

const hit = (entity: SearchHit['entity'], id: string, match: SearchHit['match'] = 'prefix'): SearchHit =>
  ({ entity, id, primary: id, secondary: [], href: `/${entity}/${id}`, match });
const grp = (entity: SearchHit['entity'], hits: SearchHit[]): SearchGroup =>
  ({ entity, label: entity, hits, truncated: false });

type Rec = Omit<RecordSearchState, 'retry'>;
const rec = (over: Partial<Rec> = {}): Rec => ({ status: 'success', groups: [], failed: [], settledQuery: 'sales', ...over });

const keys = (gs: ReturnType<typeof buildOptionGroups>) => gs.map((g) => g.key);

describe('buildOptionGroups', () => {
  it('puts pages first, capped at 4 once the query reaches 2 characters', () => {
    const gs = buildOptionGroups(PAGES, rec({ groups: [grp('vehicle', [hit('vehicle', 'SALES1')])] }), 'sales');
    expect(keys(gs)).toEqual(['pages', 'vehicle']);
    expect(gs[0].options).toHaveLength(PAGES_WITH_RECORDS);
  });

  it('keeps the full page list for a 1-character query', () => {
    const gs = buildOptionGroups(PAGES, rec({ status: 'idle', settledQuery: '' }), 's');
    expect(gs[0].options).toHaveLength(6);
  });

  it('excludes stale groups whose settledQuery differs from the query', () => {
    const gs = buildOptionGroups(PAGES, rec({ settledQuery: 'sale', groups: [grp('vehicle', [hit('vehicle', 'X')])] }), 'sales');
    expect(keys(gs)).toEqual(['pages']);
  });

  it('sorts a group holding an exact hit first, else Vehicles → Jobs → Customers', () => {
    const groups = [grp('customer', [hit('customer', 'C1')]), grp('job', [hit('job', 'J1')]), grp('vehicle', [hit('vehicle', 'V1')])];
    expect(keys(buildOptionGroups([], rec({ groups }), 'sales'))).toEqual(['vehicle', 'job', 'customer']);
    const withExact = [grp('vehicle', [hit('vehicle', 'V1')]), grp('customer', [hit('customer', 'C1', 'exact')])];
    expect(keys(buildOptionGroups([], rec({ groups: withExact }), 'sales'))).toEqual(['customer', 'vehicle']);
  });

  it('appends a retry option on error or partial failure, only for the current query', () => {
    expect(keys(buildOptionGroups([], rec({ status: 'error' }), 'sales'))).toEqual(['status']);
    const partial = buildOptionGroups([], rec({ failed: ['job'], groups: [grp('vehicle', [hit('vehicle', 'V')])] }), 'sales');
    expect(keys(partial)).toEqual(['vehicle', 'status']);
    expect(partial[1].options).toEqual([{ kind: 'retry', key: 'retry' }]);
    expect(keys(buildOptionGroups([], rec({ status: 'error', settledQuery: 'old' }), 'sales'))).toEqual([]);
  });

  it('shows the same query’s groups while a retry reloads them', () => {
    const gs = buildOptionGroups([], rec({ status: 'loading', groups: [grp('job', [hit('job', 'J')])] }), 'sales');
    expect(keys(gs)).toEqual(['job']);
  });

  it('produces unique option keys, dropping duplicates', () => {
    const groups = [grp('customer', [hit('customer', 'C1'), hit('customer', 'C1')]), grp('vehicle', [hit('vehicle', 'C1')])];
    const all = buildOptionGroups(PAGES, rec({ groups, failed: ['job'] }), 'sales').flatMap((g) => g.options.map((o) => o.key));
    expect(new Set(all).size).toBe(all.length);
    expect(all).toContain('customer:C1');
    expect(all).toContain('vehicle:C1');
  });
});

describe('optionId', () => {
  it('joins list id, group key and index', () => {
    expect(optionId('L', 'vehicle', 2)).toBe('L-vehicle-2');
  });
});

describe('liveMessage', () => {
  const groups = [grp('vehicle', [hit('vehicle', 'V1'), hit('vehicle', 'V2')]), grp('job', [hit('job', 'J1')])];

  it('announces settled counts', () => {
    const r = rec({ groups });
    const gs = buildOptionGroups([page('Sales')], r, 'sales');
    expect(liveMessage(gs, r, 'sales')).toBe('4 results: 1 page, 2 vehicles, 1 job.');
  });

  it('returns null while loading so the region keeps its text', () => {
    const r = rec({ status: 'loading', settledQuery: 'sale' });
    expect(liveMessage(buildOptionGroups(PAGES, r, 'sales'), r, 'sales')).toBeNull();
  });

  it('announces no-match, failure and partial failure', () => {
    expect(liveMessage([], rec(), 'sales')).toBe('No pages or records match.');
    expect(liveMessage([], rec({ status: 'error' }), 'sales')).toBe('Record search failed. Retry is available.');
    const r = rec({ groups, failed: ['customer'] });
    expect(liveMessage(buildOptionGroups([], r, 'sales'), r, 'sales'))
      .toBe('3 results: 2 vehicles, 1 job. Some records could not be searched. Retry is available.');
  });

  it('page-only queries settle immediately', () => {
    const idle = rec({ status: 'idle', settledQuery: '' });
    expect(liveMessage(buildOptionGroups(PAGES, idle, 'z'), idle, 'z')).toBe('No matching pages.');
    expect(liveMessage([], idle, '')).toBe('');
  });
});
