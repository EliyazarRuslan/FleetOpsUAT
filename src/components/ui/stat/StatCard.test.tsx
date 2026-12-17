// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StatCard from '../StatCard';
import StatStrip from './StatStrip';
import { isZeroValue } from './statValue';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stubMoneyWidth() {
  let resize!: () => void;
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect() {}
  });
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(180);
  const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(100);
  return (next: number) => {
    width.mockReturnValue(next);
    act(() => resize());
  };
}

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
    expect(screen.getByText('0').className).toContain('text-ink');
  });

  it('ignores legacy icon/colour props and maps legacy title/subtitle', () => {
    const { container } = render(<StatCard title="Total" value={2} subtitle="this month" icon="M0 0" color="purple" />);
    expect(screen.getByText('Total')).toBeTruthy();
    expect(screen.getByText('this month')).toBeTruthy();
    expect(container.querySelector('svg')).toBeNull();
  });

  it('shows a skeleton, not a dash, while loading', () => {
    const { container } = render(<StatCard label="Total" value={0} loading />);
    expect(screen.queryByText('—')).toBeNull();
    expect(screen.queryByText('0')).toBeNull();
    expect(container.querySelector('[data-skeleton][aria-hidden="true"] .skeleton')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Loading');
  });

  it('an overflowing money value compacts and reveals the exact amount on press', async () => {
    const resize = stubMoneyWidth();
    render(<StatCard label="Total" money={2450000} />);
    const button = await screen.findByRole('button', { name: 'SGD 2.45M (SGD 2,450,000.00)' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.textContent).toBe('SGD 2.45M');
    fireEvent.click(button);
    expect(button.textContent).toBe('SGD 2,450,000.00');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'SGD 2,450,000.00' })).toBe(button);
    fireEvent.click(button);
    expect(button.textContent).toBe('SGD 2.45M');
    resize(150);
    expect(button.textContent).toBe('SGD 2.45M');
    resize(180);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('SGD 2,450,000.00')).toBeTruthy();
    resize(100);
    expect(screen.getByRole('button').textContent).toBe('SGD 2.45M');
  });

  it('keeps exact values without ResizeObserver and never compacts small amounts', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const { rerender } = render(<StatCard label="Total" money={-2450000} />);
    expect(screen.getByText('-SGD 2,450,000.00')).toBeTruthy();
    stubMoneyWidth();
    rerender(<StatCard label="Total" money={99999.5} />);
    expect(screen.getByText('SGD 99,999.50')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<StatCard label="Total" money={null} />);
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('keeps the native pressed filter and its full name when money overflows', () => {
    const resize = stubMoneyWidth();
    const onClick = vi.fn();
    const { container } = render(
      <StatCard label="Total" money={-2450000} sub="This month" delta={{ value: -3, label: 'vs last month' }} onClick={onClick} selected />
    );
    const filter = screen.getByRole('button');
    expect(filter).toBe(container.querySelector('button.signature-stat'));
    expect(filter.getAttribute('aria-pressed')).toBe('true');
    expect(filter.hasAttribute('aria-expanded')).toBe(false);
    expect(screen.getByRole('button', { name: /Total .*?-SGD 2,450,000.00.*This month.*-3% vs last month/ })).toBe(filter);
    fireEvent.click(screen.getByText('-SGD 2.45M'));
    expect(onClick).toHaveBeenCalledOnce();
    resize(200);
    expect(screen.getByRole('button')).toBe(filter);
    expect(screen.getByText('-SGD 2,450,000.00')).toBeTruthy();
    expect(filter.getAttribute('aria-pressed')).toBe('true');
  });

  it('remeasures the amount when fonts load without a resize', async () => {
    stubMoneyWidth();
    let finish!: () => void;
    const ready = new Promise<void>(resolve => { finish = resolve; });
    const original = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } });
    try {
      render(<StatCard label="Total" money={2450000} />);
      expect(screen.getByRole('button').textContent).toBe('SGD 2.45M');
      vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(95);
      await act(async () => { finish(); await ready; });
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.getByText('SGD 2,450,000.00')).toBeTruthy();
    } finally {
      if (original) Object.defineProperty(document, 'fonts', original);
      else Reflect.deleteProperty(document, 'fonts');
    }
  });

  it('acts as a pressed filter when clickable', () => {
    const onClick = vi.fn();
    render(<StatCard label="Backlog" value={5} onClick={onClick} selected />);
    const button = screen.getByRole('button', { name: /Backlog/ });
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.className).toContain('border-ink ring-1 ring-ink');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalled();
  });
});

describe('StatStrip', () => {
  it('StatStrip is aria-busy while loading', () => {
    const items = [{ label: 'A', value: 0 }, { label: 'B', money: 0, loading: true }];
    const { container, rerender } = render(<StatStrip items={items} />);
    expect(container.querySelector('[aria-busy="true"] [data-skeleton]')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Loading');
    rerender(<StatStrip items={items} loading />);
    expect(container.querySelectorAll('[aria-busy="true"] [data-skeleton][aria-hidden="true"]')).toHaveLength(2);
    expect(screen.getByRole('status').textContent).toBe('Loading');
    expect(container.querySelector('.signature-stat [role="status"]')).toBeNull();
    rerender(<StatStrip items={[{ label: 'A', money: 10 }]} />);
    expect(container.querySelector('[aria-busy]')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('SGD 10.00')).toBeTruthy();
    rerender(<StatStrip items={[{ label: 'A', money: 0 }]} />);
    expect(container.firstChild).toBeNull();
  });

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
