import { describe, expect, it } from 'vitest';
import {
  BACK_TO_BACK_ACTION_LABEL,
  BACK_TO_BACK_EMPTY_LIST,
  BACK_TO_BACK_NEEDS_SIGNAL,
  backToBackConfirmSentence,
} from './copy';

describe('Back-To-Back copy', () => {
  it('uses the exact action label (en dash) and empty-list message', () => {
    expect(BACK_TO_BACK_ACTION_LABEL).toBe('Replacement not available – Back-To-Back job');
    expect(BACK_TO_BACK_EMPTY_LIST).toBe('No vehicle available for Back-To-Back');
    expect(BACK_TO_BACK_NEEDS_SIGNAL).toBe('Back-To-Back needs signal');
  });

  it('builds the exact confirm sentence', () => {
    expect(backToBackConfirmSentence({
      customerVehicle: 'SNB1234A', actualVehicle: 'SKC9012C', plannedVehicle: 'SKA5678B', company: 'Acme Pte Ltd',
    })).toBe('You will hand over SNB1234A and collect SKC9012C. Replacement SKA5678B stays with Acme Pte Ltd until rescheduled.');
  });

  it('trims the values and falls back to "the customer" when the company is blank', () => {
    expect(backToBackConfirmSentence({
      customerVehicle: ' SNB1234A ', actualVehicle: 'SKC9012C ', plannedVehicle: ' SKA5678B', company: '  ',
    })).toBe('You will hand over SNB1234A and collect SKC9012C. Replacement SKA5678B stays with the customer until rescheduled.');
    expect(backToBackConfirmSentence({
      customerVehicle: 'R', actualVehicle: 'B', plannedVehicle: 'A', company: null,
    })).toContain('stays with the customer until rescheduled.');
  });
});
