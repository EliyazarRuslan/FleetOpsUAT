// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import VehicleSection from './VehicleSection';
import { EMPTY_FORM } from '../_lib/formDefaults';

afterEach(cleanup);
const NO_MILEAGE = { lastServiceKm: null, lastServiceDate: null, nextServiceKm: null, currentKm: null, required: false, onEnter: vi.fn() };
const form = { ...EMPTY_FORM, vehicleNumber: 'SNN8731G', replacementVehicle: 'SMC3685J', fuelType: 'PETROL', replacementFuelType: 'DIESEL', vepNumber: 'V1' };

describe('VehicleSection', () => {
  it('shows VEP inputs and both fuel types, no OBU', () => {
    const set = vi.fn();
    render(<VehicleSection form={form} set={set} fieldErrors={{}} hideReplacement={false} rentalLabels={false} locked={false} mileage={NO_MILEAGE} />);
    expect(screen.queryByLabelText(/OBU/i)).toBeNull();
    expect((screen.getByLabelText('Fuel Type') as HTMLInputElement).value).toBe('Petrol');
    expect((screen.getByLabelText('Repl. Fuel Type') as HTMLInputElement).value).toBe('Diesel');
    fireEvent.change(screen.getByLabelText('Repl. VEP No.'), { target: { value: 'V2' } });
    expect(set).toHaveBeenCalledWith('replacementVepNumber', 'V2');
  });
  it('hides replacement VEP/fuel when none', () => {
    render(<VehicleSection form={form} set={vi.fn()} fieldErrors={{}} hideReplacement rentalLabels={false} locked={false} mileage={NO_MILEAGE} />);
    expect(screen.queryByLabelText('Repl. VEP No.')).toBeNull();
  });

  it('shows the fleet last servicing mileage read-only with its date', () => {
    render(<VehicleSection form={form} set={vi.fn()} fieldErrors={{}} hideReplacement rentalLabels={false} locked={false}
      mileage={{ ...NO_MILEAGE, lastServiceKm: 79858, lastServiceDate: '2026-03-05' }} />);
    const last = screen.getByLabelText('Last Servicing Mileage') as HTMLInputElement;
    expect(last.value).toBe('79,858 km');
    expect(last.readOnly).toBe(true);
    expect(screen.getByText('2026-03-05')).toBeTruthy();
  });
  it('offers the Start sheet while a reading is required', () => {
    const onEnter = vi.fn();
    render(<VehicleSection form={form} set={vi.fn()} fieldErrors={{}} hideReplacement rentalLabels={false} locked={false}
      mileage={{ ...NO_MILEAGE, lastServiceKm: 79858, required: true, onEnter }} />);
    fireEvent.click(screen.getByRole('button', { name: /enter to start/i }));
    expect(onEnter).toHaveBeenCalledOnce();
  });
  it('shows the captured reading read-only with the service gauge verdict', () => {
    render(<VehicleSection form={form} set={vi.fn()} fieldErrors={{}} hideReplacement rentalLabels={false} locked={false}
      mileage={{ ...NO_MILEAGE, lastServiceKm: 79858, nextServiceKm: 89858, currentKm: 84858 }} />);
    const cur = screen.getByLabelText('Current Mileage') as HTMLInputElement;
    expect(cur.value).toBe('84,858 km');
    expect(cur.readOnly).toBe(true);
    expect(screen.getByText('Next service in 5,000 km')).toBeTruthy();
  });
  it('lets the recovery lane type Current Mileage and shows its error', () => {
    const onChange = vi.fn();
    render(<VehicleSection form={form} set={vi.fn()} fieldErrors={{}} hideReplacement rentalLabels={false} locked={false}
      mileage={{ ...NO_MILEAGE, lastServiceKm: 17190, editable: { value: '17000', onChange, error: 'Too low' } }} />);
    const cur = screen.getByLabelText('Current Mileage') as HTMLInputElement;
    expect(cur.readOnly).toBe(false);
    expect(cur.value).toBe('17000');
    fireEvent.change(cur, { target: { value: '18000' } });
    expect(onChange).toHaveBeenCalledWith('18000');
    expect(screen.getByText('Too low')).toBeTruthy();
    // Highlighted for assistive tech too, not only by the red border.
    expect(cur.getAttribute('aria-invalid')).toBe('true');
  });
});
