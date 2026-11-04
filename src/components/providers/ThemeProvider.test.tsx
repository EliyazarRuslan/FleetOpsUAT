// @vitest-environment jsdom
import React, { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { ThemeProvider } from './ThemeProvider';
import { useTheme } from './useTheme';
import { MODE_CACHE_KEY } from '@/lib/theme/dom';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';

const toast = vi.fn();
vi.mock('@/components/ui/Toast', () => ({ toast: (...a: unknown[]) => toast(...a) }));

function Probe() {
  const { theme, choosePalette } = useTheme();
  return (
    <>
      <span data-testid="palette">{theme.palette}</span>
      <button type="button" onClick={() => void choosePalette('teal-slate')}>teal</button>
    </>
  );
}

type Choose = ReturnType<typeof useTheme>['choosePalette'];
let choose: Choose = async () => {};
const setChoose = (c: Choose) => { choose = c; };
function Capture({ onReady }: { onReady: (c: Choose) => void }) {
  const { theme, choosePalette } = useTheme();
  useEffect(() => onReady(choosePalette), [onReady, choosePalette]);
  return <span data-testid="palette">{theme.palette}</span>;
}

const html = () => document.documentElement;

beforeEach(() => installLocalStorageStub());
beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => new Response('{"success":true}', { status: 200 }))));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toast.mockReset(); delete html().dataset.palette; delete html().dataset.mode; localStorage.clear(); });

