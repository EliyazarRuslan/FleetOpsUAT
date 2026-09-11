// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NavList } from './NavItems';

vi.mock('next/navigation', () => ({ usePathname: () => '/fleet' }));
vi.mock('./useVisibleNav', () => ({ useVisibleNav: () => [
  { href: '/fleet', label: 'Fleet', icon: '', group: 'core' },
  { href: '/workshop', label: 'Workshop', icon: '', group: 'operations' },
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
    fireEvent.click(screen.getByRole('button', { name: 'Operations' }));
    expect(screen.queryByRole('link', { name: 'Workshop' })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' WORK ' } });
    expect(screen.getByRole('link', { name: 'Workshop' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear page search' }));
    expect(screen.queryByRole('link', { name: 'Workshop' })).toBeNull();
  });
});
