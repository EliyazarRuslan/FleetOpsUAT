// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PreopenConflict } from '@/lib/preopen/guard';
import { PreOpenRequiredError } from '@/lib/preopen/holdClient';
import PreOpenAlert from './PreOpenAlert';
import PreOpenDialog from './PreOpenDialog';
import { usePreOpenOverride } from './usePreOpenOverride';
import { usePreOpenStatus, type PreOpenHint } from './usePreOpenStatus';

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const BLOCKED: PreOpenHint = {
  plate: 'SBA1234A', kind: 'NOT_PASSED', checkId: 'chk-1', ref: 'POC-2026-00012', status: 'IN_PREP', mode: 'block',
};

describe('PreOpenAlert', () => {
  it('renders nothing without a state, or when the check is clear', () => {
    const { container } = render(<PreOpenAlert state={null} />);
    expect(container.innerHTML).toBe('');
    render(<PreOpenAlert state={{ ...BLOCKED, kind: 'VALID', status: 'QC_PASSED', mode: null }} />);
    render(<PreOpenAlert state={{ ...BLOCKED, kind: 'SAME_HANDOVER', status: 'CONSUMED', mode: null }} />);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('block: red tone, names the check, says it cannot go out, links to the check', () => {
    render(<PreOpenAlert state={BLOCKED} />);
    const alert = screen.getByRole('alert');
    expect(alert.className).toContain('status-danger');
    expect(alert.textContent).toContain('SBA1234A pre-open POC-2026-00012 is In prep — not QC-passed');
    expect(alert.textContent).toContain('cannot be handed over');
    expect(screen.getByRole('link', { name: 'Open check' }).getAttribute('href')).toBe('/pre-open?check=chk-1');
  });

  it('warn: amber tone and a softer next step', () => {
    render(<PreOpenAlert state={{ ...BLOCKED, mode: 'warn' }} />);
    const alert = screen.getByRole('alert');
    expect(alert.className).toContain('status-warning');
    expect(alert.textContent).toContain('can still be handed over');
  });

  it('no check on file: no link', () => {
    render(<PreOpenAlert state={{ ...BLOCKED, kind: 'MISSING', checkId: null, ref: null, status: null }} />);
    expect(screen.getByRole('alert').textContent).toContain('SBA1234A has no pre-open check');
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('PreOpenDialog', () => {
  const conflict = (canOverride: boolean): PreopenConflict => ({
    state: { plate: 'SBA1234A', kind: 'NOT_PASSED', checkId: 'chk-1', ref: 'POC-2026-00012', status: 'READY_FOR_QC' },
    canOverride,
    message: 'blocked',
  });
  const state = (canOverride: boolean) => ({ conflict: conflict(canOverride), onOverride: vi.fn(), onClose: vi.fn() });

  it('nothing while closed', () => {
    const { container } = render(<PreOpenDialog state={null} />);
    expect(container.innerHTML).toBe('');
  });

  it('with override permission: needs a 10+ character reason, then retries with it', () => {
    const s = state(true);
    render(<PreOpenDialog state={s} />);
    expect(screen.getByRole('dialog').textContent).toContain('Deliver without QC sign-off?');
    const go = screen.getByRole('button', { name: 'Override and continue' });
    fireEvent.change(screen.getByLabelText(/Reason for the override/), { target: { value: 'too short' } });
    expect(go).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText(/Reason for the override/), { target: { value: ' Customer waiting, checked by hand ' } });
    fireEvent.click(go);
    expect(s.onOverride).toHaveBeenCalledWith('Customer waiting, checked by hand');
  });

  it('without permission: no reason field, names the check and who to ask', () => {
    const s = state(false);
    render(<PreOpenDialog state={s} />);
    expect(screen.queryByLabelText(/Reason/)).toBeNull();
    const text = screen.getByRole('dialog').textContent ?? '';
    expect(text).toContain('Ask a manager to override');
    expect(text).toContain('POC-2026-00012');
    expect(screen.getByRole('link', { name: 'Open the pre-open check' }).getAttribute('href')).toBe('/pre-open?check=chk-1');
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(s.onClose).toHaveBeenCalled();
    expect(s.onOverride).not.toHaveBeenCalled();
  });
});

describe('usePreOpenOverride', () => {
  it('takes a pre-open 409, opens the dialog and retries with the reason', () => {
    const { result } = renderHook(() => usePreOpenOverride());
    const retry = vi.fn();
    expect(result.current.catchPreOpen(new Error('other'), retry)).toBe(false);
    expect(result.current.dialog).toBeNull();

    let took = false;
    act(() => {
      took = result.current.catchPreOpen(new PreOpenRequiredError({
        state: { plate: 'SBA1234A', kind: 'MISSING', checkId: null, ref: null, status: null }, canOverride: true, message: 'm',
      }), retry);
    });
    expect(took).toBe(true);
    expect(result.current.dialog?.conflict.state.plate).toBe('SBA1234A');

    act(() => result.current.dialog?.onOverride('Customer waiting outside'));
    expect(retry).toHaveBeenCalledWith('Customer waiting outside');
    expect(result.current.dialog).toBeNull();
  });

  it('close drops the pending retry', () => {
    const { result } = renderHook(() => usePreOpenOverride());
    const retry = vi.fn();
    act(() => {
      result.current.catchPreOpen(new PreOpenRequiredError({
        state: { plate: 'SBA1234A', kind: 'USED', checkId: 'c', ref: null, status: 'CONSUMED' }, canOverride: false, message: 'm',
      }), retry);
    });
    act(() => result.current.dialog?.onClose());
    expect(result.current.dialog).toBeNull();
    expect(retry).not.toHaveBeenCalled();
  });
});

describe('usePreOpenStatus', () => {
  function wrapper({ children }: { children: ReactNode }) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }

  function stubFetch(status: number, body: unknown) {
    const fetchMock = vi.fn(async () => ({ ok: status < 400, status, json: async () => body }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('flag off: never fetches, returns null', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', '');
    const fetchMock = stubFetch(200, { success: true, data: BLOCKED });
    const { result } = renderHook(() => usePreOpenStatus('SBA1234A'), { wrapper });
    await new Promise((r) => setTimeout(r, 10));
    expect(result.current).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('flag on, unparseable plate: never fetches', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    const fetchMock = stubFetch(200, { success: true, data: BLOCKED });
    const { result } = renderHook(() => usePreOpenStatus('  '), { wrapper });
    await new Promise((r) => setTimeout(r, 10));
    expect(result.current).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('flag on: fetches the status for the plate and returns a not-clear state', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    const fetchMock = stubFetch(200, { success: true, data: BLOCKED });
    const { result } = renderHook(() => usePreOpenStatus('sba 1234a'), { wrapper });
    await waitFor(() => expect(result.current).toEqual(BLOCKED));
    expect(fetchMock).toHaveBeenCalledWith('/api/pre-open/status?plate=SBA1234A');
  });

  it('flag on, with the job the hint sits on: the job id goes to the server', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    const fetchMock = stubFetch(200, { success: true, data: BLOCKED });
    const { result } = renderHook(() => usePreOpenStatus('SBA1234A', 'jab12'), { wrapper });
    await waitFor(() => expect(result.current).toEqual(BLOCKED));
    expect(fetchMock).toHaveBeenCalledWith('/api/pre-open/status?plate=SBA1234A&jobId=jab12');
  });

  it('flag on: a clear state is no hint', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    const fetchMock = stubFetch(200, { success: true, data: { ...BLOCKED, kind: 'VALID', status: 'QC_PASSED', mode: null } });
    const { result } = renderHook(() => usePreOpenStatus('SBA1234A'), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 10));
    expect(result.current).toBeNull();
  });

  it.each([403, 404])('flag on: %i means no hint', async (status) => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    const fetchMock = stubFetch(status, { success: false });
    const { result } = renderHook(() => usePreOpenStatus('SBA1234A'), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 10));
    expect(result.current).toBeNull();
  });
});
