// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import { ThemeContext } from '@/components/providers/useTheme';
import type { ThemeMode } from '@/lib/theme/theme';
import { LookTiles } from './LookTiles';
import { ThemePicker } from './ThemePicker';

afterEach(cleanup);

function setup(theme: 'charcoal' | 'mineral' = 'charcoal', mode: ThemeMode = 'light') {
  const chooseTheme = vi.fn(async () => {});
  const chooseMode = vi.fn(async () => {});
  render(
    <OverlayProvider>
      <ThemeContext.Provider value={{ theme: { theme, mode }, resolvedMode: mode === 'dark' ? 'dark' : 'light', chooseTheme, chooseMode, flush: async () => {} }}>
        <ThemePicker />
      </ThemeContext.Provider>
    </OverlayProvider>,
  );
  return { chooseTheme, chooseMode };
}

describe('ThemePicker', () => {
  it('labels the trigger with the current theme and opens a dialog', () => {
    setup('mineral');
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Mineral teal' }));
    expect(screen.getByRole('dialog', { name: 'Theme' })).toBeTruthy();
    expect(screen.getAllByRole('radio', { name: /./ }).filter((r) => r.closest('[aria-label="Look"]'))).toHaveLength(7);
  });
  it('marks the current theme checked and chooses on click', () => {
    const { chooseTheme } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Goldbell charcoal' }));
    expect(screen.getByRole('radio', { name: 'Goldbell charcoal' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Blush pink' }));
    expect(chooseTheme).toHaveBeenCalledWith('pink');
  });
  it('moves focus with arrow keys across the look list', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Goldbell charcoal' }));
    const first = screen.getByRole('radio', { name: 'Goldbell charcoal' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Materialist brass' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Vault green' }));
  });
  it('moves the look tab stop when the provider reverts a selection', () => {
    const { rerender } = render(<LookTiles value="mineral" onChange={() => {}} />);
    const mineral = screen.getByRole('radio', { name: 'Mineral teal' });
    expect(mineral.tabIndex).toBe(0);
    rerender(<LookTiles value="charcoal" onChange={() => {}} />);
    expect(mineral.tabIndex).toBe(-1);
    expect(screen.getByRole('radio', { name: 'Goldbell charcoal' }).tabIndex).toBe(0);
  });
  it('selects Dark and System through chooseMode', () => {
    const { chooseMode } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Goldbell charcoal' }));
    const dark = screen.getByRole('radio', { name: 'Dark' });
    expect(dark.getAttribute('aria-disabled')).toBeNull();
    expect(screen.queryByText('soon')).toBeNull();
    fireEvent.click(dark);
    expect(chooseMode).toHaveBeenCalledWith('dark');
    fireEvent.click(screen.getByRole('radio', { name: 'System' }));
    expect(chooseMode).toHaveBeenCalledWith('system');
  });
  it('marks the current mode checked', () => {
    setup('charcoal', 'dark');
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Goldbell charcoal · Dark' }));
    const modes = screen.getAllByRole('radio').filter((r) => r.closest('[aria-label="Mode"]'));
    expect(modes.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
  });
  it('opens with focus on the checked mode, keeping the roving tabindex intact', () => {
    setup('charcoal', 'dark');
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Goldbell charcoal · Dark' }));
    const modes = screen.getAllByRole('radio').filter((r) => r.closest('[aria-label="Mode"]'));
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Dark' }));
    expect(modes.map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
  });
  it('moves focus across modes with arrow keys, wrapping', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Goldbell charcoal' }));
    const light = screen.getByRole('radio', { name: 'Light' });
    light.focus();
    fireEvent.keyDown(light, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Dark' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'System' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(light);
    fireEvent.keyDown(light, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'System' }));
  });
  it('appends the mode to the trigger label when not light', () => {
    setup('mineral', 'system');
    expect(screen.getByRole('button', { name: 'Theme: Mineral teal · System' })).toBeTruthy();
  });
  it('omits the legacy heading and reset action and closes on Escape', () => {
    setup('mineral');
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Mineral teal' }));
    expect(screen.queryByText('Palette')).toBeNull();
    expect(screen.queryByRole('button', { name: /Reset/ })).toBeNull();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('returns focus to the trigger on Escape', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame'] });
    try {
      setup();
      const trigger = screen.getByRole('button', { name: 'Theme: Goldbell charcoal' });
      fireEvent.click(trigger);
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
      vi.advanceTimersToNextFrame();
      expect(document.activeElement).toBe(trigger);
    } finally {
      vi.useRealTimers();
    }
  });
});
