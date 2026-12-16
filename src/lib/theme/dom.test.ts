// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyLook, clearLook, resolveMode, watchSystemMode } from './dom';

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
