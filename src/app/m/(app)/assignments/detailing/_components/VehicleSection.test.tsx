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

  describe('the vehicle condition line under the closed header', () => {
    const closed = { status: 'complete' as const, summary: 'SNN8731G · Altis', defaultOpen: false };
    const section = (conditionPeek?: string | null) =>
      render(<VehicleSection form={form} set={vi.fn()} fieldErrors={{}} hideReplacement rentalLabels={false} locked={false} mileage={NO_MILEAGE} view={closed} conditionPeek={conditionPeek} />);

    it('shows one quiet line while the section is closed, and leaves its status, summary and open state alone', () => {
      section('Vehicle condition · 3 marks · 1 new');
      const toggle = screen.getByRole('button', { name: /Vehicle/ });
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(toggle.textContent).toContain('SNN8731G · Altis');
      expect(toggle.textContent).not.toContain('Vehicle condition');
      expect(screen.getByText('Vehicle condition · 3 marks · 1 new').tagName).toBe('P');
      // Open: the block itself is on screen, the line is gone.
      fireEvent.click(toggle);
      expect(screen.queryByText('Vehicle condition · 3 marks · 1 new')).toBeNull();
    });

    it('adds nothing at all without a line (flag off, or not on the job)', () => {
      const withNothing = section(null).container.innerHTML;
      cleanup();
      const before = render(<VehicleSection form={form} set={vi.fn()} fieldErrors={{}} hideReplacement rentalLabels={false} locked={false} mileage={NO_MILEAGE} view={closed} />).container.innerHTML;
      // Same markup, but for the ids React generates.
      const plain = (html: string) => html.replace(/_r_\w+_/g, 'id');
      expect(plain(withNothing)).toBe(plain(before));
    });
  });
});
