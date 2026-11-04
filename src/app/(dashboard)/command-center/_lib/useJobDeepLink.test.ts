// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DetailingResponse } from './types';

const m = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock('next/navigation', () => ({ useSearchParams: () => m.params }));

import { useJobDeepLink } from './useJobDeepLink';

type Board = NonNullable<DetailingResponse['data']>;
const board = (slots: Record<string, string[]>) =>
  ({ slots: Object.fromEntries(Object.entries(slots).map(([k, ids]) => [k, ids.map((id) => ({ id }))])), returned: [] }) as unknown as Board;

function setup(query: string, detail: Board | undefined, isFetching = false) {
  m.params = new URLSearchParams(query);
  const openJob = vi.fn();
  const showTable = vi.fn();
  const onBoardHit = vi.fn();
  const hook = renderHook(
    (props: { detail: Board | undefined; isFetching: boolean }) =>
      useJobDeepLink({ openJob, showTable, detail: props.detail, isFetching: props.isFetching, date: '2026-10-30', onBoardHit }),
    { initialProps: { detail, isFetching } },
  );
  return { ...hook, openJob, showTable, onBoardHit };
}

describe('useJobDeepLink', () => {
  it('opens the row and the table view straight away (SLA banner links)', () => {
    const { openJob, showTable } = setup('date=2026-10-30&job=j1', undefined);
    expect(openJob).toHaveBeenCalledWith('j1');
    expect(showTable).toHaveBeenCalledTimes(1);
  });

  it('jumps to a job on a board lane once the board settles', () => {
    const { result, onBoardHit } = setup('job=j1', board({ '0930': ['j0'], '1130': ['j1'] }));
    expect(onBoardHit).toHaveBeenCalledWith({ id: 'j1', jobDate: '2026-10-30', timeSlot: '1130' });
    expect(result.current.offBoardJobId).toBeNull();
  });

  it('routes a breakdown-lane job with its lane', () => {
    const { onBoardHit } = setup('job=b1', board({ BREAKDOWN: ['b1'] }));
    expect(onBoardHit).toHaveBeenCalledWith({ id: 'b1', jobDate: '2026-10-30', timeSlot: 'BREAKDOWN' });
  });

  it('a job that is not on the board (search hit: completed, cancelled) opens the detail panel', () => {
    const { result, onBoardHit } = setup('job=done1', board({ '0930': ['j0'] }));
    expect(onBoardHit).not.toHaveBeenCalled();
    expect(result.current.offBoardJobId).toBe('done1');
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
  });

  it('ignores a missing or malformed job param', () => {
    const none = setup('date=2026-10-30', board({ '0930': ['j1'] }));
    expect(none.openJob).not.toHaveBeenCalled();
    const bad = setup('job=%3Cscript%3E', board({ '0930': ['j1'] }));
    expect(bad.openJob).not.toHaveBeenCalled();
    expect(bad.onBoardHit).not.toHaveBeenCalled();
    expect(bad.result.current.offBoardJobId).toBeNull();
  });
});
