import { describe, expect, it } from 'vitest';
import {
  allowedColumnKeys, clampWidth, reconcileView, resolveColumns, snapshotDiff,
} from './reconcile';
import { withColumnMoved, withColumnVisible, withColumnWidth, withVisibility } from './edits';
import { ABS_MAX_WIDTH, ABS_MIN_WIDTH } from './schema';
import { LOADED_ALL, LOADED_NONE, LOADING, TEST_CONFIG as CFG, namedView } from '@/test/tableViewsFixtures';

const ALL = allowedColumnKeys(CFG, LOADED_ALL);
const keys = (cols: Array<{ key: string }>) => cols.map((c) => c.key);

describe('reconcileView: schema evolution', () => {
  it('Standard = config order, default visibility, no widths, default sort and filters', () => {
    const { state, notices } = reconcileView(null, CFG, { allowedKeys: ALL });
    expect(keys(state.columns)).toEqual(['vehicle', 'customer', 'model', 'cost', 'notes', 'actions']);
    expect(state.columns.find((c) => c.key === 'notes')?.visible).toBe(false);
    expect(state.columns.every((c) => c.width === undefined)).toBe(true);
    expect(state.sort).toBeNull();
    expect(state.filters).toEqual({ type: '', pic: '' });
    expect(notices).toEqual([]);
  });

  it('drops removed columns with a notice and keeps the saved order', () => {
    const view = namedView({ columns: [{ key: 'gone', visible: true }, { key: 'model', visible: true }, { key: 'customer', visible: true }] });
    const { state, notices } = reconcileView(view, CFG, { allowedKeys: ALL });
    expect(keys(state.columns)).not.toContain('gone');
    expect(notices).toContain('1 saved column no longer exists and was removed.');
    expect(keys(state.columns).indexOf('model')).toBeLessThan(keys(state.columns).indexOf('customer'));
  });

  it('inserts new columns after their definition neighbour, honouring defaultVisible', () => {
    const view = namedView({ columns: [{ key: 'model', visible: true }, { key: 'vehicle', visible: true }, { key: 'customer', visible: true }] });
    const { state } = reconcileView(view, CFG, { allowedKeys: ALL });
    // vehicle is pinned first; cost follows model (its config predecessor); notes follows cost, hidden.
    expect(keys(state.columns)).toEqual(['vehicle', 'model', 'cost', 'notes', 'customer', 'actions']);
    expect(state.columns.find((c) => c.key === 'notes')?.visible).toBe(false);
  });

  it('collapses duplicate keys and forces pinned columns to the ends and visible', () => {
    const view = namedView({ columns: [
      { key: 'actions', visible: false }, { key: 'model', visible: true }, { key: 'model', visible: false }, { key: 'vehicle', visible: false },
    ] });
    const { state } = reconcileView(view, CFG, { allowedKeys: ALL });
    expect(state.columns[0]).toEqual({ key: 'vehicle', visible: true });
    expect(state.columns.at(-1)).toEqual({ key: 'actions', visible: true });
    expect(state.columns.filter((c) => c.key === 'model')).toEqual([{ key: 'model', visible: true }]);
  });

  it('restores default visibility when no data column would be visible', () => {
    const view = namedView({ columns: CFG.columns.map((c) => ({ key: c.key, visible: false })) });
    const { state } = reconcileView(view, CFG, { allowedKeys: ALL });
    expect(state.columns.filter((c) => c.visible).map((c) => c.key)).toEqual(['vehicle', 'customer', 'model', 'cost', 'actions']);
  });

  it('is idempotent', () => {
    const once = reconcileView(namedView(), CFG, { allowedKeys: ALL }).state;
    const twice = reconcileView({ ...once }, CFG, { allowedKeys: ALL });
    expect(twice.state).toEqual(once);
    expect(twice.notices).toEqual([]);
  });

  it('falls back to the default sort when the saved sort column is unknown or unsortable', () => {
    for (const sort of [{ key: 'gone', dir: 'asc' as const }, { key: 'notes', dir: 'asc' as const }]) {
      const { state, notices } = reconcileView(namedView({ sort }), CFG, { allowedKeys: ALL });
      expect(state.sort).toBeNull();
      expect(notices).toContain('The saved sort is no longer available; the default order is used.');
    }
  });

  it('validates declared filters, drops invalid ones with a notice, ignores undeclared keys', () => {
    const long = 'A'.repeat(101);
    const view = namedView({ filters: { type: 'XX', pic: long, secret: 'x' } });
    const { state, notices } = reconcileView(view, CFG, { allowedKeys: ALL });
    expect(state.filters).toEqual({ type: '', pic: '' });
    expect(notices).toEqual(['Filter "XX" is no longer available and was removed.', `Filter "${long}" is no longer available and was removed.`]);
    const ok = reconcileView(namedView({ filters: { pic: ' Bob ' } }), CFG, { allowedKeys: ALL });
    expect(ok.state.filters.pic).toBe('Bob');
  });
});

