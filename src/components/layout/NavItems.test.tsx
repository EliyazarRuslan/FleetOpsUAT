// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NavList } from './NavItems';
import Sidebar from './Sidebar';

const nav = vi.hoisted(() => ({ pathname: '/fleet' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));
vi.mock('./useVisibleNav', () => ({ useVisibleNav: () => [
  { href: '/fleet', label: 'Fleet', icon: '', group: 'fleet' },
  { href: '/workshop', label: 'Workshop', icon: '', group: 'today' },
] }));
beforeEach(() => vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); nav.pathname = '/fleet'; });

describe('active navigation', () => {
  it('opens the destination group on each pathname change but lets users collapse it again', () => {
    const { rerender } = render(<NavList userRoles={[]} />);
    const today = screen.getByRole('button', { name: 'Today' });
    fireEvent.click(today);
    expect(today.getAttribute('aria-expanded')).toBe('false');
    nav.pathname = '/workshop';
    rerender(<NavList userRoles={[]} />);
    expect(today.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(today);
    rerender(<NavList userRoles={[]} />);
    expect(today.getAttribute('aria-expanded')).toBe('false');
    nav.pathname = '/workshop/42';
    rerender(<NavList userRoles={[]} />);
    expect(today.getAttribute('aria-expanded')).toBe('true');
  });

  it('reveals the active page on load despite a saved collapse, keeping other groups closed', () => {
    vi.stubGlobal('localStorage', { getItem: () => '["fleet","today"]', setItem: vi.fn() });
    render(<NavList userRoles={[]} />);
    expect(screen.getByRole('button', { name: 'Fleet' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Today' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('scrolls the newly revealed current link into view without scrolling on ordinary renders', () => {
    const { rerender } = render(<NavList userRoles={[]} />);
    const workshop = screen.getByRole('link', { name: 'Workshop' });
    const scroll = vi.fn();
    workshop.scrollIntoView = scroll;
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    nav.pathname = '/workshop';
    rerender(<NavList userRoles={[]} />);
    expect(workshop.getAttribute('aria-current')).toBe('page');
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    rerender(<NavList userRoles={[]} />);
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it('clears the previous page filter when it would hide the new destination', () => {
    const { rerender } = render(<NavList userRoles={[]} />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'fleet' } });
    nav.pathname = '/workshop';
    rerender(<NavList userRoles={[]} />);
    expect(screen.getByRole('link', { name: 'Workshop' }).getAttribute('aria-current')).toBe('page');
  });

  it('keeps both labels at the medium link weight', () => {
    render(<NavList userRoles={[]} />);
    for (const link of screen.getAllByRole('link')) {
      expect(link.classList.contains('font-medium')).toBe(true);
      expect(link.querySelector('.font-semibold')).toBeNull();
    }
  });

  it('bounds scrolling to the sidebar navigation', () => {
    render(<Sidebar userRoles={[]} collapsed={false} />);
    expect([...screen.getByRole('navigation').classList]).toEqual(expect.arrayContaining(['min-h-0', 'overscroll-contain']));
  });
});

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

