// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { compareCosts } from '@/lib/limousineCostComparison';
import CostComparisonList from './CostComparisonList';

afterEach(cleanup);

describe('CostComparisonList', () => {
  it('shows each charge with the subcon cost in brackets, then the totals and margin', () => {
    const comparison = compareCosts(
      [{ chargeType: 'BASE_FARE', description: 'Transfer — standard', cents: 6000 }],
      [{ chargeType: 'BASE_FARE', description: 'Transfer', cents: 5000 }],
    );
    render(<CostComparisonList comparison={comparison} subconName="Top Limo" />);

    const line = screen.getByText('Transfer — standard').nextElementSibling!;
    expect(line.textContent).toBe('SGD 60.00(SGD 50.00)');
    const bracket = line.querySelector('[class*="status-caution-fg"]')!;
    expect(bracket.textContent).toBe('(SGD 50.00)');

    expect(screen.getByText('Total').nextElementSibling!.textContent).toBe('SGD 60.00');
    const subconTotal = screen.getByText('Subcon total');
    expect(subconTotal.nextElementSibling!.textContent).toBe('SGD 50.00');
    expect(subconTotal.parentElement!.className).toContain('text-[var(--status-caution-fg)]');
    const margin = screen.getByText('Margin');
    expect(margin.nextElementSibling!.textContent).toBe('SGD 10.00');
    expect(margin.parentElement!.className).toContain('text-[var(--status-success-fg)]');
    // S$10 margin over the S$60 Total.
    expect(screen.getByText('Margin percentage').nextElementSibling!.textContent).toBe('16.7%');
    expect(screen.queryByText(/in brackets/)).toBeNull();
  });

  it('marks a line the subcon does not charge with a dash', () => {
    const comparison = compareCosts([{ chargeType: 'OTHER', description: 'Parking', cents: 500 }], []);
    render(<CostComparisonList comparison={comparison} subconName="Top Limo" />);
    expect(screen.getByText('Parking').nextElementSibling!.textContent).toBe('SGD 5.00(—)');
  });
});
