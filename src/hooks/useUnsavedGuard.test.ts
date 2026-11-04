// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { hasUnsavedChanges, useUnsavedGuard } from './useUnsavedGuard';

afterEach(() => { cleanup(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

/** Click an in-app link to another page; returns the dispatched event. */
function clickLink(href = '/elsewhere'): MouseEvent {
  const a = document.createElement('a');
  a.setAttribute('href', href);
  document.body.appendChild(a);
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
  // Stop jsdom's own navigation attempt after every capture listener ran.
  a.addEventListener('click', (e) => e.preventDefault());
  a.dispatchEvent(event);
  return event;
}

describe('useUnsavedGuard anchor interception', () => {
  it('a single dirty guard prompts with its message; cancel blocks the click', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderHook(() => useUnsavedGuard(true, 'Only me'));
    const event = clickLink();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith('Only me');
    expect(event.defaultPrevented).toBe(true);
  });

  it('a clean guard never prompts', () => {
    const confirm = vi.spyOn(window, 'confirm');
    renderHook(() => useUnsavedGuard(false));
    clickLink();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('two dirty guards prompt once when the user confirms, with the first guard\'s message', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderHook(() => useUnsavedGuard(true, 'Staged edits'));
    renderHook(() => useUnsavedGuard(true, 'Column changes'));
    clickLink();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith('Staged edits');
  });

  it('two dirty guards prompt once when the user cancels, and the click stays blocked', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderHook(() => useUnsavedGuard(true, 'Staged edits'));
    renderHook(() => useUnsavedGuard(true, 'Column changes'));
    const event = clickLink();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('after the first guard cleans up, the next dirty guard takes over', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const first = renderHook(() => useUnsavedGuard(true, 'Staged edits'));
    renderHook(() => useUnsavedGuard(true, 'Column changes'));
    first.unmount();
    clickLink();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith('Column changes');
  });

  it('two dirty guards register one beforeunload prompt', () => {
    renderHook(() => useUnsavedGuard(true));
    renderHook(() => useUnsavedGuard(true));
    const event = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
    const spy = vi.spyOn(event, 'preventDefault');
    window.dispatchEvent(event);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('useUnsavedGuard dirty registry', () => {
  it('is clean with no dirty guards mounted', () => {
    renderHook(() => useUnsavedGuard(false));
    expect(hasUnsavedChanges()).toBe(false);
  });

  it('counts a dirty guard while it is dirty and mounted', () => {
    const { rerender, unmount } = renderHook(({ dirty }) => useUnsavedGuard(dirty), { initialProps: { dirty: true } });
    expect(hasUnsavedChanges()).toBe(true);
    rerender({ dirty: false });
    expect(hasUnsavedChanges()).toBe(false);
    rerender({ dirty: true });
    expect(hasUnsavedChanges()).toBe(true);
    unmount();
    expect(hasUnsavedChanges()).toBe(false);
  });

  it('stays dirty until every dirty guard is clean', () => {
    const a = renderHook(() => useUnsavedGuard(true));
    const b = renderHook(() => useUnsavedGuard(true));
    a.unmount();
    expect(hasUnsavedChanges()).toBe(true);
    b.unmount();
    expect(hasUnsavedChanges()).toBe(false);
  });

  it('a custom message re-run does not double count', () => {
    const { rerender, unmount } = renderHook(({ msg }) => useUnsavedGuard(true, msg), { initialProps: { msg: 'a' } });
    rerender({ msg: 'b' });
    unmount();
    expect(hasUnsavedChanges()).toBe(false);
  });
});
