import { describe, expect, it } from 'vitest';
import { INITIAL_BREAKDOWN_STATE } from '@/components/mobile/breakdown/types';
import type { BreakdownCard } from '@/lib/mobile/types';
import { breakdownIdentity } from './breakdownIdentity';

const card = { vehicleNumber: 'SKA1', vehicleModel: 'Hilux', category: 'ACCIDENT', summary: 'Rear hit', location: 'AYE', customerPhone: '9123', jobRef: 'CRSR1' } as BreakdownCard;

describe('breakdownIdentity', () => {
  it('falls back to the card and follows check in → report → submitted', () => {
    const before = breakdownIdentity(INITIAL_BREAKDOWN_STATE, card, { checkedIn: false, locked: false });
    expect(before).toMatchObject({ plate: 'SKA1', jobType: 'Breakdown', task: 'Rear hit', phone: '9123' });
    expect(before.signal.label).toBe('Not started');
    expect(before.workflow.currentIndex).toBe(0);
    const working = breakdownIdentity(INITIAL_BREAKDOWN_STATE, card, { checkedIn: true, locked: false });
    expect(working.signal.label).toBe('In progress');
    const filed = breakdownIdentity(INITIAL_BREAKDOWN_STATE, card, { checkedIn: false, locked: true });
    expect(filed.signal.label).toBe('Submitted');
    expect(filed.workflow.complete).toBe(true);
  });

  it('the form jobType (prefilled from the card) decides Accident', () => {
    expect(breakdownIdentity({ ...INITIAL_BREAKDOWN_STATE, jobType: 'ACCIDENT' }, null, { checkedIn: true, locked: false }).jobType).toBe('Accident');
  });
});
