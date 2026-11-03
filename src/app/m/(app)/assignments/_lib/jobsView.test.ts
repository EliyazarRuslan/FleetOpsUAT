import { describe, expect, it } from 'vitest';
import type { AssignmentCard, DetailingCard } from '@/lib/mobile/types';
import {
  JOBS_COPY,
  filterJobs,
  isActiveVisit,
  noMatchCopy,
  planJobs,
  scheduleKey,
} from './jobsView';
import { normaliseClockTime as normaliseTime } from '@/lib/mobile/format';
import { countActive, countDoneToday, summaryItems } from './jobsSummary';

const job = (id: string, over: Partial<DetailingCard> = {}): AssignmentCard =>
  ({
    type: 'DETAILING',
    category: 'DETAILING',
    id,
    dispatchId: `D-${id}`,
    timeSlot: 'AM',
    detailNo: null,
    jobRef: null,
    vehicleNumber: `SGL${id}`,
    detailDate: null,
    startTime: null,
    visitStarted: false,
    ...over,
  }) as AssignmentCard;

describe('normaliseTime / scheduleKey', () => {
  it('reads common time shapes', () => {
    expect(normaliseTime('9:30')).toBe('09:30');
    expect(normaliseTime('0930')).toBe('09:30');
    expect(normaliseTime('14.05')).toBe('14:05');
    expect(normaliseTime('2:15 pm')).toBe('14:15');
    expect(normaliseTime('12:00 am')).toBe('00:00');
    expect(normaliseTime('AM')).toBeNull();
    expect(normaliseTime('25:00')).toBeNull();
  });

  it('unknown schedules sort last', () => {
    expect(scheduleKey(job('1', { detailDate: '2026-10-13', startTime: '9:00' }))).toBe('2026-10-13T09:00');
    expect(scheduleKey(job('2'))).toBe('9999-12-31T99:99');
  });
});

describe('planJobs', () => {
  it('puts a started visit first as Continue, with no Next-up', () => {
    const cards = [
      job('A', { detailDate: '2026-10-13', startTime: '08:00' }),
      job('B', { detailDate: '2026-10-14', visitStarted: true }),
    ];
    const plan = planJobs(cards);
    expect(plan.continueVisit?.id).toBe('B');
    expect(plan.nextJob).toBeNull();
    expect(plan.rest.map((c) => c.id)).toEqual(['A']);
  });

  it('without an active visit, Next up is the earliest scheduled job', () => {
    const cards = [
      job('late', { detailDate: '2026-10-14', startTime: '08:00' }),
      job('unknown'),
      job('early', { detailDate: '2026-10-13', startTime: '15:00' }),
      job('earliest', { detailDate: '2026-10-13', startTime: '9:30' }),
    ];
    const plan = planJobs(cards);
    expect(plan.continueVisit).toBeNull();
    expect(plan.nextJob?.id).toBe('earliest');
    expect(plan.rest.map((c) => c.id)).toEqual(['early', 'late', 'unknown']);
  });

  it('ties keep the server order', () => {
    const plan = planJobs([job('x'), job('y'), job('z')]);
    expect([plan.nextJob?.id, ...plan.rest.map((c) => c.id)]).toEqual(['x', 'y', 'z']);
  });

  it('applies the Jobs-tab visibility rule (recovery-lane work stays on Recovery)', () => {
    const plan = planJobs([job('lane', { timeSlot: 'BREAKDOWN', visitStarted: true }), job('mine')]);
    expect(plan.continueVisit).toBeNull();
    expect(plan.nextJob?.id).toBe('mine');
    expect(plan.rest).toEqual([]);
  });

  it('only a pressed Start counts as an active visit', () => {
    expect(isActiveVisit(job('a', { visitStarted: true }))).toBe(true);
    expect(isActiveVisit(job('a', { visitStarted: null }))).toBe(false);
    expect(isActiveVisit(job('a', { visitStarted: false }))).toBe(false);
  });

  it('empty input → empty plan', () => {
    expect(planJobs([])).toEqual({ continueVisit: null, nextJob: null, rest: [] });
  });
});

