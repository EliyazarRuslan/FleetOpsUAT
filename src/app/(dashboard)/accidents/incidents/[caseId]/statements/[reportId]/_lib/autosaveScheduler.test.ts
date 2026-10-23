import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutosaveScheduler } from './autosaveScheduler';

function deferred() {
  let resolve!: (v: boolean) => void;
  const promise = new Promise<boolean>((r) => { resolve = r; });
  return { promise, resolve };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('createAutosaveScheduler', () => {
  it('saves once, 800 ms after the last edit', async () => {
    const save = vi.fn(async () => true);
    const s = createAutosaveScheduler(save, 800);
    s.schedule();
    await vi.advanceTimersByTimeAsync(500);
    s.schedule();
    await vi.advanceTimersByTimeAsync(799);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('never overlaps saves: an edit during a save waits for it', async () => {
    const first = deferred();
    const save = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(true);
    const s = createAutosaveScheduler(save, 800);
    s.schedule();
    await vi.advanceTimersByTimeAsync(800);
    s.schedule();
    await vi.advanceTimersByTimeAsync(800);
    expect(save).toHaveBeenCalledTimes(1);
    first.resolve(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('flush saves a pending edit now and reports the outcome', async () => {
    const save = vi.fn(async () => false);
    const s = createAutosaveScheduler(save, 800);
    s.schedule();
    await expect(s.flush()).resolves.toBe(false);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('flush with nothing unsaved does not call the server', async () => {
    const save = vi.fn(async () => true);
    const s = createAutosaveScheduler(save, 800);
    await expect(s.flush()).resolves.toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it('flush retries after a failed save', async () => {
    const save = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const s = createAutosaveScheduler(save, 800);
    s.schedule();
    await vi.advanceTimersByTimeAsync(800);
    await expect(s.flush()).resolves.toBe(true);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('coalesces edits made while a save is queued into that save', async () => {
    const first = deferred();
    const save = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(true);
    const s = createAutosaveScheduler(save, 800);
    s.schedule();
    await vi.advanceTimersByTimeAsync(800);
    s.schedule();
    const a = s.flush();
    s.schedule();
    const b = s.flush();
    first.resolve(true);
    await Promise.all([a, b]);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('enqueue runs after the running save', async () => {
    const first = deferred();
    const order: string[] = [];
    const save = vi.fn(async () => { order.push('save'); return first.promise; });
    const s = createAutosaveScheduler(save, 800);
    s.schedule();
    await vi.advanceTimersByTimeAsync(800);
    const task = s.enqueue(async () => { order.push('task'); return 7; });
    first.resolve(true);
    await expect(task).resolves.toBe(7);
    expect(order).toEqual(['save', 'task']);
  });

  it('a failing task does not stop later saves', async () => {
    const save = vi.fn(async () => true);
    const s = createAutosaveScheduler(save, 800);
    await expect(s.enqueue(async () => { throw new Error('nope'); })).rejects.toThrow('nope');
    s.schedule();
    await expect(s.flush()).resolves.toBe(true);
  });

  it('cancel reports whether a debounce was waiting', () => {
    const s = createAutosaveScheduler(async () => true, 800);
    expect(s.cancel()).toBe(false);
    s.schedule();
    expect(s.cancel()).toBe(true);
  });
});
