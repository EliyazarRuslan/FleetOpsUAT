import { describe, expect, it } from 'vitest';
import { buildReplacementsUrl } from './replacementsUrl';

describe('buildReplacementsUrl', () => {
  it('omits defaults', () => {
    expect(buildReplacementsUrl({ tab: 'pool', q: '' })).toBe('/replacements');
    expect(buildReplacementsUrl({ tab: 'pool', q: '   ' })).toBe('/replacements');
  });
  it('carries tab, trimmed q and assign', () => {
    expect(buildReplacementsUrl({ tab: 'loust', q: ' snj ' })).toBe('/replacements?tab=loust&q=snj');
    expect(buildReplacementsUrl({ tab: 'pool', q: 'SNJ3475A', assign: 'SPD845T' })).toBe('/replacements?q=SNJ3475A&assign=SPD845T');
  });
});
