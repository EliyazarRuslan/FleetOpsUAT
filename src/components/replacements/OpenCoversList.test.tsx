// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import OpenCoversList from './OpenCoversList';

afterEach(cleanup);

const load = {
  coveringVehicle: 'SGZ9Z',
  roots: [
    { eventId: 1, rootVehicle: 'SGA1A', assignedAt: null, days: 4 },
    { eventId: 2, rootVehicle: 'SGB2B', assignedAt: null, days: 1 },
  ],
};

describe('OpenCoversList', () => {
  it('lists every open root with days and a Release button', () => {
    render(<OpenCoversList load={load} onRelease={vi.fn()} />);
    expect(screen.getByText('SGA1A')).toBeTruthy();
    expect(screen.getByText('4d')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /release/i })).toHaveLength(2);
  });

  it('calls onRelease with the root and status; last root warns it frees the vehicle', () => {
    const onRelease = vi.fn();
    render(<OpenCoversList load={{ ...load, roots: [load.roots[0]] }} onRelease={onRelease} />);
    expect(screen.getByText(/frees SGZ9Z/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('combobox', { name: /goes to/i }));
    fireEvent.click(screen.getByRole('option', { name: 'Workshop' }));
    fireEvent.click(screen.getByRole('button', { name: /release/i }));
    expect(onRelease).toHaveBeenCalledWith('SGA1A', 'Workshop');
  });

  it('disables Release when canRelease is false', () => {
    render(<OpenCoversList load={load} onRelease={vi.fn()} canRelease={false} />);
    screen.getAllByRole('button', { name: /release/i }).forEach((b) => expect((b as HTMLButtonElement).disabled).toBe(true));
  });
});
