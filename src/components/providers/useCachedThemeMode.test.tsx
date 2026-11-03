// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MODE_CACHE_KEY } from '@/lib/theme/dom';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';
import { useCachedThemeMode } from './useCachedThemeMode';

function Probe() {
  useCachedThemeMode();
  return null;
}

const html = () => document.documentElement;

beforeEach(() => { installLocalStorageStub(); });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  delete html().dataset.mode;
});

describe('useCachedThemeMode', () => {
  it('applies a cached dark mode before the theme arrives and clears it on unmount', () => {
    localStorage.setItem(MODE_CACHE_KEY, 'dark');
    const { unmount } = render(<Probe />);
    expect(html().dataset.mode).toBe('dark');
    unmount();
    expect(html().dataset.mode).toBeUndefined();
  });
  it('does nothing without a cached dark mode', () => {
    localStorage.setItem(MODE_CACHE_KEY, 'light');
    render(<Probe />);
    expect(html().dataset.mode).toBeUndefined();
  });
  it('ignores junk and storage errors', () => {
    localStorage.setItem(MODE_CACHE_KEY, '<script>');
    render(<Probe />);
    expect(html().dataset.mode).toBeUndefined();
    cleanup();
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => render(<Probe />)).not.toThrow();
    expect(html().dataset.mode).toBeUndefined();
  });
});
