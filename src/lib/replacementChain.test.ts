import { describe, it, expect } from 'vitest';
import {
  deriveReplacementInfo,
  replacementInfoRoots,
  coverLoadChipLabel,
  type CoverLoad,
} from './replacementChain';

describe('deriveReplacementInfo', () => {
  it('joins roots in order with the shared prefix', () => {
    expect(deriveReplacementInfo(['SGA1A', 'SGB2B'])).toBe('Replacement for SGA1A, SGB2B');
  });
  it('is null for no roots', () => {
    expect(deriveReplacementInfo([])).toBeNull();
  });
  it('uppercases and dedupes', () => {
    expect(deriveReplacementInfo(['sga1a', 'SGA1A', ' sgb2b '])).toBe('Replacement for SGA1A, SGB2B');
  });
});

describe('replacementInfoRoots', () => {
  it('parses a single root', () => {
    expect(replacementInfoRoots('Replacement for SGA1A')).toEqual(['SGA1A']);
  });
  it('parses a comma list', () => {
    expect(replacementInfoRoots('Replacement for SGA1A, SGB2B')).toEqual(['SGA1A', 'SGB2B']);
  });
  it('returns [] for anything else', () => {
    expect(replacementInfoRoots(null)).toEqual([]);
    expect(replacementInfoRoots('Short term')).toEqual([]);
  });
});

describe('coverLoadChipLabel', () => {
  const load = (n: number): CoverLoad => ({
    coveringVehicle: 'SGZ9Z',
    roots: Array.from({ length: n }, (_, i) => ({
      eventId: i + 1, rootVehicle: `R${i}`, assignedAt: null, days: null,
    })),
  });
  it('is null for zero or one root', () => {
    expect(coverLoadChipLabel(undefined)).toBeNull();
    expect(coverLoadChipLabel(load(1))).toBeNull();
  });
  it('reads "Covers N" from two roots', () => {
    expect(coverLoadChipLabel(load(3))).toBe('Covers 3');
  });
});
