// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, it, expect } from 'vitest';
import CoverLoadChip from './CoverLoadChip';

afterEach(cleanup);

const load = {
  coveringVehicle: 'SGZ9Z',
  roots: [
    { eventId: 1, rootVehicle: 'SGA1A', assignedAt: null, days: 4 },
    { eventId: 2, rootVehicle: 'SGB2B', assignedAt: null, days: 1 },
  ],
};

describe('CoverLoadChip', () => {
  it('renders nothing for a single root', () => {
    const { container } = render(<CoverLoadChip load={{ coveringVehicle: 'SGZ9Z', roots: [load.roots[0]] }} />);
    expect(container.innerHTML).toBe('');
  });
  it('renders nothing when there is no load', () => {
    const { container } = render(<CoverLoadChip load={undefined} />);
    expect(container.innerHTML).toBe('');
  });
  it('shows Covers N with a title listing the roots', () => {
    render(<CoverLoadChip load={load} />);
    const chip = screen.getByText('Covers 2');
    expect(chip.closest('span')?.getAttribute('title')).toBe('SGZ9Z covers SGA1A (4d), SGB2B (1d)');
  });
});
