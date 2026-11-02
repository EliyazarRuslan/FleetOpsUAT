// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import { PageSearch } from './PageSearch';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('../useVisibleNav', () => ({
  useVisibleNav: () => [
    { href: '/fleet', label: 'Fleet', icon: '' },
    { href: '/breakdown-roster', label: 'Breakdown Roster', icon: '' },
    { href: '/recoveries', label: 'Recovery & Breakdown', icon: '' },
  ],
}));

beforeEach(() => { vi.useFakeTimers({ toFake: ['requestAnimationFrame'] }); });
afterEach(() => { cleanup(); push.mockReset(); vi.useRealTimers(); });

const renderSearch = () => render(<OverlayProvider><PageSearch userRoles={[]} /></OverlayProvider>);

describe('PageSearch', () => {
  it('focuses on Cmd/Ctrl+K', () => {
    renderSearch();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Search pages' }));
  });
  it('also focuses on Ctrl+K', () => {
    renderSearch();
    fireEvent.keyDown(window, { key: 'K', ctrlKey: true });
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Search pages' }));
  });
  it('ignores Shift+Cmd+K and Alt+Cmd+K', () => {
    renderSearch();
    fireEvent.keyDown(window, { key: 'k', metaKey: true, shiftKey: true });
    fireEvent.keyDown(window, { key: 'k', metaKey: true, altKey: true });
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).not.toBe(screen.getByRole('combobox', { name: 'Search pages' }));
  });
  it('does not throw on a keydown without a key', () => {
    renderSearch();
    expect(() => {
      const event = new KeyboardEvent('keydown', { metaKey: true });
      Object.defineProperty(event, 'key', { value: undefined });
      window.dispatchEvent(event);
    }).not.toThrow();
  });
  it('closes the listbox on blur but keeps the query', () => {
    renderSearch();
    const box = screen.getByRole('combobox', { name: 'Search pages' }) as HTMLInputElement;
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'brea' } });
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.blur(box);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(box.value).toBe('brea');
  });
  it('shows only visible pages and navigates on Enter', () => {
    renderSearch();
    const box = screen.getByRole('combobox', { name: 'Search pages' });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'brea' } });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Breakdown Roster', 'Recovery & Breakdown']);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/recoveries');
  });
  it('shows an empty state and clears on Escape', () => {
    renderSearch();
    const box = screen.getByRole('combobox', { name: 'Search pages' }) as HTMLInputElement;
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(screen.getByRole('status').textContent).toBe('No matching pages');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(box.getAttribute('aria-expanded')).toBe('false');
    expect(box.getAttribute('aria-controls')).toBeNull();
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(box.value).toBe('');
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
