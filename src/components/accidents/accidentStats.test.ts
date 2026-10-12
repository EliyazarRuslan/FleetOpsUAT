import { describe, expect, it, vi } from 'vitest';
import { backlogStatItems, repairDoneStatItems, statStripItems } from './accidentStats';
import type { AccidentStats } from './types';

const stats: AccidentStats = {
  total: 10, overdue: 2, inWorkshop: 3, byClaimType: {}, byCce: {},
  bySection: { 'Active Backlog': 4, 'AETOS (PENDING FOR ARRANGEMENT)': 1, 'Repair Completed': 5 },
};

const handlers = () => ({ onSection: vi.fn(), onKpi: vi.fn(), onClear: vi.fn() });

describe('statStripItems', () => {
  it('makes every backlog tile clickable', () => {
    const items = statStripItems(backlogStatItems(stats), { section: '', kpi: '', ...handlers() });
    expect(items.every((i) => typeof i.onClick === 'function')).toBe(true);
  });

  it('every repair-done tile is clickable too, even at zero', () => {
    const items = statStripItems(repairDoneStatItems(stats), { section: '', kpi: '', ...handlers() });
    expect(items.every((i) => typeof i.onClick === 'function')).toBe(true);
  });

  it('a KPI tile toggles its filter and shows as selected', () => {
    const h = handlers();
    const items = statStripItems(backlogStatItems(stats), { section: '', kpi: 'overdue', ...h });
    const overdue = items.find((i) => i.label === 'Overdue')!;
    expect(overdue.selected).toBe(true);
    overdue.onClick?.();
    expect(h.onKpi).toHaveBeenCalledWith('overdue');
    items.find((i) => i.label === 'Total cases')!.onClick?.();
    expect(h.onClear).toHaveBeenCalled();
  });

  it('a section tile filters by its section', () => {
    const h = handlers();
    const items = statStripItems(backlogStatItems(stats), { section: 'Active Backlog', kpi: '', ...h });
    const active = items.find((i) => i.label === 'Active')!;
    expect(active.selected).toBe(true);
    active.onClick?.();
    expect(h.onSection).toHaveBeenCalledWith('Active Backlog');
  });
});
