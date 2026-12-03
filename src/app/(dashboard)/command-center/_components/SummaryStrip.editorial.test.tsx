// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SummaryStrip from './SummaryStrip';
afterEach(cleanup);
const base = { detail: undefined, timedSlots: [], waitlistCount: 0, breakdownCount: 0, readyReturnCount: 0 };
describe('editorial planner summary', () => {
  it.each([[27, 3, 11], [0, 0, 0], [4, 4, 100]])('retains completion for %i total and %i completed', (total, completed, percent) => {
    render(<SummaryStrip {...base} summary={{ total, completed, picCount: 3 }} />);
    expect((screen.getByRole('progressbar', { name: 'Job completion' }) as HTMLProgressElement).value).toBe(percent);
    expect(screen.getByTitle(`${completed} of ${total} jobs · ${percent}%`)).toBeTruthy();
    expect(screen.getByText(`${completed} completed · 3 CCEs`)).toBeTruthy();
  });
  it('clears the lane filter through the existing total action and describes the count scope', () => {
    const onTileClick = vi.fn();
    render(<SummaryStrip {...base} summary={{ total: 2, completed: 1, picCount: 1 }} selected="waitlist" onTileClick={onTileClick} />);
    const total = screen.getByRole('button', { name: 'Total Jobs: 2' });
    expect(total.getAttribute('aria-pressed')).toBe('false');
    expect(document.getElementById(total.getAttribute('aria-describedby')!)?.textContent).toBe('Excl. cancelled');
    fireEvent.click(total);
    expect(onTileClick).toHaveBeenCalledWith('total');
  });
  it('shows slot tiles as booked/capacity with a computed footer, Full in the warning tone', () => {
    const detail = { slots: { '0930': [{}, {}], '1130': [] }, slotBooked: { '0930': 8, '1130': 9 } };
    const timedSlots = [{ key: '0930', label: '0930 - 1000', maxSlots: 9 }, { key: '1130', label: '1130 - 1200', maxSlots: 9 }];
    const onTileClick = vi.fn();
    render(<SummaryStrip {...base} detail={detail} timedSlots={timedSlots} breakdownCount={7} summary={{ total: 17, completed: 0, picCount: 1 }} selected="1130" onTileClick={onTileClick} />);
    const early = screen.getByRole('button', { name: /0930–1000/ });
    expect(early.textContent).toBe('0930–10008/91 slot free');
    const full = screen.getByRole('button', { name: /1130–1200/ });
    expect(full.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Full').getAttribute('data-tone')).toBe('warning');
    expect(screen.getByText('All dates').getAttribute('data-tone')).toBe('danger');
    fireEvent.click(early);
    expect(onTileClick).toHaveBeenCalledWith('0930');
  });
  it('marks the pressed tiles with flat-selected and leaves the rest alone', () => {
    const timedSlots = [{ key: '0930', label: '0930 - 1000', maxSlots: 9 }];
    const detail = { slots: { '0930': [] }, slotBooked: { '0930': 3 } };
    const { rerender } = render(<SummaryStrip {...base} detail={detail} timedSlots={timedSlots} summary={{ total: 2, completed: 1, picCount: 1 }} selected="0930" onTileClick={vi.fn()} />);
    expect(screen.getByRole('button', { name: /0930–1000/ }).classList.contains('flat-selected')).toBe(true);
    expect(screen.getByRole('button', { name: 'Total Jobs: 2' }).classList.contains('flat-selected')).toBe(false);
    rerender(<SummaryStrip {...base} detail={detail} timedSlots={timedSlots} summary={{ total: 2, completed: 1, picCount: 1 }} selected={null} onTileClick={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Total Jobs: 2' }).classList.contains('flat-selected')).toBe(true);
  });
});
