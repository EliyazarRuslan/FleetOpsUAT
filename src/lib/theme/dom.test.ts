// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';
import { THEMES } from './recipes';
import { applyLook, cacheTheme, clearLook, effectiveTheme, isTouchFirstDevice, readCachedTheme, resolveMode, watchSystemMode } from './dom';

const html = () => document.documentElement;

function mockMatchMedia(initial: boolean) {
  let listener: ((event: { matches: boolean }) => void) | null = null;
  const mql = {
    matches: initial,
    addEventListener: vi.fn((_type: string, fn: (event: { matches: boolean }) => void) => { listener = fn; }),
    removeEventListener: vi.fn(() => { listener = null; }),
  };
  vi.stubGlobal('matchMedia', vi.fn(() => mql));
  return {
    mql,
    emit(matches: boolean) {
      mql.matches = matches;
      listener?.({ matches });
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'startViewTransition');
  vi.unstubAllGlobals();
  clearLook();
});

describe('resolveMode', () => {
  it('passes light and dark through', () => {
    expect(resolveMode('light', true)).toBe('light');
    expect(resolveMode('dark', false)).toBe('dark');
  });
  it('resolves system from the OS preference', () => {
    expect(resolveMode('system', true)).toBe('dark');
    expect(resolveMode('system', false)).toBe('light');
  });
});

describe('applyLook / clearLook', () => {
  it('cleans up a previous dark look when switching to the light default', () => {
    applyLook({ theme: 'mineral', mode: 'dark' });
    expect(html().dataset).toMatchObject({ theme: 'mineral', mode: 'dark', chrome: 'dark' });
    applyLook({ theme: 'charcoal', mode: 'light' });
    expect(html().dataset.chrome).toBe('dark');
    expect(html().hasAttribute('data-theme')).toBe(false);
    expect(html().hasAttribute('data-mode')).toBe(false);
  });
  it('mineral in light has light chrome', () => {
    applyLook({ theme: 'mineral', mode: 'light' });
    expect(html().dataset.chrome).toBe('light');
  });
  it('clearLook removes all three attributes', () => {
    applyLook({ theme: 'vault', mode: 'dark' });
    clearLook();
    for (const key of ['theme', 'mode', 'chrome']) expect(html().dataset[key]).toBeUndefined();
  });
});

describe('watchSystemMode', () => {
  it('reports the current preference and follows changes until unsubscribed', () => {
    const media = mockMatchMedia(true);
    const onChange = vi.fn();
    const stop = watchSystemMode(onChange);
    expect(window.matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)');
    media.emit(false);
    expect(onChange).toHaveBeenLastCalledWith(false);
    stop();
    expect(media.mql.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
  });
  it('is a no-op without matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(() => watchSystemMode(() => {})()).not.toThrow();
  });
});

describe('theme cache', () => {
  it('migrates the mode hint on first write and keeps the full preference', () => {
    installLocalStorageStub();
    localStorage.setItem('fleetops:theme-mode', 'dark');
    expect(readCachedTheme()).toEqual({ theme: 'charcoal', mode: 'dark' });
    expect(readCachedTheme(7)).toBeNull();
    const pref = { theme: 'vault', mode: 'system', festive: 'off' } as const;
    cacheTheme(pref, 7);
    expect(localStorage.getItem('fleetops:theme-mode')).toBeNull();
    expect(localStorage.getItem('fleetops:theme')).toBe(JSON.stringify({ ...pref, userId: 7 }));
    expect(readCachedTheme()).toEqual(pref);
  });
  it('uses unowned data for pre-paint only and updates ownership even for identical preferences', () => {
    installLocalStorageStub();
    const pref = { theme: 'vault', mode: 'dark' } as const;
    localStorage.setItem('fleetops:theme', JSON.stringify(pref));
    expect(readCachedTheme()).toEqual(pref);
    expect(readCachedTheme(7)).toBeNull();
    cacheTheme(pref, 7);
    expect(readCachedTheme(7)).toEqual(pref);
    expect(readCachedTheme(8)).toBeNull();
    cacheTheme(pref, 8);
    expect(readCachedTheme(8)).toEqual(pref);
    expect(readCachedTheme(7)).toBeNull();
  });
  it('rejects junk without falling back to a stale mode and tolerates blocked reads', () => {
    installLocalStorageStub();
    localStorage.setItem('fleetops:theme-mode', 'dark');
    for (const value of ['', 'null', 'bad', '{"theme":"bad","mode":"dark"}']) {
      localStorage.setItem('fleetops:theme', value);
      expect(readCachedTheme()).toBeNull();
    }
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    expect(readCachedTheme()).toBeNull();
  });
});

