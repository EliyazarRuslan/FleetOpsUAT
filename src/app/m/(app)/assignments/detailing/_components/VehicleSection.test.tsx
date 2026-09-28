// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import VehicleSection from './VehicleSection';
import { EMPTY_FORM } from '../_lib/formDefaults';

afterEach(cleanup);
const form = { ...EMPTY_FORM, vehicleNumber: 'SNN8731G', replacementVehicle: 'SMC3685J', fuelType: 'PETROL', replacementFuelType: 'DIESEL', vepNumber: 'V1' };

describe('VehicleSection', () => {
  it('shows VEP inputs and both fuel types, no OBU', () => {
    const set = vi.fn();
    render(<VehicleSection form={form} set={set} fieldErrors={{}} hideReplacement={false} rentalLabels={false} locked={false} />);
    expect(screen.queryByLabelText(/OBU/i)).toBeNull();
    expect((screen.getByLabelText('Fuel Type') as HTMLInputElement).value).toBe('Petrol');
    expect((screen.getByLabelText('Repl. Fuel Type') as HTMLInputElement).value).toBe('Diesel');
    fireEvent.change(screen.getByLabelText('Repl. VEP No.'), { target: { value: 'V2' } });
    expect(set).toHaveBeenCalledWith('replacementVepNumber', 'V2');
  });
  it('hides replacement VEP/fuel when none', () => {
    render(<VehicleSection form={form} set={vi.fn()} fieldErrors={{}} hideReplacement rentalLabels={false} locked={false} />);
    expect(screen.queryByLabelText('Repl. VEP No.')).toBeNull();
  });
});
