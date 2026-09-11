import { describe, expect, it } from 'vitest';
import { buildReplacementsUrl, resolvePoolStatus } from './replacementsUrl';

describe('buildReplacementsUrl', () => {
  it('accepts known statuses and ignores unknown URL values', () => {
    expect(resolvePoolStatus('Available')).toBe('Available');
    expect(resolvePoolStatus('not-a-status')).toBe('');
    expect(resolvePoolStatus(null)).toBe('');
  });
  it('omits defaults', () => {
    expect(buildReplacementsUrl({ tab: 'pool', q: '' })).toBe('/replacements');
    expect(buildReplacementsUrl({ tab: 'pool', q: '   ' })).toBe('/replacements');
  });
  it('preserves pool filters when switching tabs or searching', () => {
    expect(buildReplacementsUrl({ tab: 'standby', q: 'sg', status: 'Available', ready: true }))
      .toBe('/replacements?tab=standby&q=sg&status=Available&ready=1');
  });
  it('carries tab, trimmed q and assign', () => {
    expect(buildReplacementsUrl({ tab: 'loust', q: ' snj ' })).toBe('/replacements?tab=loust&q=snj');
    expect(buildReplacementsUrl({ tab: 'pool', q: 'SNJ3475A', assign: 'SPD845T' })).toBe('/replacements?q=SNJ3475A&assign=SPD845T');
  });
});
