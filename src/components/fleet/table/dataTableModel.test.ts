import { describe, expect, it } from 'vitest';
import { hideableColumns, nextSort, parseSort, shownColumns, toggleKey } from './dataTableModel';

const cols = [{ key: 'plate', label: 'Vehicle' }, { key: 'model', label: 'Model' }, { key: 'cce', label: 'CCE' }];

describe('nextSort', () => {
  it('starts a new column ascending and flips the active one', () => {
    expect(nextSort({ key: '', dir: 'asc' }, 'model')).toEqual({ key: 'model', dir: 'asc' });
    expect(nextSort({ key: 'model', dir: 'asc' }, 'model')).toEqual({ key: 'model', dir: 'desc' });
    expect(nextSort({ key: 'model', dir: 'desc' }, 'model')).toEqual({ key: 'model', dir: 'asc' });
  });
});

describe('parseSort', () => {
  it('reads ?sort= / ?dir=, defaulting to ascending', () => {
    expect(parseSort('model', 'desc')).toEqual({ key: 'model', dir: 'desc' });
    expect(parseSort('model', 'sideways')).toEqual({ key: 'model', dir: 'asc' });
    expect(parseSort(null, null)).toEqual({ key: '', dir: 'asc' });
  });
  it('drops a sort key the table does not offer', () => {
    expect(parseSort('nope', 'asc', ['model'])).toEqual({ key: '', dir: 'asc' });
  });
});

describe('column visibility', () => {
  it('never hides the first (identifier) column', () => {
    expect(hideableColumns(cols).map((c) => c.key)).toEqual(['model', 'cce']);
    expect(shownColumns(cols, new Set(['plate', 'cce'])).map((c) => c.key)).toEqual(['plate', 'model']);
  });
  it('toggles a key without mutating the set', () => {
    const before = new Set(['model']);
    expect([...toggleKey(before, 'cce')]).toEqual(['model', 'cce']);
    expect([...toggleKey(before, 'model')]).toEqual([]);
    expect([...before]).toEqual(['model']);
  });
});
