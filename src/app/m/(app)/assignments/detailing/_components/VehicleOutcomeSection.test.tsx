// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import VehicleOutcomeSection from './VehicleOutcomeSection';

afterEach(cleanup);

const WS = {
  askWorkshop: false, workshopName: '', onWorkshopChange: vi.fn(), workshops: ['MV Changi', 'Cityauto'],
  askVendor: false, towVendor: '', onVendorChange: vi.fn(), vendors: ['ABC Towing'],
  askOutsourceType: false, outsourceType: '' as const, onOutsourceTypeChange: vi.fn(),
};

describe('VehicleOutcomeSection', () => {
  it('offers both outcomes and reports a pick', () => {
    const onChange = vi.fn();
    render(<VehicleOutcomeSection show value="" onChange={onChange} locked={false} {...WS} />);
    expect(screen.queryByLabelText('Workshop')).toBeNull();
    expect(screen.getByRole('radio', { name: /Fixed on site/ }).getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByRole('radio', { name: /Sent to workshop/ }));
    expect(onChange).toHaveBeenCalledWith('WORKSHOP');
  });

  it('marks the current value selected and shows the validation error', () => {
    render(<VehicleOutcomeSection show value="WORKSHOP" onChange={vi.fn()} locked={false} error="Pick one." {...WS} />);
    expect(screen.getByRole('radio', { name: /Sent to workshop/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('Pick one.');
  });

  it('renders nothing on a detailing visit', () => {
    const { container } = render(<VehicleOutcomeSection show={false} value="" onChange={vi.fn()} locked={false} {...WS} />);
    expect(container.innerHTML).toBe('');
  });

  it('asks for the workshop once "Sent to workshop" is picked, with suggestions', () => {
    const onWorkshopChange = vi.fn();
    render(
      <VehicleOutcomeSection show value="WORKSHOP" onChange={vi.fn()} locked={false}
        {...WS} askWorkshop workshopName="MV" onWorkshopChange={onWorkshopChange} workshopError="Enter it." />,
    );
    const input = screen.getByLabelText(/Workshop/) as HTMLInputElement;
    expect(input.value).toBe('MV');
    expect(input.required).toBe(true);
    const list = document.getElementById(input.getAttribute('list') ?? '');
    expect(list?.querySelectorAll('option')).toHaveLength(2);
    fireEvent.change(input, { target: { value: 'MV Changi' } });
    expect(onWorkshopChange).toHaveBeenCalledWith('MV Changi');
    expect(screen.getByText('Enter it.')).toBeTruthy();
  });

  it('offers Outsourced and asks for the vendor once picked', () => {
    const onVendorChange = vi.fn();
    render(
      <VehicleOutcomeSection show value="OUTSOURCED" onChange={vi.fn()} locked={false}
        {...WS} askVendor onVendorChange={onVendorChange} vendorError="Enter it." />,
    );
    expect(screen.getByRole('radio', { name: /Outsourced/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByLabelText(/Workshop/)).toBeNull();
    const input = screen.getByLabelText(/Vendor/) as HTMLInputElement;
    expect(input.required).toBe(true);
    const list = document.getElementById(input.getAttribute('list') ?? '');
    expect(list?.querySelectorAll('option')).toHaveLength(1);
    fireEvent.change(input, { target: { value: 'ABC Towing' } });
    expect(onVendorChange).toHaveBeenCalledWith('ABC Towing');
    expect(screen.getByText('Enter it.')).toBeTruthy();
  });

  it('disables the choices when locked', () => {
    const onChange = vi.fn();
    render(<VehicleOutcomeSection show value="RETURNED" onChange={onChange} locked {...WS} />);
    const btn = screen.getByRole('radio', { name: /Fixed on site/ }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('asks what was outsourced once "Outsourced" is picked', () => {
    const onOutsourceTypeChange = vi.fn();
    render(
      <VehicleOutcomeSection show value="OUTSOURCED" onChange={vi.fn()} locked={false}
        {...WS} askVendor askOutsourceType onOutsourceTypeChange={onOutsourceTypeChange} outsourceTypeError="Pick one type." />,
    );
    const group = screen.getByRole('radiogroup', { name: 'What was outsourced?' });
    const names = Array.from(group.querySelectorAll('[role="radio"]')).map((r) => r.textContent);
    expect(names).toEqual(['Tyre', 'Battery', 'Towing']);
    fireEvent.click(screen.getByRole('radio', { name: 'Battery' }));
    expect(onOutsourceTypeChange).toHaveBeenCalledWith('BATTERY');
    expect(screen.getByText('Pick one type.')).toBeTruthy();
  });

  it('does not ask what was outsourced for another outcome', () => {
    render(<VehicleOutcomeSection show value="RETURNED" onChange={vi.fn()} locked={false} {...WS} />);
    expect(screen.queryByRole('radiogroup', { name: 'What was outsourced?' })).toBeNull();
  });
});
