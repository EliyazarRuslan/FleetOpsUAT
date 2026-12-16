// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import { ThemeContext } from '@/components/providers/useTheme';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { CspStyleProvider } from '@/components/security/CspStyleProvider';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';
import { THEME_PREVIEWS } from '@/lib/theme/previews.generated';
import type { ThemeId } from '@/lib/theme/recipes';
import type { ThemeMode } from '@/lib/theme/theme';
import { ThemePicker } from './ThemePicker';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup(theme: ThemeId = 'charcoal', mode: ThemeMode = 'light') {
  const chooseTheme = vi.fn(async () => {});
  const chooseMode = vi.fn(async () => {});
  const flush = vi.fn(async () => {});
  const behind = vi.fn();
  render(
    <CspStyleProvider nonce="picker-test">
      <OverlayProvider>
        <ThemeContext.Provider value={{ theme: { theme, mode }, resolvedMode: mode === 'light' ? 'light' : 'dark', chooseTheme, chooseMode, flush }}>
          <ThemePicker />
          <button onClick={behind}>Page action</button>
        </ThemeContext.Provider>
      </OverlayProvider>
    </CspStyleProvider>,
  );
  const trigger = screen.getByRole('button', { name: /^Theme:/ });
  return { trigger, chooseTheme, chooseMode, flush, behind };
}

describe('ThemePicker', () => {
  it.each([
    ['light', 'Light'], ['dark', 'Dark'], ['system', 'Match system'],
  ] as const)('names the look and %s mode and opens a non-modal dialog on the checked mode', (mode, label) => {
    const { trigger } = setup('vault', mode);
    expect(trigger).toHaveAccessibleName(`Theme: Vault green, ${label}. Choose a theme.`);
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const panel = screen.getByRole('dialog', { name: 'Appearance and theme' });
    expect(panel).toHaveAttribute('data-theme-panel');
    expect(panel).toHaveAttribute('tabindex', '-1');
    expect(panel).not.toHaveAttribute('aria-modal', 'true');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-controls', panel.id);
    expect(screen.getByRole('radio', { name: label, checked: true })).toHaveFocus();
  });

  it('cycles without animation and flushes once on Escape, returning focus to the trigger', () => {
    const { trigger, chooseTheme, flush } = setup();
    fireEvent.click(trigger);
    screen.getByRole('radio', { name: 'Goldbell charcoal' }).focus();
    for (let i = 0; i < 3; i++) fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(chooseTheme.mock.calls).toEqual(['materialist', 'vault', 'pink'].map(id => [id, { animate: false, defer: true }]));
    expect(screen.getByRole('radio', { name: 'Blush pink' })).toHaveFocus();
    expect(flush).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(flush).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.querySelector('[data-theme-panel]')).toBeNull();
  });

  it('sends just the final combined choice through the provider when closed', async () => {
    installLocalStorageStub();
    const put = vi.fn<typeof fetch>().mockResolvedValue(new Response());
    vi.stubGlobal('fetch', put);
    render(<OverlayProvider><ThemeProvider initial={{ theme: 'charcoal', mode: 'light' }}><ThemePicker /></ThemeProvider></OverlayProvider>);
    fireEvent.click(screen.getByRole('button', { name: /^Theme:/ }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    screen.getByRole('radio', { name: 'Goldbell charcoal' }).focus();
    for (let i = 0; i < 6; i++) fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'Dusk plum' })).toBeChecked();
    expect(put).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await Promise.resolve();
    expect(put).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(put.mock.calls[0][1]?.body)).value).toEqual({ theme: 'plum', mode: 'dark' });
  });

  it('saves pointer choices immediately and stays open without a backdrop or reset footer', () => {
    const { trigger, chooseTheme, chooseMode, flush } = setup();
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('radio', { name: 'Blush pink' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Match system' }));
    expect(chooseTheme).toHaveBeenCalledWith('pink');
    expect(chooseMode).toHaveBeenCalledWith('system');
    expect(flush).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(document.querySelector('.fixed.inset-0')).toBeNull();
    expect(screen.queryByText(/Reset to/)).toBeNull();
  });

  it('lets the page scroll, then closes on outside pointer-down without consuming the click', () => {
    const { trigger, behind, flush } = setup();
    fireEvent.click(trigger);
    const page = screen.getByRole('button', { name: 'Page action' });
    fireEvent.wheel(page);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.pointerDown(page);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(page);
    expect(behind).toHaveBeenCalledOnce();
    expect(flush).toHaveBeenCalledOnce();
  });

  it('does not reopen when pressing the trigger moves focus before click', () => {
    const { trigger, flush } = setup();
    fireEvent.click(trigger);
    fireEvent.pointerDown(trigger);
    act(() => trigger.focus());
    fireEvent.click(trigger);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(flush).toHaveBeenCalledOnce();
  });

  it.each([true, false])('closes on Tab leaving the panel (shift=%s) without trapping focus', shiftKey => {
    const { trigger, flush } = setup();
    fireEvent.click(trigger);
    if (!shiftKey) {
      fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
      screen.getByRole('radio', { name: 'Goldbell charcoal' }).focus();
      expect(flush).not.toHaveBeenCalled();
    }
    const next = shiftKey ? trigger : screen.getByRole('button', { name: 'Page action' });
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey });
    act(() => next.focus());
    expect(next).toHaveFocus();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(flush).toHaveBeenCalledOnce();
  });

  it('uses generated previews in the resolved system mode through nonced CSS', () => {
    const { trigger } = setup('vault', 'system');
    fireEvent.click(trigger);
    const preview = screen.getByRole('radio', { name: 'Vault green' }).closest('label')!.querySelector('.tp-mini')!;
    expect(screen.getByRole('dialog').querySelector('[style]')).toBeNull();
    const styles = getComputedStyle(preview);
    for (const [key, value] of Object.entries(THEME_PREVIEWS.vault.dark)) {
      expect(styles.getPropertyValue('--tp-' + key)).toBe(key === 'radius' ? value + 'px' : value);
    }
    expect(document.head.querySelector('style[nonce="picker-test"]')).toBeTruthy();
  });
});
