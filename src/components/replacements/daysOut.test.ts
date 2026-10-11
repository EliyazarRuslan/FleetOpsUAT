import { describe, expect, it } from 'vitest';
import { POOL_DAYS_OUT_ALERT_DAYS, isDaysOutOverdue, poolDaysOutClass } from './daysOut';

describe('pool days-out emphasis', () => {
  it('stays neutral up to and including the threshold', () => {
    expect(isDaysOutOverdue(POOL_DAYS_OUT_ALERT_DAYS)).toBe(false);
    expect(poolDaysOutClass(3)).not.toContain('danger');
  });
  it('turns red only past the threshold', () => {
    expect(isDaysOutOverdue(POOL_DAYS_OUT_ALERT_DAYS + 1)).toBe(true);
    expect(poolDaysOutClass(POOL_DAYS_OUT_ALERT_DAYS + 1)).toContain('danger');
  });
  it('treats a missing count as not overdue', () => {
    expect(isDaysOutOverdue(null)).toBe(false);
    expect(isDaysOutOverdue(undefined)).toBe(false);
  });
});
