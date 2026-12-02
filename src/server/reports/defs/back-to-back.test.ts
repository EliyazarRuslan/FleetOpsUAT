import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackToBackRecord } from '@/lib/backToBack/types';

const m = vi.hoisted(() => ({ list: vi.fn(), has: vi.fn() }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({ request: vi.fn() })) }));
vi.mock('@/server/backToBack/schema', () => ({ hasBackToBackTable: m.has }));
vi.mock('@/server/backToBack/ledger', () => ({
  BACK_TO_BACK_LIST_MAX_LIMIT: 1000,
  listBackToBack: m.list,
}));

import { BACK_TO_BACK_REPORTS, buildBackToBackSheets, daysPending } from './back-to-back';
import { getReport, reportCatalog } from '../index';

const NOW = Date.parse('2026-12-10T10:00:00+08:00');
const RANGE = { from: '2026-12-01', to: '2026-12-31' };

function row(over: Partial<BackToBackRecord>): BackToBackRecord {
  return {
    id: 1, sourceJobId: 'j1', sourcePairSeq: 1, bJobId: 'j2',
    customerVehicle: 'SAA1A', plannedVehicle: 'SBB2B', actualVehicle: 'SCC3C',
    customerCode: 'C1', company: 'Acme', reason: 'NOT_ON_SITE', reasonText: null, remark: null,
    photoUrl: null, gpsLat: null, gpsLng: null, createdByMobileUserId: 'u1', createdByName: 'Tan',
    createdAt: '2026-12-05T09:00:00.000+08:00', status: 'OPEN', closedHow: null, closedAt: null,
    closedBy: null, chainRootId: null, undoneAt: null, undoneBy: null, undoReason: null, ...over,
  };
}

describe('daysPending', () => {
  it('open: from created to now', () => expect(daysPending(row({}), null, NOW)).toBe(5));
  it('closed: from created to closed', () =>
    expect(daysPending(row({ status: 'CLOSED', closedAt: '2026-12-07T09:00:00.000+08:00' }), null, NOW)).toBe(2));
  it('chain: counts from the chain root', () =>
    expect(daysPending(row({ chainRootId: 9 }), '2026-12-01T09:00:00.000+08:00', NOW)).toBe(9));
});

describe('buildBackToBackSheets', () => {
  const rows = [
    row({ id: 3, company: 'Acme', reason: 'OTHER', reasonText: 'Gate shut', createdAt: '2026-12-08T09:00:00.000+08:00', chainRootId: 1 }),
    row({ id: 2, company: 'Beta', status: 'CLOSED', closedHow: 'SWAP', closedAt: '2026-12-06T09:00:00.000+08:00', createdAt: '2026-12-04T09:00:00.000+08:00', reason: 'CUSTOMER_REQUEST' }),
    row({ id: 1, company: 'Acme', createdAt: '2026-12-02T09:00:00.000+08:00', chainRootId: null, status: 'CLOSED', closedHow: 'CHAINED', closedAt: '2026-12-08T09:00:00.000+08:00' }),
  ];
  const sheets = buildBackToBackSheets(rows, new Map([[1, '2026-12-02T09:00:00.000+08:00']]), NOW);
  const by = (n: string) => sheets.find((s) => s.name === n)!;

  it('lists rows with labelled reason, status and days (chain from root)', () => {
    const list = by('Back-To-Back').rows;
    expect(list).toHaveLength(3);
    expect(list[0]).toMatchObject({ reason: 'Other: Gate shut', status: 'Pending reschedule', daysPending: 8, company: 'Acme' });
    expect(list[1]).toMatchObject({ status: 'Closed', daysPending: 2 });
    expect(list[2]).toMatchObject({ closedHow: 'Became the next Back-To-Back', daysPending: 6 });
  });

  it('groups by customer and reason', () => {
    expect(by('By Customer').rows).toEqual([
      { company: 'Acme', count: 2, open: 1, avgDays: 7, maxDays: 8 },
      { company: 'Beta', count: 1, open: 0, avgDays: 2, maxDays: 2 },
    ]);
    expect(by('By Reason').rows).toHaveLength(3);
  });

  it('pending sheet is open rows only', () => {
    const p = by('Replacements Pending').rows;
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ plannedVehicle: 'SBB2B', daysPending: 8 });
  });
});

