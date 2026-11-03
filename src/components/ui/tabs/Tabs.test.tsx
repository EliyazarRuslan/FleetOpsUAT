// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Tabs from './Tabs';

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
});
