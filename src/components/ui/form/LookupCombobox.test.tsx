// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import LookupCombobox from './LookupCombobox';

const result = (options: { value: string; label: string }[]) => ({ options, loading: false, loadError: false });

vi.mock('./lookups', () => ({
  usePlateOptions: () => result([{ value: 'SBA1234A', label: 'SBA1234A' }]),
  useCustomerOptions: () => result([{ value: 'Acme Pte Ltd', label: 'Acme Pte Ltd' }]),
  useWorkshopOptions: () => result([]),
  useCceOptions: () => result([]),
  useSalespersonOptions: () => result([]),
  useVehicleTypeOptions: () => result([]),
  useJobTypeOptions: () => result([]),
}));

afterEach(cleanup);

function typeAndLeave(name: string, text: string) {
  const input = screen.getByRole('combobox', { name });
  fireEvent.change(input, { target: { value: text } });
  return input;
}

describe('LookupCombobox master-list fields', () => {
  it('offers no "Use \'…\'" row for an unknown plate and says to pick from the list', () => {
    const onChange = vi.fn();
    render(<LookupCombobox kind="plate" id="p" label="Vehicle plate" value="" onChange={onChange} />);
    const input = typeAndLeave('Vehicle plate', 'szz9');
    expect(screen.queryByRole('option')).toBeNull();
    expect(screen.getByText("No plates match 'SZZ9'")).toBeTruthy();
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText('Pick a plate from the list')).toBeTruthy();
  });

  it('says "Pick a company from the list" for the company field', () => {
    render(<LookupCombobox kind="customer" id="c" label="Company" pickNoun="company" value="" onChange={() => undefined} />);
    fireEvent.blur(typeAndLeave('Company', 'Nobody Ltd'));
    expect(screen.getByText('Pick a company from the list')).toBeTruthy();
  });

  it('keeps showing a legacy customer that is not in the list', () => {
    render(<LookupCombobox kind="customer" id="c" label="Customer" value="Old Name Pte" onChange={() => undefined} />);
    expect((screen.getByRole('combobox', { name: 'Customer' }) as HTMLInputElement).value).toBe('Old Name Pte');
  });
});
