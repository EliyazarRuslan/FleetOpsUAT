import { describe, expect, it } from 'vitest';
import {
  resolveFooterMode,
  submitLockedByOutstandingPairs,
  type FooterModeInput,
} from './submitFooterMode';

const base: FooterModeInput = {
  isCompleted: false,
  reopenStatus: null,
  scopeLocked: false,
  notStarted: false,
  submitError: '',
  startBlockedReason: null,
  manualStart: false,
  isReadyReturn: false,
  openRental: false,
  closeRental: false,
};

describe('resolveFooterMode', () => {
  it('completed job: pending approval beats reopen', () => {
    expect(resolveFooterMode({ ...base, isCompleted: true, reopenStatus: 'PENDING' })).toBe('completed-pending');
    expect(resolveFooterMode({ ...base, isCompleted: true })).toBe('completed-reopen');
    // Completed wins over every other flag.
    expect(
      resolveFooterMode({ ...base, isCompleted: true, scopeLocked: true, notStarted: true, isReadyReturn: true }),
    ).toBe('completed-reopen');
  });

  it('scope-locked beats the start gate and leg types', () => {
    expect(resolveFooterMode({ ...base, scopeLocked: true, notStarted: true, openRental: true })).toBe('scope-locked');
  });

  it('not started: auto-starting unless an error, a block or manualStart intervenes', () => {
    expect(resolveFooterMode({ ...base, notStarted: true })).toBe('auto-starting');
    expect(resolveFooterMode({ ...base, notStarted: true, submitError: 'x' })).toBe('not-started');
    expect(resolveFooterMode({ ...base, notStarted: true, startBlockedReason: 'wait' })).toBe('not-started');
    expect(resolveFooterMode({ ...base, notStarted: true, manualStart: true })).toBe('not-started');
    // Start gate beats the leg type.
    expect(resolveFooterMode({ ...base, notStarted: true, isReadyReturn: true })).toBe('auto-starting');
  });

  it('leg precedence: ready-return, then open-rental, then close-rental, else working', () => {
    expect(resolveFooterMode({ ...base, isReadyReturn: true, openRental: true })).toBe('ready-return');
    expect(resolveFooterMode({ ...base, openRental: true, closeRental: true })).toBe('open-rental');
    expect(resolveFooterMode({ ...base, closeRental: true })).toBe('close-rental');
    expect(resolveFooterMode(base)).toBe('working');
  });
});

describe('submitLockedByOutstandingPairs', () => {
  it('locks detailing while pairs are open; recovery visits stay unlocked', () => {
    expect(submitLockedByOutstandingPairs(true, false)).toBe(true);
    expect(submitLockedByOutstandingPairs(false, false)).toBe(false);
    expect(submitLockedByOutstandingPairs(true, true)).toBe(false);
    expect(submitLockedByOutstandingPairs(false, true)).toBe(false);
  });
});
