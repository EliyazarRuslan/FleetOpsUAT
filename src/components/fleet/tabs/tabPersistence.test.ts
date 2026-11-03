import { describe, it, expect } from 'vitest';
import { canonicalFleetTab, resolveFleetTab, DEFAULT_FLEET_TAB } from './tabPersistence';

describe('resolveFleetTab', () => {
  it('prefers a valid ?tab= param over everything', () => {
    expect(resolveFleetTab('recalls', 'vep')).toBe('recalls');
  });

  it('falls back to the saved tab when there is no param', () => {
    expect(resolveFleetTab(null, 'cce-fleet-listing')).toBe('cce-fleet-listing');
  });

  it('ignores an invalid ?tab= param and uses the saved tab', () => {
    expect(resolveFleetTab('not-a-tab', 'obu')).toBe('obu');
  });

  it('ignores an invalid saved tab and uses the default', () => {
    expect(resolveFleetTab(null, 'stale-removed-tab')).toBe(DEFAULT_FLEET_TAB);
  });

  it('returns the default when nothing is provided', () => {
    expect(resolveFleetTab(null, null)).toBe(DEFAULT_FLEET_TAB);
  });
});

describe('the merged Active fleet listing tab', () => {
  it('opens CCE fleet listing from an old ?tab=fleet-listing link', () => {
    expect(resolveFleetTab('fleet-listing', null)).toBe('cce-fleet-listing');
  });
  it('restores a saved fleet-listing tab as CCE fleet listing', () => {
    expect(resolveFleetTab(null, 'fleet-listing')).toBe('cce-fleet-listing');
  });
  it('is no longer a tab of its own', () => {
    expect(canonicalFleetTab('fleet-listing')).toBe('cce-fleet-listing');
    expect(canonicalFleetTab('obu')).toBe('obu');
    expect(canonicalFleetTab('nope')).toBeNull();
  });
});
