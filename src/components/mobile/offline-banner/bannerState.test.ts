import { describe, expect, it } from 'vitest';
import { amberLabel, deriveBannerState } from './bannerState';

describe('deriveBannerState', () => {
  it('is hidden on the sync page regardless of queue state', () => {
    expect(
      deriveBannerState({ online: false, pending: 5, failed: 2, showSynced: false, onSyncPage: true }),
    ).toBe('hidden');
  });

  it('is amber when offline', () => {
    expect(
      deriveBannerState({ online: false, pending: 3, failed: 0, showSynced: false, onSyncPage: false }),
    ).toBe('amber');
  });

  it('is amber when online with active pending items', () => {
    expect(
      deriveBannerState({ online: true, pending: 3, failed: 0, showSynced: false, onSyncPage: false }),
    ).toBe('amber');
  });

  it('is amber when online with both failed and active pending items', () => {
    expect(
      deriveBannerState({ online: true, pending: 5, failed: 2, showSynced: false, onSyncPage: false }),
    ).toBe('amber');
  });

  it('is attention when online with only failed (set-aside) items', () => {
    expect(
      deriveBannerState({ online: true, pending: 2, failed: 2, showSynced: false, onSyncPage: false }),
    ).toBe('attention');
  });

  it('is synced during the post-flush flash', () => {
    expect(
      deriveBannerState({ online: true, pending: 0, failed: 0, showSynced: true, onSyncPage: false }),
    ).toBe('synced');
  });

  it('is hidden when there is nothing queued, failed, or flashing', () => {
    expect(
      deriveBannerState({ online: true, pending: 0, failed: 0, showSynced: false, onSyncPage: false }),
    ).toBe('hidden');
  });
});

describe('amberLabel', () => {
  it('labels the offline case with the queued count', () => {
    expect(amberLabel({ online: false, pending: 4, failed: 0 })).toBe(
      'Offline — 4 queued, will sync when back online',
    );
  });

  it('appends an attention suffix when offline with failed items', () => {
    expect(amberLabel({ online: false, pending: 4, failed: 1 })).toBe(
      'Offline — 4 queued, will sync when back online · 1 need attention',
    );
  });

  it('labels active syncing online with no failures', () => {
    expect(amberLabel({ online: true, pending: 3, failed: 0 })).toBe('Syncing 3 queued items…');
  });

  it('uses singular "item" for a single queued item while syncing', () => {
    expect(amberLabel({ online: true, pending: 1, failed: 0 })).toBe('Syncing 1 queued item…');
  });

  it('labels online with failed and active pending as queued + attention', () => {
    expect(amberLabel({ online: true, pending: 5, failed: 2 })).toBe('5 queued · 2 need attention');
  });
});
