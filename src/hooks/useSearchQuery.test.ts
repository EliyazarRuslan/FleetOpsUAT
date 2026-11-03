// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSearchQuery } from './useSearchQuery';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useSearchQuery', () => {
  it('keeps the typed text visible and debounces a normalised query', () => {
    const onCommit = vi.fn();
    const { result } = renderHook(() => useSearchQuery({ delay: 300, onCommit }));
    act(() => result.current.onChange('snc 1234 a'));
    expect(result.current.input).toBe('snc 1234 a');
    expect(result.current.query).toBe('');
    act(() => vi.advanceTimersByTime(300));
    expect(result.current.query).toBe('SNC1234A');
    expect(onCommit).toHaveBeenCalledWith('SNC1234A');
  });

  it('clears immediately', () => {
    const onCommit = vi.fn();
    const { result } = renderHook(() => useSearchQuery({ initial: 'snc', onCommit }));
    expect(result.current.query).toBe('SNC');
    act(() => result.current.clear());
    expect(result.current.input).toBe('');
    expect(result.current.query).toBe('');
    expect(onCommit).toHaveBeenCalledWith('');
  });

  it('can skip plate normalisation', () => {
    const { result } = renderHook(() => useSearchQuery({ plate: false }));
    act(() => result.current.onChange('  snc 1 '));
    act(() => vi.advanceTimersByTime(400));
    expect(result.current.query).toBe('snc 1');
  });
});
