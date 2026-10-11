import { describe, expect, it } from 'vitest';
import { REGISTER_SECTIONS } from '@/lib/accidentCases';
import { sectionLabel } from './accidentLabels';
import { backlogStatItems } from './accidentStats';
import { groupRows, hasSeveralGroups, nextSort, orderRows } from './accidentTableModel';
import type { AccidentRow } from './types';

function row(id: string, section: string | null): AccidentRow {
  return { id, section, vehicleNo: `SNC${id}`, isOverdue: false, daysInWs: null } as unknown as AccidentRow;
}

const withExtra = (r: AccidentRow, extra: Partial<AccidentRow>): AccidentRow => ({ ...r, ...extra });

describe('accident table model', () => {
  const order = REGISTER_SECTIONS.BACKLOG;

  it('orders by register section, then by the active sort, without mutating input', () => {
    const rows = [
      withExtra(row('3', 'In Workshop'), { daysInWs: 5 }),
      withExtra(row('1', null), { daysInWs: 9 }),
      withExtra(row('2', 'Active Backlog'), { daysInWs: 2 }),
    ];
    const sorted = orderRows(rows, { field: 'daysInWs', dir: 1 }, order);
    expect(sorted.map((r) => r.id)).toEqual(['2', '1', '3']);
    expect(rows.map((r) => r.id)).toEqual(['3', '1', '2']);
  });

  it('groups page rows with totals from the full result', () => {
    const all = [row('1', null), withExtra(row('2', null), { isOverdue: true }), row('3', 'In Workshop')];
    const groups = groupRows(all.slice(0, 1), all);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ key: 'Active Backlog', total: 2, overdue: 1 });
  });

  it('shows group bars only for more than one section', () => {
    expect(hasSeveralGroups([row('1', null), row('2', 'Active Backlog')])).toBe(false);
    expect(hasSeveralGroups([row('1', null), row('2', 'In Workshop')])).toBe(true);
    expect(hasSeveralGroups([])).toBe(false);
  });

  it('cycles sort asc → desc → off', () => {
    const asc = nextSort(null, 'cce');
    expect(asc).toEqual({ field: 'cce', dir: 1 });
    const desc = nextSort(asc, 'cce');
    expect(desc).toEqual({ field: 'cce', dir: -1 });
    expect(nextSort(desc, 'cce')).toBeNull();
  });
});

describe('accident labels and stats', () => {
  it('sentence-cases known sections and passes unknown values through', () => {
    expect(sectionLabel('REPAIR DONE PENDING FOR BILLING')).toBe('Repair done — pending billing');
    expect(sectionLabel('Something else')).toBe('Something else');
  });

  it('never shows an all-caps section key as a label', () => {
    for (const s of [...REGISTER_SECTIONS.BACKLOG, ...REGISTER_SECTIONS.REPAIR_DONE]) {
      const label = sectionLabel(s.key);
      expect(label.replace(/AETOS|CERTIS|MX|TP/g, '')).not.toMatch(/[A-Z]{3,}/);
    }
  });

  it('sums the pending-arrangement sections and keeps only overdue toned', () => {
    const items = backlogStatItems({
      total: 10,
      overdue: 2,
      inWorkshop: 3,
      byCce: {},
      byClaimType: {},
      bySection: { 'AETOS (PENDING FOR ARRANGEMENT)': 1, 'CERTIS (PENDING FOR ARRANGEMENT)': 2 },
    });
    expect(items.find((i) => i.label === 'Pending arrangement')?.value).toBe(3);
    expect(items.filter((i) => i.kind === 'metric' && i.tone).map((i) => i.label)).toEqual(['Overdue']);
  });
});