describe('reconcileView: permission filtering on restore', () => {
  const gated = namedView({ columns: [{ key: 'cost', visible: true, width: 150 }, { key: 'model', visible: true }], sort: { key: 'cost', dir: 'asc' } });

  it('never restores a column the user may not see, and does not name it', () => {
    const allowed = allowedColumnKeys(CFG, LOADED_NONE);
    const { state, notices } = reconcileView(gated, CFG, { allowedKeys: allowed });
    expect(keys(state.columns)).not.toContain('cost');
    expect(notices.join(' ')).not.toMatch(/cost/i);
    expect(resolveColumns(state, CFG).map((c) => c.key)).not.toContain('cost');
  });

  it('fails closed while permissions are loading', () => {
    expect(allowedColumnKeys(CFG, LOADING).has('cost')).toBe(false);
    const { state } = reconcileView(gated, CFG, { allowedKeys: allowedColumnKeys(CFG, LOADING) });
    expect(keys(state.columns)).not.toContain('cost');
  });

  it('restores the column at its saved position once granted, without touching the saved view', () => {
    const before = JSON.stringify(gated);
    const { state } = reconcileView(gated, CFG, { allowedKeys: ALL });
    expect(keys(state.columns)).toEqual(['vehicle', 'customer', 'cost', 'notes', 'model', 'actions']);
    expect(state.columns.find((c) => c.key === 'cost')?.width).toBe(150);
    expect(JSON.stringify(gated)).toBe(before);
  });

  it('a sort by a forbidden column falls back to the default sort', () => {
    expect(reconcileView(gated, CFG, { allowedKeys: allowedColumnKeys(CFG, LOADED_NONE) }).state.sort).toBeNull();
  });

  it('only `requires` gates visibility (edit permissions are not read permissions)', () => {
    const canDo = (a: string) => a !== 'edit-customer';
    expect(allowedColumnKeys(CFG, { loaded: true, canView: true, canDo }).has('customer')).toBe(true);
  });
});

describe('width bounds', () => {
  const col = { defaultWidth: 200, minWidth: 100, maxWidth: 300 };
  it('clamps to the column min/max in integer px', () => {
    expect(clampWidth(50, col)).toBe(100);
    expect(clampWidth(999, col)).toBe(300);
    expect(clampWidth(150.6, col)).toBe(151);
  });
  it('falls back to the default for NaN, Infinity, negatives and non-numbers', () => {
    for (const bad of [NaN, Infinity, -5, 0, '120px', null]) expect(clampWidth(bad, col)).toBe(200);
  });
  it('never leaves the absolute bounds', () => {
    expect(clampWidth(1, { defaultWidth: 100, minWidth: 1 })).toBe(ABS_MIN_WIDTH);
    expect(clampWidth(5000, { defaultWidth: 100, maxWidth: 9999 })).toBe(ABS_MAX_WIDTH);
  });
  it('re-clamps a saved width to the column range on restore and drops widths equal to the default', () => {
    const view = namedView({ columns: [{ key: 'notes', visible: true, width: 900 }, { key: 'model', visible: true, width: 180 }] });
    const { state } = reconcileView(view, CFG, { allowedKeys: ALL });
    expect(state.columns.find((c) => c.key === 'notes')?.width).toBe(400);
    expect(state.columns.find((c) => c.key === 'model')).toEqual({ key: 'model', visible: true });
  });
  it('resolves effective widths and stable config indexes for visible columns', () => {
    const resolved = resolveColumns(reconcileView(namedView(), CFG, { allowedKeys: ALL }).state, CFG);
    expect(resolved.map((c) => [c.key, c.index, c.width])).toEqual([
      ['vehicle', 0, 160], ['model', 2, 300], ['cost', 3, 100], ['actions', 5, 56],
    ]);
    expect(resolved.find((c) => c.key === 'actions')?.resizable).toBe(false);
  });
});

