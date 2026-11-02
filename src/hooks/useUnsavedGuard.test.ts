// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { hasUnsavedChanges, useUnsavedGuard } from './useUnsavedGuard';

afterEach(() => cleanup());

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
