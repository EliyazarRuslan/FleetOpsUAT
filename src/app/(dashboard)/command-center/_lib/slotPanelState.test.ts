import { describe, it, expect } from 'vitest';
import { slotPanelState, type SlotPanelStateInput } from './slotPanelState';

const base: SlotPanelStateInput = {
  hasDetail: true,
  isLoading: false,
  isError: false,
  jobCount: 0,
  ghostCount: 0,
  adding: false,
};

describe('slotPanelState', () => {
  it('shows the skeleton only before the first fetch lands', () => {
    expect(slotPanelState({ ...base, hasDetail: false, isLoading: true })).toBe('loading');
    expect(slotPanelState({ ...base, isLoading: true, jobCount: 2 })).toBe('table');
  });
  it('shows the error state only when there is no board to fall back on', () => {
    expect(slotPanelState({ ...base, hasDetail: false, isError: true })).toBe('error');
    expect(slotPanelState({ ...base, isError: true, jobCount: 1 })).toBe('table');
  });
  it('is empty with no jobs, no ghosts and no inline add row', () => {
    expect(slotPanelState(base)).toBe('empty');
    expect(slotPanelState({ ...base, ghostCount: 1 })).toBe('table');
    expect(slotPanelState({ ...base, adding: true })).toBe('table');
  });
  it('prefers loading over error when both flags are set without data', () => {
    expect(slotPanelState({ ...base, hasDetail: false, isLoading: true, isError: true })).toBe('loading');
  });
});
