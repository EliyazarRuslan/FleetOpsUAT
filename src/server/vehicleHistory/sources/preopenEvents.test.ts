import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  hasSchema: vi.fn(),
  results: [] as unknown[][],
  calls: [] as { sql: string; inputs: Record<string, unknown> }[],
}));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: m.hasSchema }));
vi.mock('@/lib/db', () => {
  const pool = {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const r = {
        input(n: string, _t: unknown, v: unknown) { inputs[n] = v; return r; },
        query: async (q: string) => { m.calls.push({ sql: q, inputs }); return { recordset: m.results.shift() ?? [] }; },
      };
      return r;
    },
  };
  return { getReadPool: async () => pool, sql: { NVarChar: () => 'NVarChar', DateTime2: 'DateTime2' } };
});

import { getReadPool } from '@/lib/db';
import {
  fetchPreopenEvents, preopenEventStats, preopenHistoryOn, preopenTimelineEvent, type PreopenHistoryRow,
} from './preopenEvents';

const range = { from: new Date('2026-10-01T00:00:00Z'), to: new Date('2026-11-01T00:00:00Z') };
const ROW = (over: Partial<PreopenHistoryRow> = {}): PreopenHistoryRow => ({
  event_id: '7', check_id: 'chk-1', ref: 'POC-2026-00012', kind: 'QC_PASS', from_value: 'READY_FOR_QC',
  to_value: 'QC_PASSED', note: 'Lim Wei', actor_name: 'Lim Wei', at: new Date('2026-10-05T01:00:00Z'), ...over,
});

beforeEach(() => {
  m.calls.length = 0;
  m.results = [];
  m.hasSchema.mockReset();
  m.hasSchema.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());

describe('preopenHistoryOn', () => {
  it('flag off: false without probing the schema', async () => {
    expect(await preopenHistoryOn(await getReadPool())).toBe(false);
    expect(m.hasSchema).not.toHaveBeenCalled();
    expect(m.calls).toHaveLength(0);
  });

  it('flag on: follows the schema probe', async () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    expect(await preopenHistoryOn(await getReadPool())).toBe(true);
    m.hasSchema.mockResolvedValue(false);
    expect(await preopenHistoryOn(await getReadPool())).toBe(false);
  });
});

describe('fetchPreopenEvents', () => {
  it('binds the normalised plate and the window, caps rows, keeps only timeline kinds', async () => {
    m.results = [[ROW()]];
    const events = await fetchPreopenEvents(await getReadPool(), 'snb 4821k', range);
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0].inputs).toEqual({ plate: 'SNB4821K', from: range.from, to: range.to });
    expect(m.calls[0].sql).toContain('SELECT TOP (2000)');
    expect(m.calls[0].sql).toContain("e.kind IN ('CREATED', 'QC_PASS', 'QC_FAIL', 'OVERRIDE', 'CONSUMED', 'LAPSED')");
    expect(m.calls[0].sql).toContain('e.vehicle_number = @plate AND');
    expect(m.calls[0].sql).toContain('LEFT JOIN users u ON u.id = e.actor_user_id');
    expect(m.calls[0].sql).toContain('LEFT JOIN mobile_users mu ON mu.id = e.actor_mobile_user_id');
    expect(m.calls[0].sql).toContain('LEFT JOIN fc_preopen_checks c ON c.id = e.check_id');
    expect(events).toHaveLength(1);
  });

  it('drops undated rows', async () => {
    m.results = [[ROW({ at: null })]];
    expect(await fetchPreopenEvents(await getReadPool(), 'SNB4821K', range)).toEqual([]);
  });
});

describe('preopenEventStats', () => {
  it('counts the same kinds for the plate', async () => {
    m.results = [[{ total: 5, earliest: new Date('2026-09-01T00:00:00Z') }]];
    expect(await preopenEventStats(await getReadPool(), 'snb 4821k')).toEqual({ total: 5, earliest: new Date('2026-09-01T00:00:00Z') });
    expect(m.calls[0].inputs).toEqual({ plate: 'SNB4821K' });
    expect(m.calls[0].sql).toContain("kind IN ('CREATED', 'QC_PASS', 'QC_FAIL', 'OVERRIDE', 'CONSUMED', 'LAPSED')");
    expect(m.calls[0].sql).toContain('vehicle_number = @plate');
  });

  it('an empty result reads as zero', async () => {
    m.results = [[]];
    expect(await preopenEventStats(await getReadPool(), 'SNB4821K')).toEqual({ total: 0, earliest: null });
  });
});

describe('preopenTimelineEvent', () => {
  it('maps a QC pass to a condition row linked to the check', () => {
    expect(preopenTimelineEvent(ROW(), 'SNB4821K')).toEqual({
      id: 'preopen:chk-1:7',
      at: '2026-10-05T01:00:00.000Z',
      type: 'condition',
      title: 'Pre-open QC passed',
      actor: 'Lim Wei',
      detail: 'Ready for Delivery · signed Lim Wei',
      link: '/pre-open?check=chk-1',
      meta: { 'Pre-open ref': 'POC-2026-00012' },
    });
  });

  it.each([
    [{ kind: 'CREATED', from_value: null, to_value: 'POC-2026-00012', note: null }, 'Pre-open check submitted', undefined],
    [{ kind: 'QC_FAIL', to_value: 'QC_FAILED', note: 'Tyre still bald' }, 'Pre-open QC failed', 'Tyre still bald'],
    [{ kind: 'OVERRIDE', from_value: 'IN_PREP', to_value: 'Rental check-out · event 4 · SNB4821K', note: 'Customer waiting (by m@x)' },
      'Pre-open check overridden', 'Rental check-out · event 4 · SNB4821K · Customer waiting (by m@x)'],
    [{ kind: 'CONSUMED', from_value: 'QC_PASSED', to_value: 'CONSUMED', note: 'RENTAL_CHECK_OUT · event:12' },
      'Pre-open sign-off used', 'RENTAL_CHECK_OUT · event:12'],
    [{ kind: 'LAPSED', from_value: 'QC_PASSED', to_value: 'LAPSED', note: 'event:13' }, 'Pre-open sign-off lapsed', 'event:13'],
  ] as const)('%j', (over, title, detail) => {
    const e = preopenTimelineEvent(ROW(over), 'SNB4821K');
    expect(e).toMatchObject({ title, type: 'condition', link: '/pre-open?check=chk-1' });
    expect(e?.detail).toBe(detail);
  });

  it('a plate-only event (no check) keys on the plate and has no link', () => {
    const e = preopenTimelineEvent(ROW({ kind: 'OVERRIDE', check_id: null, ref: null, from_value: 'MISSING', to_value: 'Add job', note: 'x' }), 'SNB4821K');
    expect(e?.id).toBe('preopen:SNB4821K:7');
    expect(e?.link).toBeUndefined();
    expect(e?.meta).toBeUndefined();
  });

  it('drops an undated row', () => {
    expect(preopenTimelineEvent(ROW({ at: null }), 'SNB4821K')).toBeNull();
  });
});