describe('switching looks', () => {
  function transitions() {
    const start = vi.fn((swap: () => void) => swap());
    Object.defineProperty(document, 'startViewTransition', { configurable: true, value: start });
    return start;
  }

  it('freezes transitions for two frames after the most recent mode change', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
    const tick = () => frames.splice(0).forEach((callback) => callback(0));
    const start = transitions();
    applyLook({ theme: 'pink', mode: 'dark' });
    expect(html().hasAttribute('data-theme-swapping')).toBe(true);
    tick();
    applyLook({ theme: 'vault', mode: 'light' });
    tick();
    expect(html().hasAttribute('data-theme-swapping')).toBe(true);
    tick();
    expect(html().hasAttribute('data-theme-swapping')).toBe(false);
    expect(start).not.toHaveBeenCalled();
  });

  it('cross-fades a same-mode change only when allowed and the look changes', () => {
    const start = transitions();
    applyLook({ theme: 'pink', mode: 'light' });
    expect(html().dataset.theme).toBe('pink');
    applyLook({ theme: 'pink', mode: 'light' });
    applyLook({ theme: 'vault', mode: 'light' }, { animate: false });
    expect(html().dataset.theme).toBe('vault');
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('handles a skipped transition without losing the new look', () => {
    const ready = Promise.reject(new DOMException('Skipped', 'AbortError'));
    const caught = vi.spyOn(ready, 'catch');
    transitions().mockImplementation(swap => { swap(); return { ready }; });
    applyLook({ theme: 'pink', mode: 'light' });
    expect(caught).toHaveBeenCalledWith(expect.any(Function));
    expect(html().dataset.theme).toBe('pink');
  });

  it('never cross-fades under reduced motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' }));
    const start = transitions();
    applyLook({ theme: 'pink', mode: 'light' });
    expect(start).not.toHaveBeenCalled();
    expect(html().dataset.theme).toBe('pink');
  });

  it('ignores stale transition callbacks after a new pick or cleanup', () => {
    const start = transitions().mockImplementation(() => {});
    applyLook({ theme: 'pink', mode: 'light' });
    expect(html().dataset.theme).toBeUndefined();
    applyLook({ theme: 'vault', mode: 'light' }, { animate: false });
    start.mock.calls[0][0]();
    expect(html().dataset.theme).toBe('vault');
    applyLook({ theme: 'plum', mode: 'light' });
    clearLook();
    start.mock.calls[1][0]();
    expect(html().dataset.theme).toBeUndefined();
  });

  it('recognises coarse pointers and touch-first Macs', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }));
    expect(isTouchFirstDevice()).toBe(true);
    mockMatchMedia(false);
    vi.stubGlobal('navigator', { platform: 'MacIntel', maxTouchPoints: 2 });
    expect(isTouchFirstDevice()).toBe(true);
    vi.stubGlobal('navigator', { platform: 'MacIntel', maxTouchPoints: 1 });
    expect(isTouchFirstDevice()).toBe(false);
  });

  it('keeps desktop-only looks off touch-first devices without changing the preference', () => {
    const entry = THEMES.find(({ id }) => id === 'vault')!;
    const pref = { theme: 'vault', mode: 'dark' } as const;
    try {
      entry.desktopOnly = true;
      expect(effectiveTheme(pref, true)).toBe('charcoal');
      expect(effectiveTheme(pref, false)).toBe('vault');
    } finally {
      delete entry.desktopOnly;
    }
  });
});
