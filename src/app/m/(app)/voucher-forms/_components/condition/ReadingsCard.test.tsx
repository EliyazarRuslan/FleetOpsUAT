/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ReadingsCard, { type ReadingsCardProps } from './ReadingsCard';

afterEach(cleanup);

function setup(over: Partial<ReadingsCardProps> = {}) {
  const props: ReadingsCardProps = {
    readings: { odometerKm: 41200, energy: 'FUEL', fuelEighths: 6, batteryPct: null },
    source: { kind: 'prefill', reading: { checkpoint: 'START', odometer: 41200, energy: 'FUEL', fuelEighths: 6, batteryPct: null, capturedAt: '2026-10-21T01:12:00Z' } },
    confirmed: false,
    onChange: vi.fn(),
    onConfirmedChange: vi.fn(),
    ...over,
  };
  render(<ReadingsCard {...props} />);
  return props;
}

describe('ReadingsCard', () => {
  it('shows the prefill with its source and a numeric-keypad odometer', () => {
    setup();
    expect(screen.getByText('From your Start reading 09:12')).toBeInTheDocument();
    const odo = screen.getByLabelText('Odometer');
    expect(odo).toHaveValue('41,200');
    expect(odo).toHaveAttribute('inputMode', 'numeric');
    expect(screen.getByRole('radio', { name: 'Fuel 3/4' })).toHaveAttribute('aria-checked', 'true');
  });

  it('edits the odometer and the fuel gauge; re-tapping the level clears it', () => {
    const props = setup();
    fireEvent.change(screen.getByLabelText('Odometer'), { target: { value: '41,250' } });
    expect(props.onChange).toHaveBeenLastCalledWith(expect.objectContaining({ odometerKm: 41250 }));
    fireEvent.click(screen.getByRole('radio', { name: 'Fuel E' }));
    expect(props.onChange).toHaveBeenLastCalledWith(expect.objectContaining({ fuelEighths: 0 }));
    fireEvent.click(screen.getByRole('radio', { name: 'Fuel 3/4' }));
    expect(props.onChange).toHaveBeenLastCalledWith(expect.objectContaining({ fuelEighths: null }));
  });

  it('EV: slider and number box', () => {
    const props = setup({ readings: { odometerKm: 5, energy: 'EV', fuelEighths: null, batteryPct: 64 } });
    expect(screen.getByRole('slider')).toHaveValue('64');
    fireEvent.change(screen.getByLabelText('Battery percent'), { target: { value: '70' } });
    expect(props.onChange).toHaveBeenLastCalledWith(expect.objectContaining({ batteryPct: 70 }));
  });

  it('confirm is required, disabled until complete, and editing un-confirms', () => {
    const props = setup({ confirmed: true });
    fireEvent.change(screen.getByLabelText('Odometer'), { target: { value: '1' } });
    expect(props.onConfirmedChange).toHaveBeenCalledWith(false);
    cleanup();
    setup({ readings: { odometerKm: null, energy: null, fuelEighths: null, batteryPct: null }, source: { kind: 'none' } });
    expect(screen.getByText('Enter now')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /Confirm readings/ })).toBeDisabled();
  });

  it('CHECK_IN comparison with semantic tones', () => {
    setup({ compare: { newMarks: { minor: 1, major: 0 }, preExisting: 0, resolved: 0, carriedOver: 0, kmDriven: 312, odometerWentBackwards: false, fuelShortfallEighths: 2, evDropPct: null } });
    expect(screen.getByText('312 km')).toBeInTheDocument();
    expect(screen.getByText('−2/8')).toHaveClass('text-[var(--status-danger-fg)]');
    expect(screen.getByText('1 Minor')).toHaveClass('text-[var(--status-warning-fg)]');
  });

  it('readOnly hides the confirm toggle', () => {
    setup({ readOnly: true });
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByLabelText('Odometer')).toHaveAttribute('readOnly');
  });
});
