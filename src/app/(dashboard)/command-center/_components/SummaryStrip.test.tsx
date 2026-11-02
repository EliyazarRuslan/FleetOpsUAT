// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SummaryStrip from './SummaryStrip';

afterEach(cleanup);
const base = { waitlistCount: 0, breakdownCount: 0, readyReturnCount: 0, isSaving: false, detail: undefined };

describe('signature summary', () => {
  it.each([[27, 3, 11], [0, 0, 0], [4, 4, 100], [4, 0, 0]])('shows completion for %i total and %i completed', (total, completed, percent) => {
    render(<SummaryStrip {...base} summary={{ total, completed, picCount: 3 }} />);
    const progress = screen.getByRole('progressbar', { name: 'Job completion' }) as HTMLProgressElement;
    expect(progress.value).toBe(percent);
    expect(screen.getByText(`${completed} of ${total} jobs · ${percent}%`)).toBeTruthy();
  });

  it('preserves total and lane jump actions and saving status', () => {
    const onTotalClick = vi.fn(), onWaitlistClick = vi.fn();
    render(<SummaryStrip {...base} summary={{ total: 27, completed: 3, picCount: 3 }} onTotalClick={onTotalClick} onWaitlistClick={onWaitlistClick} isSaving />);
    fireEvent.click(screen.getByRole('button', { name: 'Total Jobs: 27' }));
    fireEvent.click(screen.getByRole('button', { name: 'Waitlist: 0' }));
    expect(onTotalClick).toHaveBeenCalledOnce();
    expect(onWaitlistClick).toHaveBeenCalledOnce();
    expect(screen.getByRole('status').textContent).toBe('Saving…');
  });
});
