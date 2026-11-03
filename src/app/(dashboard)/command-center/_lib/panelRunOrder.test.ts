import { describe, expect, it } from 'vitest';
import type { DetailingJob } from './types';
import { panelReorderAvailability, panelRunOrderRows } from './panelRunOrder';
import { RUN_ORDER_BLOCKED, runOrderAvailability } from './slotReorderState';

const job = (id: string, laneRank?: number) => ({ id, laneRank }) as unknown as DetailingJob;
const base = { canReorder: true, sortActive: false, needsYouFilter: null, listFiltered: false };

describe('runOrderAvailability', () => {
  it('checks permission first, then the first active blocker', () => {
    expect(runOrderAvailability({ canReorder: true })).toEqual({ kind: 'enabled' });
    expect(runOrderAvailability({ canReorder: false, blockers: ['x'] })).toEqual({ kind: 'disabled', reason: RUN_ORDER_BLOCKED.permission });
    expect(runOrderAvailability({ canReorder: true, blockers: [false, null, '', 'first', 'second'] })).toEqual({ kind: 'disabled', reason: 'first' });
  });
});

describe('panelReorderAvailability', () => {
  it('Breakdown jobs pause on a sort, the Needs-you filter or a filtered board', () => {
    expect(panelReorderAvailability({ ...base, slotKey: 'BREAKDOWN' })).toEqual({ kind: 'enabled' });
    expect(panelReorderAvailability({ ...base, slotKey: 'BREAKDOWN', listFiltered: true })).toEqual({ kind: 'disabled', reason: RUN_ORDER_BLOCKED.filter });
    expect(panelReorderAvailability({ ...base, slotKey: 'BREAKDOWN', sortActive: true })).toEqual({ kind: 'disabled', reason: RUN_ORDER_BLOCKED.sort });
  });

  it('timed slots keep their subset-safe rule — a filtered board does not pause them', () => {
    expect(panelReorderAvailability({ ...base, slotKey: '0930', listFiltered: true })).toEqual({ kind: 'enabled' });
    expect(panelReorderAvailability({ ...base, slotKey: 'WAITLIST' })).toEqual({ kind: 'off' });
  });
});

describe('panelRunOrderRows', () => {
  it('ranks Breakdown jobs and leaves the timed slots in board order', () => {
    const jobs = [job('a'), job('b', 1)];
    expect(panelRunOrderRows('BREAKDOWN', jobs).map((j) => j.id)).toEqual(['b', 'a']);
    expect(panelRunOrderRows('0930', jobs)).toBe(jobs);
  });
});
