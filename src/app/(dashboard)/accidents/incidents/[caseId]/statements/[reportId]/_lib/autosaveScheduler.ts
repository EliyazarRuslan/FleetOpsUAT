/**
 * Debounced, serialised autosave for the office SAS editor (spec 2026-10-23 §4).
 *
 * - `schedule()` (every edit) restarts an 800 ms timer.
 * - Saves never overlap: each one waits for the previous, so the revision a
 *   save sends is always the one the last save returned (no self-inflicted 409).
 * - A save queued but not yet started is shared — it reads the latest form
 *   when it starts, so a burst of edits costs one round trip.
 * - `enqueue(task)` runs other revision-bumping work (sketch upload) in the
 *   same line. `flush()` saves now when something is unsaved.
 * Framework-free; the timer functions are injectable for tests.
 */

export interface Timers {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
}

export interface AutosaveScheduler {
  /** An edit happened: (re)start the debounce. */
  schedule: () => void;
  /** Save now if anything is unsaved; resolves with that save's outcome (true = saved). */
  flush: () => Promise<boolean>;
  /** Drop a waiting debounce; true when one was waiting. */
  cancel: () => boolean;
  /** Run a task after every queued save (and before any later one). */
  enqueue: <T>(task: () => Promise<T>) => Promise<T>;
}

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** `save` must not throw: it reports its own failure and resolves false. */
export function createAutosaveScheduler(save: () => Promise<boolean>, delayMs: number, timers: Timers = realTimers): AutosaveScheduler {
  let timer: unknown = null;
  let chain: Promise<unknown> = Promise.resolve();
  let queued: Promise<boolean> | null = null;
  let dirty = false;
  let last = true;

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = chain.then(task, task);
    chain = next.catch(() => undefined);
    return next;
  }

  function cancel(): boolean {
    if (timer === null) return false;
    timers.clear(timer);
    timer = null;
    return true;
  }

  function fire(): Promise<boolean> {
    cancel();
    if (queued) return queued;
    const run = enqueue(async () => {
      queued = null;
      dirty = false;
      const ok = await save();
      if (!ok) dirty = true;
      last = ok;
      return ok;
    });
    queued = run;
    return run;
  }

  return {
    schedule() {
      dirty = true;
      cancel();
      timer = timers.set(() => void fire(), delayMs);
    },
    flush() {
      if (dirty || timer !== null || queued) return fire();
      return chain.then(() => last);
    },
    cancel,
    enqueue,
  };
}
