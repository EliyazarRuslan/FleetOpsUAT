import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IncidentApiError } from '@/app/(dashboard)/accidents/_lib/incidentApi';
import { createDraftStore } from './draftStore';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const serverForm = { driver: { name: 'Tan', nricMasked: 'S****567D' }, origin: 'OFFICE' };

describe('createDraftStore', () => {
  it('seeds once from the masked server form', () => {
    const store = createDraftStore(vi.fn(), 800);
    store.seed({ form: serverForm, revision: 2 });
    store.seed({ form: {}, revision: 9 });
    const { snap, seeded } = store.getState();
    expect(seeded).toBe(true);
    expect(snap.form.driver).toEqual({ name: 'Tan' });
    expect(snap.masks.driver).toBe('S****567D');
    expect(snap.revision).toBe(2);
  });

  it('autosaves 800 ms after an edit with the expected revision, then tracks the new one', async () => {
    const autosave = vi.fn(async () => ({ revision: 3 }));
    const store = createDraftStore(autosave, 800);
    store.seed({ form: {}, revision: 2 });
    const listener = vi.fn();
    store.subscribe(listener);
    store.setSection('driver', { name: 'Lim', nric: 'S1234567D' });
    expect(listener).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(800);
    expect(autosave).toHaveBeenCalledWith(expect.objectContaining({ driver: { name: 'Lim', nric: 'S1234567D' } }), 2);
    const { snap, save } = store.getState();
    expect(save.state).toBe('saved');
    expect(snap.revision).toBe(3);
    expect(snap.form.driver).toEqual({ name: 'Lim' });
    expect(snap.masks.driver).toMatch(/^S\*+/);
  });

  it('takes the revision of an in-line upload so the next autosave does not conflict', async () => {
    const autosave = vi.fn(async () => ({ revision: 6 }));
    const store = createDraftStore(autosave, 800);
    store.seed({ form: {}, revision: 4 });
    await store.inLine(async () => ({ revision: 5 }));
    store.setSection('sketch', { circumstances: 'Rear-ended' });
    await store.flush();
    expect(autosave).toHaveBeenLastCalledWith(expect.anything(), 5);
  });

  it('stops after a conflict until reset and re-seeded', async () => {
    const autosave = vi.fn(async () => { throw new IncidentApiError(409, 'stale', 'CONFLICT'); });
    const store = createDraftStore(autosave, 800);
    store.seed({ form: {}, revision: 1 });
    store.setSection('accident', { location: 'AYE' });
    await expect(store.flush()).resolves.toBe(false);
    expect(store.getState().save.state).toBe('conflict');
    store.setSection('accident', { location: 'PIE' });
    await store.flush();
    expect(autosave).toHaveBeenCalledTimes(1);
    store.reset();
    expect(store.getState().seeded).toBe(false);
    store.seed({ form: {}, revision: 7 });
    expect(store.getState().snap.blocked).toBe(false);
  });

  it('unsubscribes', () => {
    const store = createDraftStore(vi.fn(), 800);
    const listener = vi.fn();
    const off = store.subscribe(listener);
    off();
    store.seed({ form: {}, revision: 1 });
    expect(listener).not.toHaveBeenCalled();
  });
});