describe('filterJobs', () => {
  const cards = [
    job('1', { vehicleNumber: 'SGL1234A', addressOfDetail: '10 Tuas Ave' }),
    job('2', { vehicleNumber: 'GBA77', assignedDetailNo: 'CRSVC00037-01' }),
  ];

  it('matches plate, job no. and address case-insensitively', () => {
    expect(filterJobs(cards, 'sgl12').map((c) => c.id)).toEqual(['1']);
    expect(filterJobs(cards, 'crsvc00037').map((c) => c.id)).toEqual(['2']);
    expect(filterJobs(cards, 'tuas').map((c) => c.id)).toEqual(['1']);
  });

  it('blank query returns everything', () => {
    expect(filterJobs(cards, '  ')).toHaveLength(2);
  });
});

describe('Jobs copy', () => {
  it('empty state uses the agreed reassurance line', () => {
    expect(JOBS_COPY.activeEmpty.title).toBe("You're up to date — no jobs assigned right now");
  });

  it('error and offline copy never claim the user is up to date', () => {
    for (const c of [JOBS_COPY.error, JOBS_COPY.offlineEmpty]) {
      expect(`${c.title} ${c.description}`.toLowerCase()).not.toMatch(/up to date|no jobs assigned/);
    }
    expect(JOBS_COPY.error.description).toMatch(/does not mean you have no jobs/);
  });

  it('no-match copy quotes the query', () => {
    expect(noMatchCopy(' SGL9 ').title).toBe('No jobs match “SGL9”');
  });
});

describe('jobs summary', () => {
  const now = Date.parse('2026-10-13T06:00:00Z');

  it('unknown counts are prompts, never placeholder numbers', () => {
    const items = summaryItems({
      active: null,
      doneToday: null,
      queue: { label: 'All sent', tone: 'success', detail: '' },
    });
    expect(items.map((i) => i.value)).toEqual(['', '']);
    expect(items[0].label).toBe('Checking jobs…');
    expect(items[1].label).toBe('Finished visits');
  });

  it('labels the completed period explicitly as today', () => {
    const items = summaryItems({ active: 3, doneToday: 1, queue: { label: '2 waiting to send', tone: 'warning', detail: '' } });
    expect(items[0]).toMatchObject({ value: '3', label: 'active jobs' });
    expect(items[1]).toMatchObject({ value: '1', label: 'finished today' });
    expect(items[2]).toMatchObject({ target: 'sync', value: '', label: '2 waiting to send' });
  });

  it('leaves the queue to the header pill unless something is waiting or failed', () => {
    const allSent = summaryItems({ active: 1, doneToday: 0, queue: { label: 'All sent', tone: 'success', detail: '' } });
    expect(allSent.map((i) => i.target)).toEqual(['active', 'completed']);
    const offline = summaryItems({ active: 1, doneToday: 0, queue: { label: 'Offline', tone: 'neutral', detail: '' } });
    expect(offline.map((i) => i.target)).toEqual(['active', 'completed']);
    const failed = summaryItems({ active: 1, doneToday: 0, queue: { label: '1 needs retry', tone: 'danger', detail: '' } });
    expect(failed.map((i) => i.target)).toEqual(['active', 'completed', 'sync']);
  });

  it('counts only visits finished today (Singapore day) and only once loaded', () => {
    expect(countDoneToday(undefined, now)).toBeNull();
    const done = [
      job('a', { completedAt: '2026-10-13T01:00:00Z' }),
      job('b', { completedAt: '2026-10-12T15:30:00Z' }), // 23:30 SGT on the 12th
      job('c', { completedAt: '2026-10-12T16:30:00Z' }), // 00:30 SGT on the 13th
      job('d'),
    ];
    expect(countDoneToday(done, now)).toBe(2);
  });

  it('active count uses the Jobs-tab visibility rule', () => {
    expect(countActive(undefined)).toBeNull();
    expect(countActive([job('a'), job('lane', { timeSlot: 'BREAKDOWN' })])).toBe(1);
  });
});
