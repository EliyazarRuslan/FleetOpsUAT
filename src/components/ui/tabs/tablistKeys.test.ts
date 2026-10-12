import { describe, expect, it } from 'vitest';
import { tabKeyTarget } from './tablistKeys';

const ORDER = ['a', 'b', 'c'] as const;

describe('tabKeyTarget', () => {
  it('moves to the neighbouring tab on arrow keys, wrapping at the ends', () => {
    expect(tabKeyTarget(ORDER, 'a', 'ArrowRight')).toBe('b');
    expect(tabKeyTarget(ORDER, 'c', 'ArrowRight')).toBe('a');
    expect(tabKeyTarget(ORDER, 'a', 'ArrowLeft')).toBe('c');
  });
  it('jumps to the first and last tab on Home / End', () => {
    expect(tabKeyTarget(ORDER, 'b', 'Home')).toBe('a');
    expect(tabKeyTarget(ORDER, 'b', 'End')).toBe('c');
  });
  it('ignores every other key', () => {
    expect(tabKeyTarget(ORDER, 'b', 'Enter')).toBeNull();
    expect(tabKeyTarget(ORDER, 'b', 'a')).toBeNull();
  });
  it('returns null for an empty list', () => {
    expect(tabKeyTarget([], 'x', 'ArrowRight')).toBeNull();
  });
});
