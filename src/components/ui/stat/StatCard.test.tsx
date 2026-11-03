// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StatCard from '../StatCard';
import StatStrip from './StatStrip';
import { isZeroValue } from './statValue';

afterEach(cleanup);

describe('isZeroValue', () => {
  it.each([[0, true], ['0', true], ['0%', true], ['$0.00', true], ['—', false], [3, false], ['12%', false], ['S$1,200.00', false]])(
    '%s → %s',
    (value, expected) => expect(isZeroValue(value)).toBe(expected),
  );
});

describe('StatCard', () => {
  it('renders label and formatted value', () => {
    render(<StatCard label="Overdue" value={1234} />);
    expect(screen.getByText('Overdue')).toBeTruthy();
    expect(screen.getByText('1,234')).toBeTruthy();
  });

  it('colours a non-zero status value', () => {
    render(<StatCard label="Overdue" value={4} tone="danger" />);
    expect(screen.getByText('4').className).toContain('status-danger-fg');
  });

  it('never colours a zero', () => {
    render(<StatCard label="Overdue" value={0} tone="danger" />);
    expect(screen.getByText('0').className).not.toContain('status-danger-fg');
    expect(screen.getByText('0').className).toContain('text-charcoal');
  });

  it('ignores legacy icon/colour props and maps legacy title/subtitle', () => {
    const { container } = render(<StatCard title="Total" value={2} subtitle="this month" icon="M0 0" color="purple" />);
    expect(screen.getByText('Total')).toBeTruthy();
    expect(screen.getByText('this month')).toBeTruthy();
    expect(container.querySelector('svg')).toBeNull();
  });

  it('acts as a pressed filter when clickable', () => {
    const onClick = vi.fn();
    render(<StatCard label="Backlog" value={5} onClick={onClick} selected />);
    const button = screen.getByRole('button', { name: /Backlog/ });
    expect(button.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalled();
  });
});

describe('StatStrip', () => {
  it('hides itself when every value is zero', () => {
    const { container } = render(<StatStrip items={[{ label: 'A', value: 0 }, { label: 'B', value: '0' }]} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders when any value is non-zero', () => {
    render(<StatStrip items={[{ label: 'A', value: 0 }, { label: 'B', value: 2 }]} />);
    expect(screen.getByText('A')).toBeTruthy();
    expect(screen.getByText('B')).toBeTruthy();
  });

  it('keeps rendering while loading so the layout does not jump', () => {
    render(<StatStrip loading items={[{ label: 'A', value: 0 }]} />);
    expect(screen.getByText('A')).toBeTruthy();
  });
});
