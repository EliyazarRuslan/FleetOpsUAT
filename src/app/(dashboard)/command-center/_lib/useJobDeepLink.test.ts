// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { DetailingResponse } from './types';

const m = vi.hoisted(() => ({ params: new URLSearchParams(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => m.params,
  useRouter: () => ({ replace: m.replace }),
}));

import { useJobDeepLink } from './useJobDeepLink';

type Board = NonNullable<DetailingResponse['data']>;
const board = (slots: Record<string, string[]>) =>
  ({ slots: Object.fromEntries(Object.entries(slots).map(([k, ids]) => [k, ids.map((id) => ({ id }))])) }) as unknown as Board;

function setup(query: string, detail: Board | undefined, isFetching = false) {
  m.params = new URLSearchParams(query);
  const onBoardHit = vi.fn();
  const hook = renderHook(
    (props: { detail: Board | undefined; isFetching: boolean }) =>
      useJobDeepLink({ detail: props.detail, isFetching: props.isFetching, date: '2026-10-30', onBoardHit }),
    { initialProps: { detail, isFetching } },
  );
  return { ...hook, onBoardHit };
}

afterEach(() => { m.replace.mockReset(); });

describe('useJobDeepLink', () => {
  it('opens a job on a timed lane through goToGlobalHit and clears the param', () => {
    const { result, onBoardHit } = setup('date=2026-10-30&job=j1', board({ '0930': ['j0'], '1130': ['j1'] }));
    expect(onBoardHit).toHaveBeenCalledWith({ id: 'j1', jobDate: '2026-10-30', timeSlot: '1130' });
    expect(result.current.offBoardJobId).toBeNull();
    expect(m.replace).toHaveBeenCalledWith('/command-center?date=2026-10-30', { scroll: false });
  });

  it('routes a breakdown-lane job with its lane so the board jumps to Breakdown Jobs', () => {
    const { onBoardHit } = setup('job=b1', board({ BREAKDOWN: ['b1'] }));
    expect(onBoardHit).toHaveBeenCalledWith({ id: 'b1', jobDate: '2026-10-30', timeSlot: 'BREAKDOWN' });
    expect(m.replace).toHaveBeenCalledWith('/command-center', { scroll: false });
  });

  it('an off-board job (not on a board lane) renders the detail panel instead', () => {
    const { result, onBoardHit } = setup('date=2026-10-30&job=done1', board({ '0930': ['j0'], OPEN_RENTAL: ['done1'] }));
    expect(onBoardHit).not.toHaveBeenCalled();
    expect(result.current.offBoardJobId).toBe('done1');
    expect(m.replace).toHaveBeenCalledWith('/command-center?date=2026-10-30', { scroll: false });
    act(() => result.current.dismiss());
    expect(result.current.offBoardJobId).toBeNull();
  });

  it('waits for the board to settle, then resolves exactly once', () => {
    const { rerender, onBoardHit } = setup('job=j1', undefined);
    expect(onBoardHit).not.toHaveBeenCalled();
    rerender({ detail: board({ '0930': ['j1'] }), isFetching: true });
    expect(onBoardHit).not.toHaveBeenCalled();
    rerender({ detail: board({ '0930': ['j1'] }), isFetching: false });
    rerender({ detail: board({ '0930': ['j1'] }), isFetching: false });
    expect(onBoardHit).toHaveBeenCalledTimes(1);
    expect(m.replace).toHaveBeenCalledTimes(1);
  });

  it('ignores a missing or malformed job param and leaves the URL alone', () => {
    const none = setup('date=2026-10-30', board({ '0930': ['j1'] }));
    expect(none.onBoardHit).not.toHaveBeenCalled();
    const bad = setup('job=%3Cscript%3E', board({ '0930': ['j1'] }));
    expect(bad.onBoardHit).not.toHaveBeenCalled();
    expect(bad.result.current.offBoardJobId).toBeNull();
    expect(m.replace).not.toHaveBeenCalled();
  });
});
