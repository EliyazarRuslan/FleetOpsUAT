import { describe, expect, it, vi } from 'vitest';
import { createLookupDraftStore } from './lookupDrafts';

const PLATE = { label: 'Vehicle plate', message: 'Pick a plate from the list' };

describe('createLookupDraftStore', () => {
  it('starts empty and lists reported drafts', () => {
    const store = createLookupDraftStore();
    expect(store.getSnapshot()).toEqual([]);
    store.report('plate', PLATE);
    expect(store.getSnapshot()).toEqual([PLATE]);
  });

  it('clears a draft with null and notifies subscribers only on change', () => {
    const store = createLookupDraftStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.report('plate', PLATE);
    store.report('plate', { ...PLATE });
    expect(listener).toHaveBeenCalledTimes(1);
    store.report('plate', null);
    store.report('plate', null);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot()).toEqual([]);
  });

  it('keeps the snapshot reference stable between changes', () => {
    const store = createLookupDraftStore();
    store.report('a', PLATE);
    expect(store.getSnapshot()).toBe(store.getSnapshot());
  });

  it('stops notifying after unsubscribe', () => {
    const store = createLookupDraftStore();
    const listener = vi.fn();
    const off = store.subscribe(listener);
    off();
    store.report('plate', PLATE);
    expect(listener).not.toHaveBeenCalled();
  });
});
