// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { useRouter } from 'next/navigation';
import { useUniversalSearch } from './useUniversalSearch';
afterEach(() => { cleanup(); vi.useRealTimers(); });
function setup() {
  vi.useFakeTimers();
  const replace = vi.fn();
  const args = { router: { replace } as unknown as ReturnType<typeof useRouter>, tab: 'pool', initial: 'OLD', assign: null, status: '', ready: false };
  return { replace, args, ...renderHook(props => useUniversalSearch(props), { initialProps: args }) };
}
it('keeps pending search when changing tabs without a delayed jump back', () => {
  const { result, replace } = setup();
  act(() => result.current.onChange('NEW'));
  act(() => result.current.navigate({ tab: 'standby' }));
  act(() => vi.advanceTimersByTime(400));
  expect(replace).toHaveBeenCalledTimes(1);
  expect(replace).toHaveBeenLastCalledWith('/replacements?tab=standby&q=NEW', { scroll: false });
});
it('combines rapid filter changes and pending search', () => {
  const { result, replace } = setup();
  act(() => result.current.onChange('NEW'));
  act(() => { result.current.navigate({ status: 'Available' }); result.current.navigate({ ready: true }); });
  act(() => vi.advanceTimersByTime(400));
  expect(replace).toHaveBeenLastCalledWith('/replacements?q=NEW&status=Available&ready=1', { scroll: false });
});
it('restores search from Back and cancels obsolete debounce', () => {
  const { result, replace, rerender, args } = setup();
  act(() => result.current.onChange('UNSENT'));
  rerender({ ...args, initial: 'BACK' });
  expect(result.current.search).toBe('BACK');
  act(() => vi.advanceTimersByTime(400));
  expect(replace).not.toHaveBeenCalled();
});
it('keeps newer typing during consecutive filter navigation', () => {
  const { result, replace } = setup();
  act(() => result.current.navigate({ status: 'Available' }));
  act(() => result.current.onChange('LATEST'));
  act(() => result.current.navigate({ ready: true }));
  expect(replace).toHaveBeenLastCalledWith('/replacements?q=LATEST&status=Available&ready=1', { scroll: false });
});
it('preserves newer input when an earlier filter navigation commits', () => {
  const { result, replace, rerender, args } = setup();
  act(() => result.current.navigate({ status: 'Available' }));
  act(() => result.current.onChange('LATEST'));
  rerender({ ...args, status: 'Available' });
  expect(result.current.search).toBe('LATEST');
  act(() => vi.advanceTimersByTime(400));
  expect(replace).toHaveBeenLastCalledWith('/replacements?q=LATEST&status=Available', { scroll: false });
});
it('preserves newer input when an earlier debounced search commits', () => {
  const { result, replace, rerender, args } = setup();
  act(() => result.current.onChange('FIRST'));
  act(() => vi.advanceTimersByTime(400));
  act(() => result.current.onChange('LATEST'));
  rerender({ ...args, initial: 'FIRST' });
  expect(result.current.search).toBe('LATEST');
  act(() => vi.advanceTimersByTime(400));
  expect(replace).toHaveBeenLastCalledWith('/replacements?q=LATEST', { scroll: false });
});
