import { describe, expect, it } from 'vitest';
import { carriedBadge, taskRowClass } from './slotRow';
import type { DetailingJob } from './types';

const job = (patch: Partial<DetailingJob>) => ({ status: 'PENDING', taskStatus: null, ...patch }) as DetailingJob;

describe('carriedBadge', () => {
  it('is null for a job that was never carried', () => {
    expect(carriedBadge(job({ carriedCount: 0 }))).toBeNull();
  });
  it('counts the day and escalates to danger from the second carry', () => {
    expect(carriedBadge(job({ carriedCount: 1 }))).toMatchObject({ label: 'Carried · day 2', tone: 'warning' });
    expect(carriedBadge(job({ carriedCount: 2 }))?.tone).toBe('danger');
  });
});

describe('taskRowClass', () => {
  it('tints an expanded row without a task status', () => {
    expect(taskRowClass(job({}), true)).toContain('bg-[var(--status-warning-bg)]');
  });
});