describe('pending order and truncation', () => {
  it('sorts pending by effective start so a chained row with an old root comes first', () => {
    const rows = [
      row({ id: 7, plannedVehicle: 'NEWER', createdAt: '2026-12-03T09:00:00.000+08:00' }),
      row({ id: 8, plannedVehicle: 'CHAINED', createdAt: '2026-12-09T09:00:00.000+08:00', chainRootId: 2 }),
    ];
    const sheets = buildBackToBackSheets(rows, new Map([[2, '2026-11-20T09:00:00.000+08:00']]), NOW);
    const pending = sheets.find((s) => s.name === 'Replacements Pending')!.rows;
    expect(pending.map((r) => r.plannedVehicle)).toEqual(['CHAINED', 'NEWER']);
    expect(pending[0].daysPending).toBeGreaterThanOrEqual(pending[1].daysPending as number);
  });

  it('adds a truncation note on the list sheet when the cap is hit', async () => {
    m.has.mockResolvedValue(true);
    m.list.mockResolvedValueOnce(Array.from({ length: 1000 }, (_, i) => row({ id: i + 1 })));
    const { sheets } = await BACK_TO_BACK_REPORTS[0].build(RANGE);
    expect(sheets[0].note).toMatch(/Showing the first 1000 .* narrow the date range/);
  });
});

describe('back-to-back report', () => {
  beforeEach(() => { m.list.mockReset(); m.has.mockReset(); });
  afterEach(() => vi.useRealTimers());
  const def = BACK_TO_BACK_REPORTS[0];

  it('is registered in the manager group with a dashboard', () => {
    expect(getReport('back-to-back')?.group).toBe('manager');
    expect(reportCatalog().find((r) => r.key === 'back-to-back')?.hasDashboard).toBe(true);
  });

  it('returns empty sheets with a note when the table is missing, without querying', async () => {
    m.has.mockResolvedValue(false);
    const { sheets } = await def.build(RANGE);
    expect(sheets).toHaveLength(4);
    for (const s of sheets) { expect(s.rows).toEqual([]); expect(s.note).toMatch(/not set up/); }
    expect(m.list).not.toHaveBeenCalled();
  });

  it('fetches chain roots outside the range and viz references resolve', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    m.has.mockResolvedValue(true);
    m.list
      .mockResolvedValueOnce([row({ id: 5, chainRootId: 2, createdAt: '2026-12-08T09:00:00.000+08:00' })])
      .mockResolvedValueOnce([row({ id: 2, createdAt: '2026-11-28T09:00:00.000+08:00' })]);
    const { sheets } = await def.build(RANGE);
    expect(m.list).toHaveBeenNthCalledWith(1, expect.objectContaining({ from: '2026-12-01', to: '2026-12-31' }));
    expect(m.list).toHaveBeenNthCalledWith(2, expect.objectContaining({ ids: [2] }));
    expect(sheets[0].rows[0]).toMatchObject({ daysPending: 12 });
    const cols = new Map(sheets.map((s) => [s.name, new Set(s.columns.map((c) => c.key))]));
    for (const c of def.viz!.charts) {
      expect(cols.get(c.sheet)?.has(c.x)).toBe(true);
      for (const y of Array.isArray(c.y) ? c.y : [c.y]) expect(cols.get(c.sheet)?.has(y)).toBe(true);
    }
    for (const k of def.viz!.kpis ?? []) expect(cols.has(k.sheet)).toBe(true);
    expect(cols.has(def.viz!.tableSheet!)).toBe(true);
  });
});
