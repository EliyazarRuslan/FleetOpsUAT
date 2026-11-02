// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

afterEach(() => { cleanup(); push.mockReset(); });

const renderSearch = () => render(<OverlayProvider><PageSearch userRoles={[]} /></OverlayProvider>);

describe('PageSearch', () => {
  it('focuses on Cmd/Ctrl+K', () => {
    renderSearch();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Search pages' }));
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
    expect(screen.getByText('No matching pages')).toBeTruthy();
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(box.value).toBe('');
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
