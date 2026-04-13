import { describe, it, expect } from 'vitest';
import { canTransition, getAllowedTransitions } from './transitions';

describe('canTransition', () => {
  it('allows AVAILABLE → REPLACEMENT_OUT', () => {
    expect(canTransition('AVAILABLE', 'REPLACEMENT_OUT')).toBe(true);
  });

  it('allows AVAILABLE → WORKSHOP', () => {
    expect(canTransition('AVAILABLE', 'WORKSHOP')).toBe(true);
  });

  it('allows WORKSHOP → PENDING_QC', () => {
    expect(canTransition('WORKSHOP', 'PENDING_QC')).toBe(true);
  });

  it('allows PENDING_QC → AVAILABLE', () => {
    expect(canTransition('PENDING_QC', 'AVAILABLE')).toBe(true);
  });

  it('allows BREAKDOWN → WORKSHOP', () => {
    expect(canTransition('BREAKDOWN', 'WORKSHOP')).toBe(true);
  });

  it('rejects AVAILABLE → PENDING_QC (must go through workshop)', () => {
    expect(canTransition('AVAILABLE', 'PENDING_QC')).toBe(false);
  });

  it('rejects WORKSHOP → REPLACEMENT_OUT', () => {
    expect(canTransition('WORKSHOP', 'REPLACEMENT_OUT')).toBe(false);
  });

  it('returns false for unknown status', () => {
    expect(canTransition('NONEXISTENT', 'AVAILABLE')).toBe(false);
  });
});

describe('getAllowedTransitions', () => {
  it('returns all transitions from AVAILABLE', () => {
    const allowed = getAllowedTransitions('AVAILABLE');
    expect(allowed).toContain('REPLACEMENT_OUT');
    expect(allowed).toContain('WORKSHOP');
    expect(allowed).toContain('BREAKDOWN');
    expect(allowed).not.toContain('PENDING_QC');
  });

  it('returns empty for unknown status', () => {
    expect(getAllowedTransitions('NONEXISTENT')).toEqual([]);
  });
});
