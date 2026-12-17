// @vitest-environment jsdom
import React, { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { ThemeProvider } from './ThemeProvider';
import { useTheme } from './useTheme';
import { useCachedTheme } from './useCachedTheme';
import { parseTheme } from '@/lib/theme/theme';
import { THEME_CACHE_KEY } from '@/lib/theme/dom';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';

const toast = vi.fn();
vi.mock('@/components/ui/Toast', () => ({ toast: (...a: unknown[]) => toast(...a) }));

function Probe() {
  const { theme, chooseTheme } = useTheme();
  return (
    <>
      <span data-testid="theme">{theme.theme}</span>
      <button type="button" onClick={() => void chooseTheme('mineral')}>teal</button>
    </>
  );
}

type Choose = ReturnType<typeof useTheme>['chooseTheme'];
let choose: Choose = async () => {};
const setChoose = (c: Choose) => { choose = c; };
function Capture({ onReady }: { onReady: (c: Choose) => void }) {
  const { theme, chooseTheme } = useTheme();
  useEffect(() => onReady(chooseTheme), [onReady, chooseTheme]);
  return <span data-testid="theme">{theme.theme}</span>;
}

const html = () => document.documentElement;

beforeEach(() => installLocalStorageStub());
beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => new Response('{"success":true}', { status: 200 }))));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toast.mockReset(); delete html().dataset.theme; delete html().dataset.mode; delete html().dataset.chrome; localStorage.clear(); });

