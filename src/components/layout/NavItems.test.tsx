// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NavList } from './NavItems';

vi.mock('next/navigation', () => ({ usePathname: () => '/fleet' }));
vi.mock('./useVisibleNav', () => ({ useVisibleNav: () => [
  { href: '/fleet', label: 'Fleet', icon: '', group: 'fleet' },
  { href: '/workshop', label: 'Workshop', icon: '', group: 'today' },
] }));
beforeEach(() => vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('navigation discovery', () => {
  it('searches only visible pages and provides a clearable empty state', () => {
    render(<NavList userRoles={[]} />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a page' }), { target: { value: 'settings' } });
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByText('No matching pages')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear page search' }));
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });
  it('reveals a search match in a collapsed group, then restores collapse', () => {
    render(<NavList userRoles={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.queryByRole('link', { name: 'Workshop' })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' WORK ' } });
    expect(screen.getByRole('link', { name: 'Workshop' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear page search' }));
    expect(screen.queryByRole('link', { name: 'Workshop' })).toBeNull();
  });
});

describe('collapsed sidebar', () => {
  it('keeps group dividers between groups', () => {
    render(<NavList userRoles={[]} collapsed />);
    expect(screen.getAllByRole('separator')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Today' })).toBeNull();
  });
  it('keeps a search icon that opens a page finder', () => {
    render(<NavList userRoles={[]} collapsed />);
    expect(screen.queryByRole('searchbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Find a page' }));
    const box = screen.getByRole('searchbox', { name: 'Find a page' });
    fireEvent.change(box, { target: { value: 'work' } });
    const finder = screen.getByRole('region', { name: 'Find a page' });
    expect(within(finder).getAllByRole('link').map((a) => a.textContent)).toEqual(['Workshop']);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});

