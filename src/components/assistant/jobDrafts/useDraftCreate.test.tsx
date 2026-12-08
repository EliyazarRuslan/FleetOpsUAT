// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { useDraftCreate } from './useDraftCreate';
import type { DraftRowState } from './draftRowState';
import { draftRow } from './fixtures';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const ok = (slot: string, moved = false) =>
  new Response(JSON.stringify({ success: true, data: { id: 'j', effectiveSlot: slot, movedToWaitlist: moved } }), { status: 201 });
const fail = (status: number, error: string) => new Response(JSON.stringify({ success: false, error }), { status });

function setup(rows = [draftRow({ key: 'a', vehicleNumber: 'AAA1A' }), draftRow({ key: 'b', vehicleNumber: 'BBB2B' })]) {
  const onSummary = vi.fn();
  const hook = renderHook(() => {
    const [state, setState] = useState<Record<string, DraftRowState>>({});
    const create = useDraftCreate({
      rows,
      state,
      onRowState: (key, s) => setState((prev) => ({ ...prev, [key]: s })),
      onSummary,
    });
    return { create, state };
  });
  return { hook, onSummary };
}

describe('useDraftCreate', () => {
  it('ticks only rows that can be created', () => {
    const rows = [draftRow({ key: 'a' }), draftRow({ key: 'b', status: 'warn' }), draftRow({ key: 'c', status: 'needs' }), draftRow({ key: 'd', status: 'override' })];
    const { hook } = setup(rows);
    expect([...hook.result.current.create.ticked].sort()).toEqual(['a', 'b']);
    act(() => hook.result.current.create.toggle('c'));
    expect(hook.result.current.create.ticked.has('c')).toBe(false);
  });

  it('keeps going after one row fails and shows the server text', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(ok('0930')).mockResolvedValueOnce(fail(409, 'BBB2B already has a detailing job on 2026-12-09 (slot 1330). Duplicate jobs are not allowed.'));
    vi.stubGlobal('fetch', fetchMock);
    const { hook, onSummary } = setup();
    await act(async () => { await hook.result.current.create.createTicked(); });
    expect(hook.result.current.state).toEqual({
      a: { phase: 'created', lane: '0930', movedToWaitlist: false },
      b: { phase: 'failed', error: 'BBB2B already has a detailing job on 2026-12-09 (slot 1330). Duplicate jobs are not allowed.' },
    });
    expect(onSummary).toHaveBeenCalledWith(
      'Created 1 job: AAA1A 09:30. Not created: BBB2B — BBB2B already has a detailing job on 2026-12-09 (slot 1330). Duplicate jobs are not allowed.',
    );
  });

  it('never posts a created row again, even on a double click', async () => {
    const fetchMock = vi.fn(async () => ok('0930'));
    vi.stubGlobal('fetch', fetchMock);
    const { hook } = setup();
    await act(async () => {
      await Promise.all([hook.result.current.create.createTicked(), hook.result.current.create.createTicked()]);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => { await hook.result.current.create.createTicked(); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('says when the server moved a job to the Wait List', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ok('WAITLIST', true)));
    const { hook, onSummary } = setup([draftRow({ key: 'a', vehicleNumber: 'AAA1A' })]);
    await act(async () => { await hook.result.current.create.createTicked(); });
    expect(onSummary).toHaveBeenCalledWith('Created 1 job: AAA1A Wait List (moved — slot full or past cut-off).');
  });

  it('posts the form payload for the row', async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => ok('0930'));
    vi.stubGlobal('fetch', fetchMock);
    const { hook } = setup([draftRow({ key: 'a', vehicleNumber: 'AAA1A', scope: 'Servicing' })]);
    await act(async () => { await hook.result.current.create.createTicked(); });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/detailing');
    expect(JSON.parse(String(init.body))).toMatchObject({ vehicleNumber: 'AAA1A', jobScope: 'Servicing', timeSlot: '0930' });
  });
});

describe('useDraftCreate — a second card instance during a run (panel reopened)', () => {
  it('marks every queued row creating before the first POST, so a remounted card cannot post them again', async () => {
    let release: (r: Response) => void = () => {};
    const fetchMock = vi.fn(() => new Promise<Response>((res) => { release = res; }));
    vi.stubGlobal('fetch', fetchMock);
    const rows = [draftRow({ key: 'a', vehicleNumber: 'AAA1A' }), draftRow({ key: 'b', vehicleNumber: 'BBB2B' })];
    const shared: Record<string, DraftRowState> = {};
    const onRowState = (key: string, s: DraftRowState) => { shared[key] = s; };
    const first = renderHook(() => useDraftCreate({ rows, state: { ...shared }, onRowState, onSummary: vi.fn() }));
    let run: Promise<void> = Promise.resolve();
    act(() => { run = first.result.current.createTicked(); });
    expect(shared).toEqual({ a: { phase: 'creating' }, b: { phase: 'creating' } });

    const second = renderHook(() => useDraftCreate({ rows, state: { ...shared }, onRowState, onSummary: vi.fn() }));
    expect(second.result.current.ticked.size).toBe(0);
    expect(second.result.current.canTick(rows[1])).toBe(false);
    await act(async () => { await second.result.current.createTicked(); });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      release(ok('0930'));
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      release(ok('0930'));
      await run;
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
