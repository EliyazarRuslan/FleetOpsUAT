import { describe, expect, it } from 'vitest';
import { dueBucket, formatDueDate, relativeDue } from './dueDate';

describe('relativeDue — LTA urgency wording', () => {
  it('says how overdue an item is', () => {
    expect(relativeDue(-2).label).toBe('Overdue 2 days');
    expect(relativeDue(-1).label).toBe('Overdue 1 day');
    expect(relativeDue(-2).tone).toBe('danger');
  });

  it('says when an item falls due', () => {
    expect(relativeDue(0).label).toBe('Due today');
    expect(relativeDue(1).label).toBe('Due tomorrow');
    expect(relativeDue(3).label).toBe('Due in 3 days');
    expect(relativeDue(3).tone).toBe('warning');
    expect(relativeDue(40).label).toBe('Due in 40 days');
    expect(relativeDue(40).tone).toBe('neutral');
  });

  it('never invents urgency for a missing date', () => {
    expect(relativeDue(null).label).toBe('No due date');
    expect(relativeDue(null).tone).toBe('neutral');
    expect(dueBucket(undefined)).toBe('unknown');
  });

  it('buckets overdue / soon / later', () => {
    expect(dueBucket(-1)).toBe('overdue');
    expect(dueBucket(0)).toBe('soon');
    expect(dueBucket(13)).toBe('soon');
    expect(dueBucket(14)).toBe('later');
  });
});

describe('formatDueDate', () => {
  it('formats a readable Singapore date', () => {
    expect(formatDueDate('2026-10-14T00:00:00+08:00')).toMatch(/14 Oct 2026/);
  });
  it('handles missing or invalid dates', () => {
    expect(formatDueDate(null)).toBe('No date');
    expect(formatDueDate('nope')).toBe('No date');
  });
});
