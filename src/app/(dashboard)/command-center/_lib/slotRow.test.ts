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
  it('marks an expanded row with the gold tint and inset', () => {
    expect(taskRowClass(job({}), true)).toContain('bg-[var(--row-selected-bg)]');
    expect(taskRowClass(job({ taskStatus: 'TO_DO' }), true)).toContain('inset_3px_0_0_var(--color-primary)');
  });
});
