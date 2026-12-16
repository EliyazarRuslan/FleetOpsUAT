// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StatCard from './StatCard';
import StatChipGrid from './StatChipGrid';

afterEach(cleanup);

describe('shared signature summaries', () => {
  it('keeps formatted amounts, detail and trend data in a clickable metric', () => {
    const onClick = vi.fn();
    render(<StatCard title="Pending value" value="$12,345.67" detail="Current page only" tone="warning" trend={{ value: -3, label: 'vs last month' }} onClick={onClick} />);
    const metric = screen.getByRole('button', { name: /^Pending value/ });
    fireEvent.click(metric);
    expect(onClick).toHaveBeenCalledOnce();
    // Production's StatCard colours the value (not the card) for a non-zero status.
    expect(screen.getByText('$12,345.67').className).toContain('signature-value');
    expect(screen.getByText('$12,345.67')).toBeTruthy();
    expect(screen.getByText('Current page only')).toBeTruthy();
    expect(screen.getByText('-3% vs last month')).toBeTruthy();
  });
  it('retains active filtering and prevents loading metrics from invoking filters', () => {
    const onClick = vi.fn();
    const chips = [{ label: 'Overdue', value: 12, tone: 'danger' as const, active: true, onClick }];
    const { rerender } = render(<StatChipGrid chips={chips} loading={false} />);
    const filter = screen.getByRole('button', { name: /Overdue/ });
    expect(filter.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(filter);
    expect(onClick).toHaveBeenCalledOnce();
    rerender(<StatChipGrid chips={chips} loading />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText('—')).toBeNull();
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
  });
});
