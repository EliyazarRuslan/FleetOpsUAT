import { describe, expect, it } from 'vitest';
import { showsOnAssignmentsTab } from './assignmentVisibility';
import type { AssignmentCard } from '@/lib/mobile/types';

const card = (over: Partial<AssignmentCard>): AssignmentCard =>
  ({ type: 'DETAILING', id: 'x', timeSlot: null, ...over }) as AssignmentCard;

describe('showsOnAssignmentsTab', () => {
  it('hides recovery-lane detailing jobs (BREAKDOWN slot)', () => {
    expect(showsOnAssignmentsTab(card({ timeSlot: 'BREAKDOWN' }))).toBe(false);
  });

  it('keeps regular detailing jobs', () => {
    expect(showsOnAssignmentsTab(card({ timeSlot: 'AM' }))).toBe(true);
    expect(showsOnAssignmentsTab(card({ timeSlot: null }))).toBe(true);
  });

  it('keeps non-detailing cards even on a BREAKDOWN slot', () => {
    expect(
      showsOnAssignmentsTab(card({ type: 'BREAKDOWN', timeSlot: 'BREAKDOWN' } as Partial<AssignmentCard>)),
    ).toBe(true);
  });
});