describe('ThemeProvider', () => {
  it('applies the initial palette to <html> and clears it on unmount', () => {
    const { unmount } = render(<ThemeProvider initial={{ palette: 'ruby-wine', mode: 'light' }}><Probe /></ThemeProvider>);
    expect(html().dataset.palette).toBe('ruby-wine');
    unmount();
    expect(html().dataset.palette).toBeUndefined();
  });
  it('sets no attribute for the default palette', () => {
    render(<ThemeProvider initial={{ palette: 'paper-gold', mode: 'light' }}><Probe /></ThemeProvider>);
    expect(html().dataset.palette).toBeUndefined();
  });
  it('applies instantly and saves', async () => {
    render(<ThemeProvider initial={{ palette: 'paper-gold', mode: 'light' }}><Probe /></ThemeProvider>);
    await act(async () => screen.getByText('teal').click());
    expect(html().dataset.palette).toBe('teal-slate');
    expect(fetch).toHaveBeenCalledWith('/api/user-preferences', expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ key: 'ui:theme', value: { palette: 'teal-slate', mode: 'light' } }),
    }));
  });
  it('reverts and toasts when the save fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ThemeProvider initial={{ palette: 'graphite', mode: 'light' }}><Probe /></ThemeProvider>);
    await act(async () => screen.getByText('teal').click());
    expect(screen.getByTestId('palette').textContent).toBe('graphite');
    expect(html().dataset.palette).toBe('graphite');
    expect(toast).toHaveBeenCalledWith("Couldn't save theme. Try again.", 'error');
    err.mockRestore();
  });
  it('chains rapid picks so a failed save reverts to the previous pick', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 200 }))
      .mockRejectedValueOnce(new Error('network'));
    vi.stubGlobal('fetch', fetchMock);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ThemeProvider initial={{ palette: 'graphite', mode: 'light' }}><Capture onReady={setChoose} /></ThemeProvider>);
    await act(async () => {
      const a = choose('teal-slate');
      const b = choose('ruby-wine');
      await Promise.all([a, b]);
    });
    expect(screen.getByTestId('palette').textContent).toBe('teal-slate');
    expect(html().dataset.palette).toBe('teal-slate');
    expect(toast).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });
  it('reverts to the last SAVED theme when two rapid picks both fail', async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(new Response('{}', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ThemeProvider initial={{ palette: 'graphite', mode: 'light' }}><Capture onReady={setChoose} /></ThemeProvider>);
    await act(async () => {
      await Promise.all([choose('teal-slate'), choose('ruby-wine')]);
    });
    expect(screen.getByTestId('palette').textContent).toBe('graphite');
    expect(html().dataset.palette).toBe('graphite');
    expect(toast).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });
  it('ignores a stale save failure when a newer pick exists', async () => {
    let rejectFirst: (e: Error) => void = () => {};
    const fetchMock = vi.fn()
      .mockReturnValueOnce(new Promise<Response>((_, rej) => { rejectFirst = rej; }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ThemeProvider initial={{ palette: 'graphite', mode: 'light' }}><Capture onReady={setChoose} /></ThemeProvider>);
    let first: Promise<void> = Promise.resolve();
    let second: Promise<void> = Promise.resolve();
    await act(async () => {
      first = choose('teal-slate');
      second = choose('ruby-wine');
    });
    await act(async () => {
      rejectFirst(new Error('late'));
      await Promise.all([first, second]);
    });
    expect(screen.getByTestId('palette').textContent).toBe('ruby-wine');
    expect(html().dataset.palette).toBe('ruby-wine');
    expect(toast).not.toHaveBeenCalled();
    err.mockRestore();
  });
  it('serializes saves: the second PUT waits for the first to resolve', async () => {
    let resolveFirst: (r: Response) => void = () => {};
    const fetchMock = vi.fn()
      .mockReturnValueOnce(new Promise<Response>((res) => { resolveFirst = res; }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<ThemeProvider initial={{ palette: 'graphite', mode: 'light' }}><Capture onReady={setChoose} /></ThemeProvider>);
    let first: Promise<void> = Promise.resolve();
    let second: Promise<void> = Promise.resolve();
    await act(async () => {
      first = choose('teal-slate');
      second = choose('ruby-wine');
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveFirst(new Response('{}', { status: 200 }));
      await Promise.all([first, second]);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const bodies = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body).value.palette);
    expect(bodies).toEqual(['teal-slate', 'ruby-wine']);
  });
  it('treats a save timeout as a failure: reverts, toasts, and passes an abort signal', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new DOMException('timeout', 'TimeoutError'));
    vi.stubGlobal('fetch', fetchMock);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ThemeProvider initial={{ palette: 'graphite', mode: 'light' }}><Probe /></ThemeProvider>);
    await act(async () => screen.getByText('teal').click());
    expect(fetchMock).toHaveBeenCalledWith('/api/user-preferences', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(screen.getByTestId('palette').textContent).toBe('graphite');
    expect(toast).toHaveBeenCalledWith("Couldn't save theme. Try again.", 'error');
    err.mockRestore();
  });

});

function ModeProbe() {
  const { theme, chooseMode } = useTheme();
  return (
    <>
      <span data-testid="mode">{theme.mode}</span>
      <button type="button" onClick={() => void chooseMode('dark')}>dark</button>
      <button type="button" onClick={() => void chooseMode('system')}>system</button>
    </>
  );
}

function mockSystemDark(initial: boolean) {
  let listener: ((event: { matches: boolean }) => void) | null = null;
  const mql = {
    matches: initial,
    addEventListener: vi.fn((_t: string, fn: (event: { matches: boolean }) => void) => { listener = fn; }),
    removeEventListener: vi.fn(() => { listener = null; }),
  };
  vi.stubGlobal('matchMedia', vi.fn(() => mql));
  return { mql, emit: (matches: boolean) => { mql.matches = matches; listener?.({ matches }); } };
}

