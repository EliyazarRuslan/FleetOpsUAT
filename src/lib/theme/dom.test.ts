// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyMode, clearMode, resolveMode, watchSystemMode } from './dom';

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
  delete html().dataset.mode;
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

describe('applyMode / clearMode', () => {
  it('sets data-mode only for dark', () => {
    applyMode('dark');
    expect(html().dataset.mode).toBe('dark');
    applyMode('light');
    expect(html().dataset.mode).toBeUndefined();
  });
  it('clearMode removes the attribute', () => {
    applyMode('dark');
    clearMode();
    expect(html().dataset.mode).toBeUndefined();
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