describe('ThemeProvider', () => {
  it('paints a migrated preference without writing until a different look is chosen', async () => {
    const initial = parseTheme({ palette: 'ruby-wine', mode: 'dark' });
    render(<ThemeProvider userId={7} initial={initial}><Capture onReady={setChoose} /></ThemeProvider>);
    expect(html().dataset).toMatchObject({ theme: 'pink', mode: 'dark', chrome: 'dark' });
    await act(() => choose('pink'));
    expect(fetch).not.toHaveBeenCalled();
    await act(() => choose('plum'));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('/api/user-preferences', expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ key: 'ui:theme', value: { theme: 'plum', mode: 'dark' } }),
    }));
  });
  it('retains the festive setting on a look change', async () => {
    render(<ThemeProvider userId={7} initial={{ theme: 'vault', mode: 'system', festive: 'on' }}><Capture onReady={setChoose} /></ThemeProvider>);
    await act(() => choose('pink'));
    expect(fetch).toHaveBeenCalledWith('/api/user-preferences', expect.objectContaining({
      body: JSON.stringify({ key: 'ui:theme', value: { theme: 'pink', mode: 'system', festive: 'on' } }),
    }));
  });
  it('applies the initial theme to <html> and clears it on unmount', () => {
    const { unmount } = render(<ThemeProvider userId={7} initial={{ theme: 'pink', mode: 'light' }}><Probe /></ThemeProvider>);
    expect(html().dataset.theme).toBe('pink');
    unmount();
    expect(html().dataset.theme).toBeUndefined();
  });
  it('omits data-theme for the default look', () => {
    render(<ThemeProvider userId={7} initial={{ theme: 'charcoal', mode: 'light' }}><Probe /></ThemeProvider>);
    expect(html().dataset.theme).toBeUndefined();
  });
  it('applies instantly and saves', async () => {
    render(<ThemeProvider userId={7} initial={{ theme: 'charcoal', mode: 'light' }}><Probe /></ThemeProvider>);
    await act(async () => screen.getByText('teal').click());
    expect(html().dataset.theme).toBe('mineral');
    expect(fetch).toHaveBeenCalledWith('/api/user-preferences', expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ key: 'ui:theme', value: { theme: 'mineral', mode: 'light' } }),
    }));
  });
  it('reverts and toasts when the save fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ThemeProvider userId={7} initial={{ theme: 'vault', mode: 'light' }}><Probe /></ThemeProvider>);
    await act(async () => screen.getByText('teal').click());
    expect(screen.getByTestId('theme').textContent).toBe('vault');
    expect(html().dataset.theme).toBe('vault');
    expect(toast).toHaveBeenCalledWith("Couldn't save theme. Try again.", 'error');
    err.mockRestore();
  });
  it('chains rapid picks so a failed save reverts to the previous pick', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 200 }))
      .mockRejectedValueOnce(new Error('network'));
    vi.stubGlobal('fetch', fetchMock);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ThemeProvider userId={7} initial={{ theme: 'vault', mode: 'light' }}><Capture onReady={setChoose} /></ThemeProvider>);
    await act(async () => {
      const a = choose('mineral');
      const b = choose('pink');
      await Promise.all([a, b]);
    });
    expect(screen.getByTestId('theme').textContent).toBe('mineral');
    expect(html().dataset.theme).toBe('mineral');
    expect(toast).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });
  it('reverts to the last SAVED theme when two rapid picks both fail', async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(new Response('{}', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ThemeProvider userId={7} initial={{ theme: 'vault', mode: 'light' }}><Capture onReady={setChoose} /></ThemeProvider>);
    await act(async () => {
      await Promise.all([choose('mineral'), choose('pink')]);
    });
    expect(screen.getByTestId('theme').textContent).toBe('vault');
    expect(html().dataset.theme).toBe('vault');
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
    render(<ThemeProvider userId={7} initial={{ theme: 'vault', mode: 'light' }}><Capture onReady={setChoose} /></ThemeProvider>);
    let first: Promise<void> = Promise.resolve();
    let second: Promise<void> = Promise.resolve();
    await act(async () => {
      first = choose('mineral');
      second = choose('pink');
    });
    await act(async () => {
      rejectFirst(new Error('late'));
      await Promise.all([first, second]);
    });
    expect(screen.getByTestId('theme').textContent).toBe('pink');
    expect(html().dataset.theme).toBe('pink');
    expect(toast).not.toHaveBeenCalled();
    err.mockRestore();
  });
  it('serializes saves: the second PUT waits for the first to resolve', async () => {
    let resolveFirst: (r: Response) => void = () => {};
    const fetchMock = vi.fn()
      .mockReturnValueOnce(new Promise<Response>((res) => { resolveFirst = res; }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    render(<ThemeProvider userId={7} initial={{ theme: 'vault', mode: 'light' }}><Capture onReady={setChoose} /></ThemeProvider>);
    let first: Promise<void> = Promise.resolve();
    let second: Promise<void> = Promise.resolve();
    await act(async () => {
      first = choose('mineral');
      second = choose('pink');
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveFirst(new Response('{}', { status: 200 }));
      await Promise.all([first, second]);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const bodies = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body).value.theme);
    expect(bodies).toEqual(['mineral', 'pink']);
  });
  it('treats a save timeout as a failure: reverts, toasts, and passes an abort signal', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new DOMException('timeout', 'TimeoutError'));
    vi.stubGlobal('fetch', fetchMock);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ThemeProvider userId={7} initial={{ theme: 'vault', mode: 'light' }}><Probe /></ThemeProvider>);
    await act(async () => screen.getByText('teal').click());
    expect(fetchMock).toHaveBeenCalledWith('/api/user-preferences', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(screen.getByTestId('theme').textContent).toBe('vault');
    expect(toast).toHaveBeenCalledWith("Couldn't save theme. Try again.", 'error');
    err.mockRestore();
  });

});

