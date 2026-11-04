// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ReplacementArrivalCheck from './ReplacementArrivalCheck';

afterEach(cleanup);

describe('ReplacementArrivalCheck', () => {
  it('offers the handover check naming the replacement, and opens it on tap', () => {
    const onOpen = vi.fn();
    render(<ReplacementArrivalCheck due replacementVehicle="GBJ5048D" disabled={false} onOpen={onOpen} />);
    expect(screen.getByText('GBJ5048D')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Replacement handover check' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('renders nothing once the handover is filed (or not due)', () => {
    const { container } = render(<ReplacementArrivalCheck due={false} replacementVehicle="GBJ5048D" disabled={false} onOpen={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('is disabled while the job is saving', () => {
    render(<ReplacementArrivalCheck due replacementVehicle="GBJ5048D" disabled onOpen={vi.fn()} />);
    expect((screen.getByRole('button', { name: 'Replacement handover check' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
