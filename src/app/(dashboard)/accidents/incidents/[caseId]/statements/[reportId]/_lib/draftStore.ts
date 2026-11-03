/**
 * The office SAS draft as a tiny external store (read with useSyncExternalStore).
 * Holds the editable form, NRIC masks, revision and save status in memory only;
 * owns the debounced, serialised autosave. No React, no storage.
 */
import { fromServerForm, type DraftForm } from '@/lib/accidents/mobile/draft';
import { createAutosaveScheduler, type Timers } from './autosaveScheduler';
import { IDLE, type SaveStatus } from './editorModel';
import { saveDraftOnce, type DraftSnapshot, type SaveDeps } from './saveDraft';

export interface DraftState {
  seeded: boolean;
  snap: DraftSnapshot;
  save: SaveStatus;
}

export interface DraftStore {
  subscribe: (listener: () => void) => () => void;
  getState: () => DraftState;
  /** First load (or after a reload): take the server's masked form. Ignored once seeded. */
  seed: (dto: { form: Record<string, unknown>; revision: number }) => void;
  setSection: <K extends keyof DraftForm>(key: K, value: DraftForm[K]) => void;
  flush: () => Promise<boolean>;
  /** Drop a waiting debounce; true when one was waiting. */
  cancel: () => boolean;
  /** Run a revision-bumping request in line with the autosaves and take its revision. */
  inLine: (task: () => Promise<{ revision: number }>) => Promise<void>;
  /** Forget everything (reload): the next seed wins. */
  reset: () => void;
}

const EMPTY: DraftSnapshot = { form: { parties: {} }, masks: {}, revision: undefined, blocked: false };

export function createDraftStore(autosave: SaveDeps['autosave'], delayMs: number, timers?: Timers): DraftStore {
  let state: DraftState = { seeded: false, snap: EMPTY, save: IDLE };
  const listeners = new Set<() => void>();
  const set = (next: Partial<DraftState>) => {
    state = { ...state, ...next };
    for (const l of listeners) l();
  };
  const write = (next: Partial<DraftSnapshot>) => set({ snap: { ...state.snap, ...next } });
  const scheduler = createAutosaveScheduler(
    () => saveDraftOnce({ read: () => state.snap, write, report: (save) => set({ save }), autosave }),
    delayMs,
    timers,
  );

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getState: () => state,
    seed(dto) {
      if (state.seeded) return;
      const split = fromServerForm(dto.form);
      set({
        seeded: true,
        save: IDLE,
        snap: { form: { ...split.form, parties: split.form.parties ?? {} }, masks: split.masks, revision: dto.revision, blocked: false },
      });
    },
    setSection(key, value) {
      write({ form: { ...state.snap.form, [key]: value } });
      scheduler.schedule();
    },
    flush: scheduler.flush,
    cancel: scheduler.cancel,
    inLine: (task) => scheduler.enqueue(async () => write({ revision: (await task()).revision })),
    reset() {
      scheduler.cancel();
      set({ seeded: false, snap: EMPTY, save: IDLE });
    },
  };
}
