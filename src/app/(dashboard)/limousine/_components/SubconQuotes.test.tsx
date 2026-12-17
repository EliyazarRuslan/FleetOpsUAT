// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FareResult } from '@/lib/limousineRates';
import SubconQuotes from './SubconQuotes';
import type { SubconQuote } from './useNewJobCosts';

afterEach(cleanup);

const priced = (cents: number): FareResult => ({ ok: true, lines: [{ chargeType: 'BASE_FARE', description: 'Transfer', cents }], totalCents: cents });
const top = { id: 'top', name: 'Top Limo' };
const luxury = { id: 'lux', name: 'Luxury Limo' };
const redline = { id: 'red', name: 'Redline Coaches' };
const quotes: SubconQuote[] = [
  { subcon: top, cost: priced(6000) },
  { subcon: luxury, cost: priced(5000) },
  { subcon: redline, cost: { ok: false, error: 'Redline Coaches has no Normal Period rates for V-Class.' } },
];

describe('SubconQuotes', () => {
  it('shows the Goldbell charge and each subcon cost and margin, highest margin first', () => {
    render(<SubconQuotes charges={priced(8000)} quotes={quotes} selectedId={null} onSelect={vi.fn()} />);

    expect(screen.getByText('SGD 80.00')).toBeTruthy();
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getByRole('rowheader').textContent)).toEqual(['Luxury Limo', 'Top Limo', 'Redline Coaches']);
    expect(screen.queryByText(/best margin/i)).toBeNull();
    expect(within(rows[0]).getByText('SGD 50.00').className).toContain('text-[var(--status-caution-fg)]');
    expect(within(rows[0]).getByText('SGD 30.00')).toBeTruthy();
    expect(within(rows[0]).getByText('37.5%')).toBeTruthy();
    expect(within(rows[1]).getByText('SGD 20.00')).toBeTruthy();
    expect(within(rows[1]).getByText('25.0%')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Margin percentage' })).toBeTruthy();
    expect(within(rows[2]).getByText('Redline Coaches has no Normal Period rates for V-Class.')).toBeTruthy();
  });

  it('picks a subcon and marks the selected one', () => {
    const onSelect = vi.fn();
    render(<SubconQuotes charges={priced(8000)} quotes={quotes} selectedId="top" onSelect={onSelect} />);

    fireEvent.click(screen.getByRole('button', { name: 'Select Luxury Limo' }));
    expect(onSelect).toHaveBeenCalledWith(luxury);
    const selected = screen.getByRole('button', { name: 'Top Limo selected' }) as HTMLButtonElement;
    expect(selected.disabled).toBe(true);
    expect(selected.textContent).toBe('Selected');
  });

  it('asks for the route and Vehicle Type before there is anything to compare', () => {
    render(<SubconQuotes charges={null} quotes={null} selectedId={null} onSelect={vi.fn()} />);
    expect(screen.getByText('Add the route and a Vehicle Type to compare subcon prices.')).toBeTruthy();
  });

  it('flags a negative margin', () => {
    render(<SubconQuotes charges={priced(4000)} quotes={[{ subcon: top, cost: priced(6000) }]} selectedId={null} onSelect={vi.fn()} />);
    expect(screen.getByText('-SGD 20.00').className).toContain('text-[var(--status-danger-fg)]');
    expect(screen.getByText('-50.0%').className).toContain('text-[var(--status-danger-fg)]');
  });
});
