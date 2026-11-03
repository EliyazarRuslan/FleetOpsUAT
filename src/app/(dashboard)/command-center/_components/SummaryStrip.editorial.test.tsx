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
    expect(screen.getByText(`${completed} of ${total} jobs · ${percent}%`)).toBeTruthy();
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
});
