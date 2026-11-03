// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import CapacityBar from './CapacityBar';

afterEach(cleanup);

/** The readout beside the bar ("9/9 · full"). */
const readout = () => screen.getByRole('progressbar').nextElementSibling as HTMLElement;

describe('CapacityBar keeps the full and over-capacity meaning', () => {
  it('a full lane says "full" in words and in the danger tone', () => {
    render(<CapacityBar count={9} max={9} />);
    expect(screen.getByRole('progressbar', { name: '9 of 9 booked · full' }).getAttribute('aria-valuenow')).toBe('9');
    expect(readout().textContent).toBe('9/9 · full');
    expect(readout().className).toContain('text-[var(--status-danger-fg)]');
  });

  it('an over-booked lane says how many over, the bar capped at 100%', () => {
    render(<CapacityBar count={11} max={9} />);
    expect(screen.getByRole('progressbar', { name: '11 of 9 booked · 2 over' })).toBeTruthy();
    expect(readout().textContent).toBe('11/9 · 2 over');
    expect(readout().className).toContain('text-[var(--status-danger-fg)]');
  });

  it('a lane with room shows the count only, in the neutral tone', () => {
    render(<CapacityBar count={3} max={9} />);
    expect(readout().textContent).toBe('3/9');
    expect(readout().className).not.toContain('status-danger');
  });

  it('an untimed lane shows the plain count with no bar', () => {
    render(<CapacityBar count={4} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByText('4')).toBeTruthy();
  });
});