function ModeProbe() {
  const { theme, chooseMode, resolvedMode } = useTheme();
  return (
    <>
      <span data-testid="resolved">{resolvedMode}</span>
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
  it('keeps the cache untouched on an unknown read, then saves the cached look with a mode pick', async () => {
    const cached = { theme: 'plum', mode: 'light', festive: 'on' };
    localStorage.setItem(THEME_CACHE_KEY, JSON.stringify({ ...cached, userId: 7 }));
    const write = vi.spyOn(localStorage, 'setItem');
    const remove = vi.spyOn(localStorage, 'removeItem');
    render(<ThemeProvider userId={7} initial={null}><ModeProbe /></ThemeProvider>);
    expect(html().dataset.theme).toBe('plum');
    expect(write).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    await act(async () => screen.getByText('dark').click());
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('/api/user-preferences', expect.objectContaining({
      method: 'PUT', body: JSON.stringify({ key: 'ui:theme', value: { ...cached, mode: 'dark' } }),
    }));
  });
  it('uses charcoal locally without broadcasting a default when both sources are unknown', () => {
    render(<ThemeProvider userId={7} initial={null}><Probe /></ThemeProvider>);
    expect(screen.getByTestId('theme').textContent).toBe('charcoal');
    expect(localStorage.length).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('saves a full pick in mode-only views and keeps dashboard attributes off through print', async () => {
    render(<ThemeProvider userId={7} modeOnly initial={{ theme: 'plum', mode: 'dark' }}><Capture onReady={setChoose} /></ThemeProvider>);
    await act(() => choose('vault'));
    expect(fetch).toHaveBeenCalledWith('/api/user-preferences', expect.objectContaining({
      body: JSON.stringify({ key: 'ui:theme', value: { theme: 'vault', mode: 'dark' } }),
    }));
    for (const event of ['beforeprint', 'afterprint']) {
      window.dispatchEvent(new Event(event));
      expect(html().dataset.mode).toBe(event === 'beforeprint' ? undefined : 'dark');
      expect(html().dataset.theme).toBeUndefined();
      expect(html().dataset.chrome).toBeUndefined();
    }
  });
  it('applies an initial dark mode and clears data-mode on unmount', () => {
    const { unmount } = render(<ThemeProvider userId={7} initial={{ theme: 'charcoal', mode: 'dark' }}><ModeProbe /></ThemeProvider>);
    expect(html().dataset.mode).toBe('dark');
    unmount();
    expect(html().dataset.mode).toBeUndefined();
  });
  it('caches the whole preference for the next hard reload', async () => {
    render(<ThemeProvider userId={7} initial={{ theme: 'charcoal', mode: 'light' }}><ModeProbe /></ThemeProvider>);
    expect(localStorage.getItem(THEME_CACHE_KEY)).toBe(JSON.stringify({ theme: 'charcoal', mode: 'light', userId: 7 }));
    await act(async () => screen.getByText('dark').click());
    expect(localStorage.getItem(THEME_CACHE_KEY)).toBe(JSON.stringify({ theme: 'charcoal', mode: 'dark', userId: 7 }));
  });
  it('still applies the mode when storage throws', () => {
    const spy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ThemeProvider userId={7} initial={{ theme: 'charcoal', mode: 'dark' }}><ModeProbe /></ThemeProvider>);
    expect(html().dataset.mode).toBe('dark');
    expect(err).toHaveBeenCalledWith('[theme] could not cache theme:', expect.any(Error));
    spy.mockRestore();
    err.mockRestore();
  });
  it('chooseMode applies instantly and saves the whole theme', async () => {
    render(<ThemeProvider userId={7} initial={{ theme: 'pink', mode: 'light' }}><ModeProbe /></ThemeProvider>);
    expect(html().dataset.mode).toBeUndefined();
    await act(async () => screen.getByText('dark').click());
    expect(html().dataset.mode).toBe('dark');
    expect(fetch).toHaveBeenCalledWith('/api/user-preferences', expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ key: 'ui:theme', value: { theme: 'pink', mode: 'dark' } }),
    }));
  });
  it('chooseMode reverts and toasts when the save fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ThemeProvider userId={7} initial={{ theme: 'charcoal', mode: 'light' }}><ModeProbe /></ThemeProvider>);
    await act(async () => screen.getByText('dark').click());
    expect(screen.getByTestId('mode').textContent).toBe('light');
    expect(html().dataset.mode).toBeUndefined();
    expect(toast).toHaveBeenCalledWith("Couldn't save theme. Try again.", 'error');
    err.mockRestore();
  });
  it('system follows the OS preference and removes its listener on unmount', () => {
    const media = mockSystemDark(true);
    const { unmount } = render(<ThemeProvider userId={7} initial={{ theme: 'mineral', mode: 'system' }}><ModeProbe /></ThemeProvider>);
    expect(html().dataset.mode).toBe('dark');
    expect(html().dataset.chrome).toBe('dark');
    expect(screen.getByTestId('resolved').textContent).toBe('dark');
    act(() => media.emit(false));
    expect(html().dataset.chrome).toBe('light');
    expect(screen.getByTestId('resolved').textContent).toBe('light');
    expect(fetch).not.toHaveBeenCalled();
    expect(html().dataset.mode).toBeUndefined();
    act(() => media.emit(true));
    expect(html().dataset.mode).toBe('dark');
    unmount();
    expect(media.mql.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    expect(html().dataset.mode).toBeUndefined();
  });
  it('stops following the OS once the user picks an explicit mode', async () => {
    const media = mockSystemDark(false);
    render(<ThemeProvider userId={7} initial={{ theme: 'charcoal', mode: 'system' }}><ModeProbe /></ThemeProvider>);
    await act(async () => screen.getByText('dark').click());
    expect(media.mql.removeEventListener).toHaveBeenCalled();
    act(() => media.emit(false));
    expect(html().dataset.mode).toBe('dark');
  });
  it('mode and theme picks share one save chain', async () => {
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
    render(<ThemeProvider userId={7} initial={{ theme: 'vault', mode: 'light' }}><Grab /></ThemeProvider>);
    let a: Promise<void> = Promise.resolve();
    let b: Promise<void> = Promise.resolve();
    await act(async () => {
      a = api.current!.chooseMode('dark');
      b = api.current!.chooseTheme('mineral');
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveFirst(new Response('{}', { status: 200 }));
      await Promise.all([a, b]);
    });
    const values = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body).value);
    expect(values).toEqual([{ theme: 'vault', mode: 'dark' }, { theme: 'mineral', mode: 'dark' }]);
  });
});

