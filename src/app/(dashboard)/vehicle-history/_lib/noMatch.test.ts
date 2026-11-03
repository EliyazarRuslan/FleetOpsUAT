import { describe, expect, it } from 'vitest';
import { knownNoMatch } from './noMatch';

const cache = new Map<string, unknown[]>([['SG', [1]], ['SGX', []], ['AB', []]]);
const lookup = (q: string) => cache.get(q);

describe('knownNoMatch', () => {
  it('is true once a shorter typed prefix already returned nothing', () => {
    expect(knownNoMatch('SGX1', lookup)).toBe(true);
    expect(knownNoMatch('ABC', lookup)).toBe(true);
  });
  it('is true for the exact query with no matches', () => {
    expect(knownNoMatch('SGX', lookup)).toBe(true);
  });
  it('is false while a prefix still has matches or nothing is known', () => {
    expect(knownNoMatch('SG1', lookup)).toBe(false);
    expect(knownNoMatch('ZZZ', lookup)).toBe(false);
  });
  it('ignores queries below the minimum length', () => {
    expect(knownNoMatch('A', lookup)).toBe(false);
  });
});
