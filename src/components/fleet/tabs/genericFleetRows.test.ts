import { describe, expect, it } from 'vitest';
import { filterRows, shownColumns, sortRows } from './genericFleetRows';
import type { ColumnDef } from './genericFleetTypes';

const cols: ColumnDef[] = [
  { key: 'plate', label: 'Vehicle', kind: 'plate' },
  { key: 'model', label: 'Model' },
  { key: 'remarks', label: 'Remarks', editable: true },
];
const rows = [
  { plate: 'SNT2B', model: '', remarks: '' },
  { plate: 'SNT10A', model: '—', remarks: '' },
];

describe('generic fleet rows', () => {
  it('hides read-only columns that are empty everywhere but keeps editable ones', () => {
    expect(shownColumns(cols, rows).map((c) => c.key)).toEqual(['plate', 'remarks']);
  });

  it('filters across columns case-insensitively', () => {
    expect(filterRows(rows, cols, 'snt10')).toHaveLength(1);
    expect(filterRows(rows, cols, '  ')).toHaveLength(2);
  });

  it('sorts naturally and keeps blanks last', () => {
    const data = [{ n: '' }, { n: '10' }, { n: '2' }];
    expect(sortRows(data, 'n', 'asc').map((r) => r.n)).toEqual(['2', '10', '']);
    expect(sortRows(data, 'n', 'desc').map((r) => r.n)).toEqual(['10', '2', '']);
  });
});
