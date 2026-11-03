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

  it('reseeds in place when its URL value changes from outside (top-bar search deep link)', () => {
    const onCommit = vi.fn();
    const { result, rerender } = renderHook(({ initial }) => useSearchQuery({ initial, onCommit }), { initialProps: { initial: 'SBA1' } });
    expect(result.current.input).toBe('SBA1');
    rerender({ initial: 'SBB2' });
    expect(result.current.input).toBe('SBB2');
    expect(result.current.query).toBe('SBB2');
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('does not reseed when the URL catches up with what the user typed', () => {
    const { result, rerender } = renderHook(({ initial }) => useSearchQuery({ initial }), { initialProps: { initial: '' } });
    act(() => result.current.onChange('acme'));
    act(() => vi.advanceTimersByTime(300));
    rerender({ initial: 'acme' });
    expect(result.current.input).toBe('acme');
  });
});
