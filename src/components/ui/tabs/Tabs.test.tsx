// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Tabs from './Tabs';
import TabsMoreMenu from './TabsMoreMenu';

const ITEMS = [
  { id: 'a', label: 'Alpha' },
  { id: 'b', label: 'Bravo', count: 3, countTone: 'danger' as const },
  { id: 'c', label: 'Charlie', count: 0, countTone: 'danger' as const },
];

afterEach(cleanup);

describe('Tabs', () => {
  it('renders a labelled tablist with the active tab selected', () => {
    render(<Tabs items={ITEMS} value="b" onChange={() => undefined} ariaLabel="Sections" />);
    expect(screen.getByRole('tablist', { name: 'Sections' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Bravo/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /Alpha/ }).getAttribute('aria-selected')).toBe('false');
  });

  it('calls onChange on click', () => {
    const onChange = vi.fn();
    render(<Tabs items={ITEMS} value="a" onChange={onChange} ariaLabel="Sections" />);
    fireEvent.click(screen.getByRole('tab', { name: /Charlie/ }));
    expect(onChange).toHaveBeenCalledWith('c');
  });

  it('moves selection with arrow keys, wrapping around', () => {
    const onChange = vi.fn();
    render(<Tabs items={ITEMS} value="a" onChange={onChange} ariaLabel="Sections" />);
    fireEvent.keyDown(screen.getByRole('tab', { name: /Alpha/ }), { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenCalledWith('c');
  });

  it('tints a count only when it is non-zero', () => {
    render(<Tabs items={ITEMS} value="a" onChange={() => undefined} ariaLabel="Sections" />);
    const bravo = screen.getByRole('tab', { name: /Bravo/ }).querySelector('span:last-child');
    const charlie = screen.getByRole('tab', { name: /Charlie/ }).querySelector('span:last-child');
    expect(bravo?.className).toContain('status-danger');
    expect(charlie?.className).not.toContain('status-danger');
  });

  it('carries flat hooks and keeps the default class strings otherwise unchanged', () => {
    render(<Tabs items={ITEMS} value="a" onChange={() => undefined} ariaLabel="Sections" />);
    const track = screen.getByRole('tablist', { name: 'Sections' }).parentElement as HTMLElement;
    expect(track.hasAttribute('data-pill')).toBe(true);
    for (const tab of screen.getAllByRole('tab')) expect(tab.hasAttribute('data-pill')).toBe(true);
    expect(track.className).toContain('flat-tab-track');
    expect(track.className.replace('flat-tab-track', '').trim().replace(/\s+/g, ' ')).toBe(
      'inline-flex max-w-full items-center gap-1 rounded-lg bg-neutral-100 p-1',
    );
    const active = screen.getByRole('tab', { name: /Alpha/ });
    const idle = screen.getByRole('tab', { name: /Bravo/ });
    const strip = (el: HTMLElement) => el.className.replace('flat-tab', '').trim().replace(/\s+/g, ' ');
    expect(active.className).toContain('flat-tab');
    expect(strip(active)).toBe(
      'interactive dashboard-touch inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink bg-surface-raised text-ink shadow-sm',
    );
    expect(strip(idle)).toBe(
      'interactive dashboard-touch inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink text-neutral-500 hover:bg-surface-raised/60 hover:text-ink',
    );
  });

  it('has no aria-current on tabs or a More trigger when nothing in the menu is active', () => {
    render(<Tabs items={ITEMS} value="a" onChange={() => undefined} ariaLabel="Sections" />);
    expect(document.querySelector('[aria-current]')).toBeNull();
  });

  it('marks the More trigger aria-current when one of its items is active, and not otherwise', () => {
    const overflow = ITEMS.slice(1);
    const { rerender } = render(<TabsMoreMenu items={overflow} value="b" onChange={() => undefined} />);
    expect(screen.getByRole('button', { name: /More/ }).hasAttribute('data-pill')).toBe(true);
    expect(screen.getByRole('button', { name: /More/ }).getAttribute('aria-current')).toBe('true');
    rerender(<TabsMoreMenu items={overflow} value="a" onChange={() => undefined} />);
    expect(screen.getByRole('button', { name: /More/ }).hasAttribute('aria-current')).toBe(false);
  });
});
