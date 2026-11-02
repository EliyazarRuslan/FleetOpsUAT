// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import { ThemeContext } from '@/components/providers/useTheme';
import type { ThemeMode } from '@/lib/theme/theme';
import { ThemePicker } from './ThemePicker';

afterEach(cleanup);

function setup(palette: 'paper-gold' | 'teal-slate' = 'paper-gold', mode: ThemeMode = 'light') {
  const choosePalette = vi.fn(async () => {});
  const chooseMode = vi.fn(async () => {});
  render(
    <OverlayProvider>
      <ThemeContext.Provider value={{ theme: { palette, mode }, choosePalette, chooseMode }}>
        <ThemePicker />
      </ThemeContext.Provider>
    </OverlayProvider>,
  );
  return { choosePalette, chooseMode };
}

describe('ThemePicker', () => {
  it('labels the trigger with the current palette and opens a dialog', () => {
    setup('teal-slate');
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Teal slate' }));
    expect(screen.getByRole('dialog', { name: 'Theme' })).toBeTruthy();
    expect(screen.getAllByRole('radio', { name: /./ }).filter((r) => r.closest('[aria-label="Palette"]'))).toHaveLength(12);
  });
  it('marks the current palette checked and chooses on click', () => {
    const { choosePalette } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Paper gold' }));
    expect(screen.getByRole('radio', { name: 'Paper gold' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Ruby wine' }));
    expect(choosePalette).toHaveBeenCalledWith('ruby-wine');
  });
  it('moves focus with arrow keys across the 4-column grid', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Paper gold' }));
    const first = screen.getByRole('radio', { name: 'Paper gold' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Graphite' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Ruby wine' }));
  });
  it('selects Dark and System through chooseMode', () => {
    const { chooseMode } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Paper gold' }));
    const dark = screen.getByRole('radio', { name: 'Dark' });
    expect(dark.getAttribute('aria-disabled')).toBeNull();
    expect(screen.queryByText('soon')).toBeNull();
    fireEvent.click(dark);
    expect(chooseMode).toHaveBeenCalledWith('dark');
    fireEvent.click(screen.getByRole('radio', { name: 'System' }));
    expect(chooseMode).toHaveBeenCalledWith('system');
  });
  it('marks the current mode checked', () => {
    setup('paper-gold', 'dark');
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Paper gold · Dark' }));
    const modes = screen.getAllByRole('radio').filter((r) => r.closest('[aria-label="Mode"]'));
    expect(modes.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
  });
  it('opens with focus on the checked mode, keeping the roving tabindex intact', () => {
    setup('paper-gold', 'dark');
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Paper gold · Dark' }));
    const modes = screen.getAllByRole('radio').filter((r) => r.closest('[aria-label="Mode"]'));
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Dark' }));
    expect(modes.map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
  });
  it('moves focus across modes with arrow keys, wrapping', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Paper gold' }));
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
    setup('teal-slate', 'system');
    expect(screen.getByRole('button', { name: 'Theme: Teal slate · System' })).toBeTruthy();
  });
  it('resets to paper gold and closes on Escape', () => {
    const { choosePalette } = setup('teal-slate');
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Teal slate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset to Paper gold' }));
    expect(choosePalette).toHaveBeenCalledWith('paper-gold');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('returns focus to the trigger on Escape', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame'] });
    try {
      setup();
      const trigger = screen.getByRole('button', { name: 'Theme: Paper gold' });
      fireEvent.click(trigger);
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
      vi.advanceTimersToNextFrame();
      expect(document.activeElement).toBe(trigger);
    } finally {
      vi.useRealTimers();
    }
  });
});
