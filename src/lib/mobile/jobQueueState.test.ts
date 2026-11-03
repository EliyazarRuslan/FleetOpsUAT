import { describe, expect, it } from 'vitest';
import type { QueuedItem } from '@/lib/offline/queue';
import { groupQueueByJob, jobQueueState } from './jobQueueState';
import { listState, staleNotice } from './listState';
import { formatCheckedAt } from './format';

const NOW = 1_800_000_000_000;

const item = (id: string, body: unknown, over: Partial<QueuedItem> = {}): QueuedItem => ({
  id,
  url: '/api/mobile/other',
  method: 'POST',
  body,
  kind: 'detailing-save',
  createdAt: NOW,
  ...over,
});

describe('groupQueueByJob / jobQueueState', () => {
  const items = [
    item('a', { dispatchId: 'D1' }),
    item('b', { fields: { jobId: 'J1' } }, { kind: 'mobile-photo', failed: true }),
    item('c', {}, { url: '/api/mobile/assignments/J2/start' }),
  ];
  const byJob = groupQueueByJob(items);

  it('buckets each write under every id it references', () => {
    expect(byJob.get('D1')?.map((i) => i.id)).toEqual(['a']);
    expect(byJob.get('J1')?.map((i) => i.id)).toEqual(['b']);
    expect(byJob.get('J2')?.map((i) => i.id)).toEqual(['c']);
  });

  it('a card known by id + dispatchId gets the worst state across both', () => {
    expect(jobQueueState(['J1', 'D1'], byJob, NOW)).toBe('needs-retry');
    expect(jobQueueState(['J9', 'D1'], byJob, NOW)).toBe('saved-on-phone');
  });

  it('null when nothing is queued for the job', () => {
    expect(jobQueueState(['nope', null, undefined], byJob, NOW)).toBeNull();
  });
});

describe('listState', () => {
  const base = { isLoading: false, isError: false, online: true, count: 0 };

  it('only says "empty" after a successful online check', () => {
    expect(listState(base)).toBe('empty');
    expect(listState({ ...base, isError: true })).toBe('error');
    expect(listState({ ...base, online: false })).toBe('offline-empty');
    expect(listState({ ...base, isLoading: true })).toBe('loading');
  });

  it('keeps showing cached rows with a stale notice', () => {
    expect(listState({ ...base, count: 2, isError: true })).toBe('list');
    expect(staleNotice({ ...base, count: 2, isError: true }, 'jobs')).toMatch(/Couldn't refresh/);
    expect(staleNotice({ ...base, count: 2, online: false }, 'jobs')).toMatch(/offline/);
    expect(staleNotice({ ...base, count: 2 }, 'jobs')).toBeNull();
  });
});

describe('formatCheckedAt', () => {
  it('empty when unknown, time today, date + time otherwise', () => {
    const now = Date.parse('2026-10-13T06:00:00Z'); // 14:00 SGT
    expect(formatCheckedAt(0, now)).toBe('');
    expect(formatCheckedAt(null, now)).toBe('');
    expect(formatCheckedAt(Date.parse('2026-10-13T02:42:00Z'), now)).toBe('Last checked 10:42');
    expect(formatCheckedAt(Date.parse('2026-10-12T02:42:00Z'), now)).toBe('Last checked 12 Oct, 10:42');
  });
});
