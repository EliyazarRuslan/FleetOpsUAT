import { describe, expect, it } from 'vitest';
import { foldJobs, type JobSource } from './jobsFold';
import type { Window } from './types';

const WINDOW: Window = { from: '2026-09-01', to: '2026-09-03', grain: 'day', cat: 'all', month: '2026-09' };
const TODAY = '2026-09-02';

function job(over: Partial<JobSource> & { id: string }): JobSource {
  return {
    ref: `DT-${over.id}`,
    slot: '0930',
    status: 'PENDING',
    createdAt: '2026-09-01',
    updatedAt: '2026-09-01',
    vehicle: 'GBA1234X',
    company: 'Goldbell',
    cce: 'Ben',
    crew: [],
    ...over,
  };
}

const bucket = (p: ReturnType<typeof foldJobs>, key: string) => p.buckets.find((b) => b.key === key)!;

describe('foldJobs', () => {
  it('classifies BREAKDOWN slot and CRSR refs as recovery', () => {
    const payload = foldJobs(
      [
        job({ id: '1', slot: 'BREAKDOWN', ref: 'DT-1' }),
        job({ id: '2', ref: 'CRSR0007' }),
        job({ id: '3', ref: 'DT-3' }),
      ],
      WINDOW,
      TODAY,
    );
    const day = bucket(payload, '2026-09-01');
    expect(day.created).toBe(3);
    expect(day.createdRecovery).toBe(2);
    expect(day.createdDetailing).toBe(1);
  });

  it('attributes completion to the cohort (created) bucket, not the completion date', () => {
    const payload = foldJobs(
      [job({ id: '1', status: 'COMPLETED', createdAt: '2026-09-01', updatedAt: '2026-09-03' })],
      WINDOW,
      TODAY,
    );
    expect(bucket(payload, '2026-09-01').created).toBe(1);
    expect(bucket(payload, '2026-09-01').completed).toBe(1);
    expect(bucket(payload, '2026-09-01').completionPct).toBe(100);
    expect(bucket(payload, '2026-09-03').completed).toBe(0);
    expect(bucket(payload, '2026-09-03').created).toBe(0);
  });

  it('completion % never exceeds 100 even when completions cluster on one day', () => {
    const payload = foldJobs(
      [
        job({ id: '1', status: 'COMPLETED', createdAt: '2026-09-01', updatedAt: '2026-09-02' }),
        job({ id: '2', status: 'COMPLETED', createdAt: '2026-09-01', updatedAt: '2026-09-02' }),
        job({ id: '3', status: 'COMPLETED', createdAt: '2026-09-02', updatedAt: '2026-09-02' }),
      ],
      WINDOW,
      TODAY,
    );
    expect(payload.buckets.every((b) => b.completionPct <= 100)).toBe(true);
    expect(bucket(payload, '2026-09-02')).toMatchObject({ created: 1, completed: 1, completionPct: 100 });
  });

  it('completion % is completed / (created − cancelled), 0 when the denominator is 0', () => {
    const payload = foldJobs(
      [
        job({ id: '1', status: 'COMPLETED', updatedAt: '2026-09-01' }),
        job({ id: '2', status: 'CANCELLED' }),
        job({ id: '3', status: 'FAILED' }),
        job({ id: '4', status: 'PENDING' }),
      ],
      WINDOW,
      TODAY,
    );
    const day = bucket(payload, '2026-09-01');
    expect(day.created).toBe(4);
    expect(day.cancelled).toBe(1);
    expect(day.failed).toBe(1);
    expect(day.open).toBe(1);
    expect(day.completionPct).toBeCloseTo(33.3, 1); // 1 / (4 − 1)
    expect(day.failedPct).toBeCloseTo(25, 1);
    expect(day.cancelledPct).toBeCloseTo(25, 1);
    expect(bucket(payload, '2026-09-02').completionPct).toBe(0);
  });

  it('emits every bucket key in the window even when empty', () => {
    const payload = foldJobs([], WINDOW, TODAY);
    expect(payload.buckets.map((b) => b.key)).toEqual(['2026-09-01', '2026-09-02', '2026-09-03']);
    expect(payload.buckets[0].label).toBe('1 Sep');
  });

  it('counts created jobs into the weekday × slot heat grid', () => {
    const payload = foldJobs(
      [
        job({ id: '1', createdAt: '2026-09-01', slot: '0930' }), // Tuesday
        job({ id: '2', createdAt: '2026-09-01', slot: 'WAITLIST' }),
        job({ id: '3', createdAt: '2026-09-02', slot: 'BREAKDOWN' }),
      ],
      WINDOW,
      TODAY,
    );
    expect(payload.slotHeat.rows).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(payload.slotHeat.cols).toEqual(['0930', '1130', '1330', 'Breakdown', 'Other']);
    expect(payload.slotHeat.matrix[1][0]).toBe(1); // Tue × 0930
    expect(payload.slotHeat.matrix[1][4]).toBe(1); // Tue × Other (WAITLIST)
    expect(payload.slotHeat.matrix[2][3]).toBe(1); // Wed × Breakdown
  });

  it('hero counts today and the whole open backlog, plus the previous month', () => {
    const payload = foldJobs(
      [
        job({ id: '1', createdAt: '2026-09-02' }),
        job({ id: '2', status: 'COMPLETED', createdAt: '2026-09-01', updatedAt: '2026-09-02' }),
        job({ id: '3', status: 'PENDING', createdAt: '2026-05-04', updatedAt: '2026-05-04' }), // outside window
      ],
      WINDOW,
      TODAY,
      [
        job({ id: 'p1', status: 'COMPLETED', createdAt: '2026-08-04', updatedAt: '2026-08-05' }),
        job({ id: 'p2', status: 'PENDING', createdAt: '2026-08-04', updatedAt: '2026-08-04' }),
      ],
    );
    expect(payload.hero.createdToday).toBe(1);
    expect(payload.hero.completedToday).toBe(1);
    expect(payload.hero.openBacklog).toBe(2); // job 1 and the out-of-window job 3
    expect(payload.hero.completionPctMtd).toBeCloseTo(50, 1); // 1 completed / 2 created in window
    expect(payload.hero.completionPctPrevMonth).toBeCloseTo(50, 1);
    expect(bucket(payload, '2026-09-01').created).toBe(1); // the May job never reaches a bucket
  });

  it('zeroes the today tiles when today is outside the window', () => {
    const payload = foldJobs(
      [job({ id: '1', createdAt: '2026-10-05', updatedAt: '2026-10-05' })],
      WINDOW,
      '2026-10-05',
    );
    expect(payload.hero.createdToday).toBe(0);
    expect(payload.hero.completedToday).toBe(0);
    expect(payload.hero.openBacklog).toBe(1);
  });

  it('cat=recovery drops detailing rows before folding', () => {
    const rows = [job({ id: '1', slot: 'BREAKDOWN' }), job({ id: '2' })];
    const payload = foldJobs(rows, { ...WINDOW, cat: 'recovery' }, TODAY);
    expect(bucket(payload, '2026-09-01').created).toBe(1);
    expect(payload.hero.openBacklog).toBe(1);
    expect(payload.jobsByBucket['2026-09-01']).toHaveLength(1);
  });

  it('lists job rows per bucket at day grain only, capped at 200', () => {
    const many = Array.from({ length: 250 }, (_, i) => job({ id: `j${i}` }));
    const day = foldJobs(many, WINDOW, TODAY);
    expect(day.jobsByBucket['2026-09-01']).toHaveLength(200);
    expect(day.jobsByBucket['2026-09-01'][0]).toMatchObject({
      id: 'j0', date: '2026-09-01', category: 'DETAILING', vehicle: 'GBA1234X',
    });
    const week = foldJobs(many, { ...WINDOW, grain: 'week' }, TODAY);
    expect(week.jobsByBucket).toEqual({});
  });
});
