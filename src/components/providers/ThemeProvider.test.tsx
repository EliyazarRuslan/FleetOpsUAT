// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { ThemeProvider } from './ThemeProvider';
import { useTheme } from './useTheme';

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

const html = () => document.documentElement;

beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => new Response('{"success":true}', { status: 200 }))));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toast.mockReset(); delete html().dataset.palette; });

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
});
