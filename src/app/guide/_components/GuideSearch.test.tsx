/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { GuideModule } from '../_content/types';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/guide',
}));

const fixture = vi.hoisted((): GuideModule => ({
  slug: 'incentives',
  href: '/incentives',
  title: 'Incentives',
  group: 'finance',
  purpose: 'See what each runner earned',
  whoUsesIt: 'Finance',
  tour: [],
  recipes: [],
  terms: [],
  watchOut: [],
}));
vi.mock('../_content/registry', () => ({ GUIDE_MODULES: [fixture] }));

import GuideSearch from './GuideSearch';

afterEach(() => {
  cleanup();
  push.mockReset();
});

const openWithCtrlK = () => fireEvent.keyDown(window, { key: 'k', ctrlKey: true });

describe('GuideSearch', () => {
  it('opens on Ctrl+K', () => {
    render(<GuideSearch />);
    expect(screen.queryByRole('dialog')).toBeNull();
    openWithCtrlK();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('shows "No matches" for a query with no hits', () => {
    render(<GuideSearch />);
    openWithCtrlK();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zzzz' } });
    expect(screen.getByText(/No matches/)).toBeInTheDocument();
  });

  it('navigates to the first result on Enter', () => {
    render(<GuideSearch />);
    openWithCtrlK();
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'incentives' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/guide/incentives');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('moves the active result with the arrow keys', () => {
    render(<GuideSearch />);
    openWithCtrlK();
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'you' } });
    const options = screen.getAllByRole('option');
    expect(options.length).toBeGreaterThan(1);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps focus inside the dialog on Tab', () => {
    render(<GuideSearch />);
    openWithCtrlK();
    const input = screen.getByRole('combobox');
    expect(input).toHaveFocus();
    const notPrevented = fireEvent.keyDown(input, { key: 'Tab' });
    expect(notPrevented).toBe(false);
    fireEvent.keyDown(input, { key: 'Tab', shiftKey: true });
    expect(input).toHaveFocus();
  });

  it('closes on Escape', () => {
    render(<GuideSearch />);
    openWithCtrlK();
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not throw on regex characters', () => {
    render(<GuideSearch />);
    openWithCtrlK();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '(*\\' } });
    expect(screen.getByText(/No matches/)).toBeInTheDocument();
  });

  it('returns focus to the original opener even if Ctrl+K is pressed while open', () => {
    render(
      <>
        <button type="button">opener</button>
        <GuideSearch />
      </>,
    );
    const opener = screen.getByRole('button', { name: 'opener' });
    opener.focus();
    openWithCtrlK();
    expect(screen.getByRole('combobox')).toHaveFocus();
    openWithCtrlK();
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    expect(opener).toHaveFocus();
  });

  it('locks page scroll while open and restores it on close', () => {
    document.body.style.overflow = 'auto';
    render(<GuideSearch />);
    openWithCtrlK();
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    expect(document.body.style.overflow).toBe('auto');
    document.body.style.overflow = '';
  });
});
