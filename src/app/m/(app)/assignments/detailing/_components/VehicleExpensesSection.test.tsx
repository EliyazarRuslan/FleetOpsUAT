// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import VehicleExpensesSection from './VehicleExpensesSection';
import type { VehicleExpenseRow } from './types';

afterEach(cleanup);
const row: VehicleExpenseRow = { type: 'Petrol', amount: '30.99', billable: 'YES', ccrClaim: 'NO', photoUrls: [], forVehicle: '' };
const base = {
  rows: [row], pickedPhotos: [[]], onRowChange: vi.fn(), onRowPhotosChange: vi.fn(), onAddRow: vi.fn(), onRemoveRow: vi.fn(),
  locked: false, busy: false, errors: [null], userVehicle: 'SNN8731G', replacementVehicle: 'SMC3685J', hideReplacement: false,
};

describe('VehicleExpensesSection vehicle select', () => {
  it('offers both plates and reports the role', () => {
    const onRowChange = vi.fn();
    render(<VehicleExpensesSection {...base} onRowChange={onRowChange} />);
    const select = screen.getByLabelText('Vehicle') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['— (unspecified)', 'SNN8731G (user)', 'SMC3685J (replacement)']);
    fireEvent.change(select, { target: { value: 'REPLACEMENT' } });
    expect(onRowChange).toHaveBeenCalledWith(0, { forVehicle: 'REPLACEMENT' });
  });
  it('hides the replacement option when the planner marked none', () => {
    render(<VehicleExpensesSection {...base} hideReplacement />);
    expect([...(screen.getByLabelText('Vehicle') as HTMLSelectElement).options]).toHaveLength(2);
  });
  it('locks the select on completed jobs', () => {
    render(<VehicleExpensesSection {...base} locked />);
    expect((screen.getByLabelText('Vehicle') as HTMLSelectElement).disabled).toBe(true);
  });
});
