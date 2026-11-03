// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import VehicleReturnModal from './VehicleReturnModal';

afterEach(cleanup);

describe('VehicleReturnModal', () => {
  it('states the vehicle and the consequence before returning', () => {
    render(<VehicleReturnModal vehicleNumber="SNT9319B" customerName="ACME" isPending={false} onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Return SNT9319B?' })).toBeTruthy();
    expect(screen.getByText(/returned from ACME/)).toBeTruthy();
    expect(screen.getByText(/customer becomes IDLE/)).toBeTruthy();
  });
  it('passes the chosen return date on confirm', () => {
    const onConfirm = vi.fn();
    render(<VehicleReturnModal vehicleNumber="SNT9319B" isPending={false} onConfirm={onConfirm} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Return date'), { target: { value: '2026-10-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Return vehicle' }));
    expect(onConfirm).toHaveBeenCalledWith('2026-10-01');
  });
  it('cancels without returning', () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(<VehicleReturnModal vehicleNumber="SNT9319B" isPending={false} onConfirm={onConfirm} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
