import { describe, expect, it } from 'vitest';
import { isEmptyCell, isUniformColumn, paginate, visibleColumns } from './columns';

describe('isEmptyCell', () => {
  it.each([[null, true], [undefined, true], ['', true], ['  ', true], ['—', true], ['-', true], [0, false], ['x', false]])(
    '%s → %s',
    (value, expected) => expect(isEmptyCell(value)).toBe(expected),
  );
});

const rows = [
  { plate: 'SNC1', remarks: '', quote: null, category: 'Breakdown' },
  { plate: 'SNC2', remarks: '—', quote: 120, category: 'Breakdown' },
];

describe('visibleColumns', () => {
  const cols = [
    { key: 'plate', value: (r: (typeof rows)[number]) => r.plate },
    { key: 'remarks', value: (r: (typeof rows)[number]) => r.remarks, hideWhenEmpty: true },
    { key: 'quote', value: (r: (typeof rows)[number]) => r.quote, hideWhenEmpty: true },
    { key: 'category', value: (r: (typeof rows)[number]) => r.category, hideWhenUniform: true },
  ];

  it('drops opted-in columns that are empty for every row', () => {
    expect(visibleColumns(cols, rows).map((c) => c.key)).toEqual(['plate', 'quote']);
  });

  it('keeps every column when there are no rows (header stays stable)', () => {
    expect(visibleColumns(cols, []).map((c) => c.key)).toEqual(['plate', 'remarks', 'quote', 'category']);
  });

  it('shows a uniform column again as soon as values differ', () => {
    const mixed = [...rows, { plate: 'SNC3', remarks: '', quote: null, category: 'Recovery' }];
    expect(visibleColumns(cols, mixed).map((c) => c.key)).toContain('category');
  });
});

describe('isUniformColumn', () => {
  it('needs at least two rows to call a column uniform', () => {
    expect(isUniformColumn([{ a: 1 }], (r) => r.a)).toBe(false);
    expect(isUniformColumn([{ a: 1 }, { a: 1 }], (r) => r.a)).toBe(true);
  });
});

describe('paginate', () => {
  const items = Array.from({ length: 120 }, (_, i) => i);
  it('slices one page and reports the page count', () => {
    expect(paginate(items, 2, 50)).toEqual({ page: 2, pageCount: 3, rows: items.slice(50, 100) });
  });
  it('clamps an out-of-range page after the list shrinks', () => {
    expect(paginate(items.slice(0, 10), 3, 50)).toEqual({ page: 1, pageCount: 1, rows: items.slice(0, 10) });
  });
});