describe('theme runtime', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, 'startViewTransition');
  });

  function mount(child?: React.ReactNode) {
    let api: ReturnType<typeof useTheme>;
    function Consumer() {
      const ctx = useTheme();
      useEffect(() => { api = ctx; }, [ctx]);
      return null;
    }
    const { unmount } = render(
      <ThemeProvider userId={7} initial={{ theme: 'vault', mode: 'light' }}>
        <Consumer />
        {child}
      </ThemeProvider>,
    );
    return { get api() { return api; }, unmount };
  }
  const deferred = { defer: true };
  const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const receive = (value: string) => act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'fleetops:theme', newValue: value }));
  });

  it.each([8, undefined])('ignores a foreign or legacy cache (owner %s) when composing a mode save', async userId => {
    const raw = JSON.stringify({ theme: 'plum', mode: 'dark', festive: 'on', userId });
    localStorage.setItem(THEME_CACHE_KEY, raw);
    const write = vi.spyOn(localStorage, 'setItem');
    render(<ThemeProvider userId={7} initial={null}><Probe /><ModeProbe /></ThemeProvider>);
    expect(screen.getByTestId('theme').textContent).toBe('charcoal');
    expect(screen.getByTestId('mode').textContent).toBe('light');
    expect(write).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    await act(async () => screen.getByText('dark').click());
    expect(fetch).toHaveBeenCalledWith('/api/user-preferences', expect.objectContaining({
      body: JSON.stringify({ key: 'ui:theme', value: { theme: 'charcoal', mode: 'dark' } }),
    }));
    expect(write).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(THEME_CACHE_KEY)).toBe(JSON.stringify({ theme: 'charcoal', mode: 'dark', userId: 7 }));
  });

  it.each([null, '{"theme":"plum","mode":"light","userId":8}', '{"theme":"plum","mode":"light"}'])(
    'does not publish a pick or rollback after a failed read and save with cache %s', async raw => {
      if (raw) localStorage.setItem(THEME_CACHE_KEY, raw);
      const write = vi.spyOn(localStorage, 'setItem');
      const remove = vi.spyOn(localStorage, 'removeItem');
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
      render(<ThemeProvider userId={7} initial={null}><Capture onReady={setChoose} /></ThemeProvider>);
      await act(() => choose('vault'));
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(toast).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('theme').textContent).toBe('charcoal');
      expect(write).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      expect(localStorage.getItem(THEME_CACHE_KEY)).toBe(raw);
    },
  );

  it('restores the signed-in user’s own cache after a null read and failed save', async () => {
    const raw = JSON.stringify({ theme: 'plum', mode: 'dark', festive: 'off', userId: 7 });
    localStorage.setItem(THEME_CACHE_KEY, raw);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    render(<ThemeProvider userId={7} initial={null}><Capture onReady={setChoose} /></ThemeProvider>);
    await act(() => choose('vault'));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('theme').textContent).toBe('plum');
    expect(localStorage.getItem(THEME_CACHE_KEY)).toBe(raw);
  });

  it('ignores storage events from a different or unknown owner', () => {
    const view = mount();
    receive('{"theme":"mineral","mode":"dark","userId":8}');
    receive('{"theme":"plum","mode":"dark"}');
    expect(view.api.theme).toEqual({ theme: 'vault', mode: 'light' });
  });

  it('does not clear the look when a parent recreates its initial prop', () => {
    const view = () => <ThemeProvider userId={7} initial={{ theme: 'plum', mode: 'dark' }}><Probe /></ThemeProvider>;
    const { rerender } = render(view());
    rerender(view());
    expect(html().dataset).toMatchObject({ theme: 'plum', mode: 'dark', chrome: 'dark' });
  });

  it('skips a round trip to the preference adopted from another tab', async () => {
    const { api } = mount();
    receive('{"theme":"plum","mode":"dark","userId":7}');
    await act(() => api.chooseTheme('pink', deferred));
    await act(() => api.chooseTheme('plum', deferred));
    await act(async () => {
      const pending = api.flush();
      window.dispatchEvent(new Event('pagehide'));
      await pending;
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('restores the original preference if a different save is still in flight at flush', async () => {
    const { api } = mount();
    const first = Promise.withResolvers<Response>();
    vi.mocked(fetch).mockReturnValueOnce(first.promise);
    await act(async () => { void api.chooseTheme('pink'); });
    await act(() => api.chooseTheme('vault', deferred));
    await act(async () => {
      const pending = api.flush();
      first.resolve(new Response());
      await pending;
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenLastCalledWith('/api/user-preferences', expect.objectContaining({
      body: JSON.stringify({ key: 'ui:theme', value: { theme: 'vault', mode: 'light' } }),
    }));
  });

  it('paints and caches now but sends just the last pick after 400 ms of inactivity', async () => {
    const { api } = mount();
    await act(() => api.chooseTheme('pink', deferred));
    await advance(150);
    await act(() => api.chooseTheme('flint', deferred));
    await advance(150);
    await act(() => api.chooseTheme('plum', deferred));
    expect(html().dataset.theme).toBe('plum');
    expect(localStorage.getItem('fleetops:theme')).toBe(JSON.stringify({ theme: 'plum', mode: 'light', userId: 7 }));
    await advance(399);
    expect(fetch).not.toHaveBeenCalled();
    await advance(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('/api/user-preferences', expect.objectContaining({
      method: 'PUT', body: JSON.stringify({ key: 'ui:theme', value: { theme: 'plum', mode: 'light' } }),
    }));
  });

  it.each(['flush', 'pagehide', 'unmount'])('flushes a combined pick once on %s', async (event) => {
    const { api, unmount } = mount();
    await act(() => api.chooseTheme('pink', deferred));
    await act(() => api.chooseMode('dark', deferred));
    await act(async () => {
      if (event === 'flush') await api.flush();
      else if (event === 'pagehide') window.dispatchEvent(new Event(event));
      else unmount();
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('/api/user-preferences', expect.objectContaining({
      body: JSON.stringify({ key: 'ui:theme', value: { theme: 'pink', mode: 'dark' } }),
    }));
    await advance(500);
    expect(fetch).toHaveBeenCalledTimes(1);
    if (event === 'unmount') expect(html().dataset.chrome).toBeUndefined();
  });

  it('cancels an older timer when an immediate save follows a deferred pick', async () => {
    const { api } = mount();
    await act(() => api.chooseTheme('pink', deferred));
    await act(() => api.chooseMode('dark'));
    expect(fetch).toHaveBeenCalledTimes(1);
    await advance(500);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('rolls failed deferred picks back to the last confirmed preference and toasts once', async () => {
    const { api } = mount();
    await act(() => api.chooseTheme('flint'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    await act(() => api.chooseTheme('pink', deferred));
    await act(() => api.chooseTheme('plum', deferred));
    await advance(400);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(html().dataset.theme).toBe('flint');
    expect(localStorage.getItem('fleetops:theme')).toBe(JSON.stringify({ theme: 'flint', mode: 'light', userId: 7 }));
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it('does not let a failed unmount flush overwrite a newer session', async () => {
    const { api, unmount } = mount();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let reject!: (error: Error) => void;
    vi.mocked(fetch).mockReturnValueOnce(new Promise<Response>((_, fail) => { reject = fail; }));
    await act(() => api.chooseTheme('pink', deferred));
    unmount();
    const latest = { theme: 'plum', mode: 'dark' } as const;
    render(<ThemeProvider userId={7} initial={latest}><Probe /></ThemeProvider>);
    await act(async () => {
      reject(new Error('offline'));
      await api.flush();
    });
    expect(html().dataset.theme).toBe('plum');
    expect(localStorage.getItem('fleetops:theme')).toBe(JSON.stringify({ ...latest, userId: 7 }));
    expect(toast).not.toHaveBeenCalled();
  });

  it('forwards per-choice animation settings and restores animation for the next choice', async () => {
    const { api } = mount();
    const start = vi.fn((swap: () => void) => swap());
    Object.defineProperty(document, 'startViewTransition', { configurable: true, value: start });
    await act(() => api.chooseTheme('pink', { defer: true, animate: false }));
    expect(start).not.toHaveBeenCalled();
    expect(html().dataset.theme).toBe('pink');
    await act(() => api.chooseTheme('mineral'));
    expect(start).toHaveBeenCalledTimes(1);
    expect(html().dataset.theme).toBe('mineral');
  });

  it('adopts another tab without animation, echo, save or disturbing an input', async () => {
    const Field = vi.fn(() => <input aria-label="notes" />);
    const view = mount(<Field />);
    const field = screen.getByRole<HTMLInputElement>('textbox');
    field.value = 'in progress';
    const start = vi.fn();
    Object.defineProperty(document, 'startViewTransition', { configurable: true, value: start });
    const write = vi.spyOn(localStorage, 'setItem');
    receive(JSON.stringify({ theme: 'mineral', mode: 'light', userId: 7 }));
    expect(view.api.theme.theme).toBe('mineral');
    expect(html().dataset.theme).toBe('mineral');
    expect(Field).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('textbox')).toBe(field);
    expect(field.value).toBe('in progress');
    expect(start).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    await advance(500);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rolls a failed Vault pick back to the Plum adopted from another tab, even after junk', async () => {
    const plum = { theme: 'plum', mode: 'light' } as const;
    render(<ThemeProvider userId={7} initial={{ theme: 'charcoal', mode: 'light' }}><Capture onReady={setChoose} /></ThemeProvider>);
    receive(JSON.stringify({ ...plum, userId: 7 }));
    expect(html().dataset.theme).toBe('plum');
    receive('not JSON');
    receive('{"theme":"nope","mode":"dark","userId":7}');
    expect(html().dataset.theme).toBe('plum');
    expect(fetch).not.toHaveBeenCalled();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    await act(() => choose('vault'));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('theme').textContent).toBe('plum');
    expect(html().dataset.theme).toBe('plum');
    expect(localStorage.getItem(THEME_CACHE_KEY)).toBe(JSON.stringify({ ...plum, userId: 7 }));
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it('sends nothing on an idle pagehide after Strict Mode replays the provider effects', async () => {
    render(<React.StrictMode><ThemeProvider userId={7} initial={{ theme: 'vault', mode: 'light' }}><Probe /></ThemeProvider></React.StrictMode>);
    receive('{"theme":"plum","mode":"light","userId":7}');
    await act(async () => { window.dispatchEvent(new Event('pagehide')); });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([true, false])('starts the latest keepalive PUT inside pagehide with a save in flight (deferred %s)', async (defer) => {
    const { api } = mount();
    const first = Promise.withResolvers<Response>();
    vi.mocked(fetch).mockReturnValueOnce(first.promise);
    await act(async () => { void api.chooseTheme('pink'); });
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => {
      void api.chooseTheme('flint');
      void api.chooseTheme('plum', { defer });
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('pagehide'));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenLastCalledWith('/api/user-preferences', expect.objectContaining({
      method: 'PUT', keepalive: true,
      body: JSON.stringify({ key: 'ui:theme', value: { theme: 'plum', mode: 'light' } }),
    }));
    window.dispatchEvent(new Event('pagehide'));
    await advance(500);
    await act(async () => {
      first.resolve(new Response('{}'));
      await api.flush();
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    // A late response to Pink cannot change the rollback target after Plum succeeded.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    await act(() => api.chooseTheme('vault'));
    expect(html().dataset.theme).toBe('plum');
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it('rolls a failed pagehide save back to the earlier PUT if that PUT succeeded first', async () => {
    const { api } = mount();
    const first = Promise.withResolvers<Response>();
    const last = Promise.withResolvers<Response>();
    vi.mocked(fetch).mockReturnValueOnce(first.promise).mockReturnValueOnce(last.promise);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => { void api.chooseTheme('pink'); });
    await act(() => api.chooseTheme('plum', deferred));
    window.dispatchEvent(new Event('pagehide'));
    await act(async () => {
      first.resolve(new Response('{}'));
      await first.promise;
      last.reject(new Error('offline'));
      await api.flush();
    });
    expect(html().dataset.theme).toBe('pink');
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it('skips writing an equivalent full preference on mount, regardless of JSON key order', () => {
    localStorage.setItem(THEME_CACHE_KEY, '{"mode":"light","theme":"vault","userId":7}');
    const write = vi.spyOn(localStorage, 'setItem');
    mount();
    expect(write).not.toHaveBeenCalled();
    expect(html().dataset.theme).toBe('vault');
  });

  it('retains a deferred local pick through another tab’s update and still sends it', async () => {
    const view = mount();
    await act(() => view.api.chooseTheme('pink', deferred));
    receive('{"theme":"plum","mode":"dark","userId":7}');
    expect(html().dataset.theme).toBe('pink');
    await advance(400);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('/api/user-preferences', expect.objectContaining({
      body: JSON.stringify({ key: 'ui:theme', value: { theme: 'pink', mode: 'light' } }),
    }));
    receive('{"theme":"plum","mode":"dark","userId":7}');
    expect(html().dataset).toMatchObject({ theme: 'plum', mode: 'dark' });
  });

  it('ignores storage while a PUT is in flight and adopts updates once idle again', async () => {
    const view = mount();
    const saving = Promise.withResolvers<Response>();
    vi.mocked(fetch).mockReturnValueOnce(saving.promise);
    await act(async () => { void view.api.chooseTheme('pink'); });
    expect(fetch).toHaveBeenCalledTimes(1);
    receive('{"theme":"plum","mode":"dark","userId":7}');
    expect(view.api.theme).toEqual({ theme: 'pink', mode: 'light' });
    await act(async () => {
      saving.resolve(new Response('{}'));
      await view.api.flush();
    });
    receive('{"theme":"plum","mode":"dark","userId":7}');
    expect(view.api.theme).toEqual({ theme: 'plum', mode: 'dark' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([null, 'not JSON', '{"theme":"bad","mode":"dark"}'])('paints default chrome during auth for cache %j', (raw) => {
    function Loading() {
      useCachedTheme();
      return null;
    }
    if (raw !== null) localStorage.setItem(THEME_CACHE_KEY, raw);
    const { unmount } = render(<Loading />);
    expect(html().dataset.theme).toBeUndefined();
    expect(html().dataset.mode).toBeUndefined();
    expect(html().dataset.chrome).toBe('dark');
    unmount();
    expect(html().dataset.chrome).toBeUndefined();
  });

  it('prints the same look in light synchronously and restores dark without persisting print mode', async () => {
    const { api } = mount();
    receive('{"theme":"mineral","mode":"dark","userId":7}');
    const write = vi.spyOn(localStorage, 'setItem');
    window.dispatchEvent(new Event('beforeprint'));
    expect(html().dataset.mode).toBeUndefined();
    expect(html().dataset).toMatchObject({ theme: 'mineral', chrome: 'light' });
    window.dispatchEvent(new Event('afterprint'));
    expect(html().dataset).toMatchObject({ theme: 'mineral', mode: 'dark', chrome: 'dark' });
    await api.flush();
    expect(write).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
