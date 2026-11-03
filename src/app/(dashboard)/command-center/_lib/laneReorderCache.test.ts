import { describe, expect, it } from 'vitest';
import type { DetailingJob, DetailingResponse } from './types';
import { applyLaneRanksToBoard, applyLaneRanksToWaitlist, reorderBody, targetHelpId, targetLabel } from './laneReorderCache';

const job = (id: string, laneRank: number | null = null) => ({ id, laneRank }) as unknown as DetailingJob;

const board = (): DetailingResponse => ({
  success: true,
  data: {
    date: '2026-10-13',
    slots: { '0930': [job('t1')], TEST_DRIVE: [job('a'), job('b', 1)] },
    summary: { total: 3, picCount: 0, completed: 0 },
    pics: [],
    returned: [{ ...job('r1'), timeSlot: null, completedBy: null, completedAt: null, readyReturnAt: null }],
  },
});

describe('applyLaneRanksToBoard', () => {
  it('ranks the listed jobs 1..n wherever they sit and leaves the rest untouched', () => {
    const before = board();
    const after = applyLaneRanksToBoard(before, ['a', 'b'])!;
    expect(after.data.slots.TEST_DRIVE.map((j) => [j.id, j.laneRank])).toEqual([['a', 1], ['b', 2]]);
    expect(after.data.slots['0930'][0]).toBe(before.data.slots['0930'][0]);
    expect(after.data.returned![0]).toBe(before.data.returned![0]);
    expect(before.data.slots.TEST_DRIVE[0].laneRank).toBeNull(); // never mutates the cache
  });

  it('re-ranks Ready to return rows too, and passes an empty cache through', () => {
    expect(applyLaneRanksToBoard(board(), ['r1'])!.data.returned![0].laneRank).toBe(1);
    expect(applyLaneRanksToBoard(undefined, ['a'])).toBeUndefined();
  });
});

describe('applyLaneRanksToWaitlist', () => {
  it('re-ranks the Wait List payload', () => {
    const data = { success: true, data: [{ id: 'w1' }, { id: 'w2' }] as never[] };
    expect(applyLaneRanksToWaitlist(data, ['w2', 'w1'])!.data.map((w) => w.laneRank)).toEqual([2, 1]);
  });
});

describe('reorder targets', () => {
  it('builds the slot and the section request bodies', () => {
    expect(reorderBody({ kind: 'slot', date: '2026-10-13', slot: '0930' }, ['a'], 'a')).toEqual({ date: '2026-10-13', slot: '0930', orderedIds: ['a'], movedId: 'a' });
    expect(reorderBody({ kind: 'section', date: '2026-10-13', section: 'WAITLIST' }, ['a'], 'a')).toEqual({ section: 'WAITLIST', date: '2026-10-13', orderedIds: ['a'], movedId: 'a' });
  });

  it('labels and help ids', () => {
    expect(targetLabel({ kind: 'slot', date: 'd', slot: '1130' })).toBe('11:30');
    expect(targetLabel({ kind: 'section', date: 'd', section: 'READY_RETURN' })).toBe('Ready to return');
    expect(targetHelpId({ kind: 'slot', date: 'd', slot: '0930' })).toBe('slot-reorder-help-0930');
    expect(targetHelpId({ kind: 'section', date: 'd', section: 'OPEN_RENTAL' })).toBe('section-reorder-help-OPEN_RENTAL');
  });
});

describe('non-board payloads under the detailing key', () => {
  // Regression 2026-10-13: Ready to return save failed with "Cannot read
  // properties of undefined (reading 'slots')" — the Early-starts list is
  // cached under ['detailing', 'early-starts', …] with no `slots`.
  const earlyStarts = { cutoff: '08:30', amount: 25, items: [] };

  it('leaves the Early-starts list untouched on a section save', () => {
    const out = applyLaneRanksToBoard(earlyStarts as never, ['a', 'b']);
    expect(out).toBe(earlyStarts);
  });

  it('leaves a success:false board response untouched', () => {
    const failed = { success: false, error: 'boom' };
    expect(applyLaneRanksToBoard(failed as never, ['a'])).toBe(failed);
  });

  it('leaves non-waitlist payloads untouched on the waitlist key', () => {
    const odd = { success: true, data: { rows: [] } };
    expect(applyLaneRanksToWaitlist(odd as never, ['a'])).toBe(odd);
  });
});