describe('unsaved-change detection', () => {
  const baseline = reconcileView(namedView(), CFG, { allowedKeys: ALL }).state;

  it('a pristine view is clean', () => {
    expect(snapshotDiff(baseline, baseline, CFG)).toEqual([]);
  });

  it('reports each kind of edit and becomes clean again when reverted', () => {
    const hidden = withColumnVisible(baseline, CFG, 'model', false);
    expect(snapshotDiff(hidden, baseline, CFG)).toEqual(['columns']);
    expect(snapshotDiff(withColumnVisible(hidden, CFG, 'model', true), baseline, CFG)).toEqual([]);

    const moved = withColumnMoved(baseline, CFG, 'cost', 1);
    expect(snapshotDiff(moved, baseline, CFG)).toEqual(['order']);

    const wide = withColumnWidth(baseline, CFG, 'cost', 250);
    expect(snapshotDiff(wide, baseline, CFG)).toEqual(['widths']);
    expect(snapshotDiff(withColumnWidth(wide, CFG, 'cost', null), baseline, CFG)).toEqual([]);

    expect(snapshotDiff({ ...baseline, sort: { key: 'model', dir: 'asc' } }, baseline, CFG)).toEqual(['sort']);
    expect(snapshotDiff({ ...baseline, filters: { type: 'CV', pic: '' } }, baseline, CFG)).toEqual(['filters']);
  });

  it('treats an empty filter as unset and an explicit default width as no override', () => {
    expect(snapshotDiff({ ...baseline, filters: { type: 'PV' } }, { ...baseline, filters: { type: 'PV', pic: '' } }, CFG)).toEqual([]);
    const explicitDefault = { ...baseline, columns: baseline.columns.map((c) => (c.key === 'customer' ? { ...c, width: 200 } : c)) };
    expect(snapshotDiff(explicitDefault, baseline, CFG)).toEqual([]);
  });

  it('a legacy view that reconcile adjusted is not dirty against its own reconciled baseline', () => {
    const legacy = namedView({ columns: [{ key: 'model', visible: true }] });
    const reconciled = reconcileView(legacy, CFG, { allowedKeys: ALL });
    expect(reconciled.state.columns.length).toBeGreaterThan(legacy.columns.length);
    expect(snapshotDiff(reconciled.state, reconcileView(legacy, CFG, { allowedKeys: ALL }).state, CFG)).toEqual([]);
  });
});

describe('working-state edits', () => {
  const std = reconcileView(null, CFG, { allowedKeys: ALL }).state;
  it('refuses to hide pinned columns or the last visible data column', () => {
    expect(withColumnVisible(std, CFG, 'vehicle', false)).toBe(std);
    let s = std;
    for (const k of ['customer', 'model', 'cost']) s = withColumnVisible(s, CFG, k, false);
    expect(s.columns.find((c) => c.key === 'cost')?.visible).toBe(true);
  });
  it('moves only within the non-pinned block', () => {
    expect(keys(withColumnMoved(std, CFG, 'model', 0).columns)).toEqual(['vehicle', 'model', 'customer', 'cost', 'notes', 'actions']);
    expect(keys(withColumnMoved(std, CFG, 'customer', 99).columns)).toEqual(['vehicle', 'model', 'cost', 'notes', 'customer', 'actions']);
    expect(withColumnMoved(std, CFG, 'actions', 1)).toBe(std);
  });
  it('clamps widths, ignores non-resizable columns, and removes overrides equal to the default', () => {
    expect(withColumnWidth(std, CFG, 'notes', 2000).columns.find((c) => c.key === 'notes')?.width).toBe(400);
    expect(withColumnWidth(std, CFG, 'actions', 200)).toBe(std);
    expect(withColumnWidth(std, CFG, 'customer', 200)).toBe(std);
  });
  it('sets visibility for every hideable column at once', () => {
    const all = withVisibility(std, CFG, () => true);
    expect(all.columns.every((c) => c.visible)).toBe(true);
    expect(withVisibility(all, CFG, (c) => c.defaultVisible ?? true)).toEqual(std);
  });
});

describe('reconcileView: migrateFilters', () => {
  const MIGRATING = { ...CFG, migrateFilters: ({ old, ...rest }: Readonly<Record<string, string>>) => (old ? { ...rest, type: old } : rest) };
  it('rewrites a saved view\'s legacy filter before validating it', () => {
    const { state, notices } = reconcileView(namedView({ filters: { old: 'CV' } }), MIGRATING, { allowedKeys: allowedColumnKeys(MIGRATING, LOADED_ALL) });
    expect(state.filters.type).toBe('CV');
    expect(notices).toEqual([]);
  });
  it('never runs for the Standard layout', () => {
    const { state } = reconcileView(null, MIGRATING, { allowedKeys: allowedColumnKeys(MIGRATING, LOADED_ALL) });
    expect(state.filters.type).toBe('');
  });
});