describe('ThemeProvider mode', () => {
  it('applies an initial dark mode and clears data-mode on unmount', () => {
    const { unmount } = render(<ThemeProvider initial={{ palette: 'paper-gold', mode: 'dark' }}><ModeProbe /></ThemeProvider>);
    expect(html().dataset.mode).toBe('dark');
    unmount();
    expect(html().dataset.mode).toBeUndefined();
  });
  it('caches the resolved mode for the next hard reload', async () => {
    render(<ThemeProvider initial={{ palette: 'paper-gold', mode: 'light' }}><ModeProbe /></ThemeProvider>);
    expect(localStorage.getItem(MODE_CACHE_KEY)).toBe('light');
    await act(async () => screen.getByText('dark').click());
    expect(localStorage.getItem(MODE_CACHE_KEY)).toBe('dark');
  });
  it('still applies the mode when storage throws', () => {
    const spy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ThemeProvider initial={{ palette: 'paper-gold', mode: 'dark' }}><ModeProbe /></ThemeProvider>);
    expect(html().dataset.mode).toBe('dark');
    expect(err).toHaveBeenCalledWith('[theme] could not cache mode:', expect.any(Error));
    spy.mockRestore();
    err.mockRestore();
  });
  it('chooseMode applies instantly and saves the whole theme', async () => {
    render(<ThemeProvider initial={{ palette: 'ruby-wine', mode: 'light' }}><ModeProbe /></ThemeProvider>);
    expect(html().dataset.mode).toBeUndefined();
    await act(async () => screen.getByText('dark').click());
    expect(html().dataset.mode).toBe('dark');
    expect(fetch).toHaveBeenCalledWith('/api/user-preferences', expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ key: 'ui:theme', value: { palette: 'ruby-wine', mode: 'dark' } }),
    }));
  });
  it('chooseMode reverts and toasts when the save fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ThemeProvider initial={{ palette: 'paper-gold', mode: 'light' }}><ModeProbe /></ThemeProvider>);
    await act(async () => screen.getByText('dark').click());
    expect(screen.getByTestId('mode').textContent).toBe('light');
    expect(html().dataset.mode).toBeUndefined();
    expect(toast).toHaveBeenCalledWith("Couldn't save theme. Try again.", 'error');
    err.mockRestore();
  });
  it('system follows the OS preference and removes its listener on unmount', () => {
    const media = mockSystemDark(true);
    const { unmount } = render(<ThemeProvider initial={{ palette: 'paper-gold', mode: 'system' }}><ModeProbe /></ThemeProvider>);
    expect(html().dataset.mode).toBe('dark');
    act(() => media.emit(false));
    expect(html().dataset.mode).toBeUndefined();
    act(() => media.emit(true));
    expect(html().dataset.mode).toBe('dark');
    unmount();
    expect(media.mql.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    expect(html().dataset.mode).toBeUndefined();
  });
  it('stops following the OS once the user picks an explicit mode', async () => {
    const media = mockSystemDark(false);
    render(<ThemeProvider initial={{ palette: 'paper-gold', mode: 'system' }}><ModeProbe /></ThemeProvider>);
    await act(async () => screen.getByText('dark').click());
    expect(media.mql.removeEventListener).toHaveBeenCalled();
    act(() => media.emit(false));
    expect(html().dataset.mode).toBe('dark');
  });
  it('mode and palette picks share one save chain', async () => {
    let resolveFirst: (r: Response) => void = () => {};
    const fetchMock = vi.fn()
      .mockReturnValueOnce(new Promise<Response>((res) => { resolveFirst = res; }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const api: { current: ReturnType<typeof useTheme> | null } = { current: null };
    function Grab() {
      const ctx = useTheme();
      useEffect(() => { api.current = ctx; }, [ctx]);
      return null;
    }
    render(<ThemeProvider initial={{ palette: 'graphite', mode: 'light' }}><Grab /></ThemeProvider>);
    let a: Promise<void> = Promise.resolve();
    let b: Promise<void> = Promise.resolve();
    await act(async () => {
      a = api.current!.chooseMode('dark');
      b = api.current!.choosePalette('teal-slate');
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveFirst(new Response('{}', { status: 200 }));
      await Promise.all([a, b]);
    });
    const values = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body).value);
    expect(values).toEqual([{ palette: 'graphite', mode: 'dark' }, { palette: 'teal-slate', mode: 'dark' }]);
  });
});
