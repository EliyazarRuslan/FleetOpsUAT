// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, it, expect } from 'vitest';
import CompletedJobExpenses from './CompletedJobExpenses';

afterEach(cleanup);

describe('CompletedJobExpenses', () => {
  it('lists rows with plate, billable and claim flags', () => {
    render(
      <CompletedJobExpenses
        rows={[
          { type: 'Petrol', amount: 30.99, billableToCustomer: true, ccrClaim: false, vehicleNumber: 'SMC3685J', forVehicle: 'REPLACEMENT' },
          { type: 'ERP', amount: 4, billableToCustomer: false, ccrClaim: true },
        ]}
      />,
    );
    expect(screen.getByText('SMC3685J')).toBeTruthy();
    expect(screen.getByText('(replacement)')).toBeTruthy();
    expect(screen.getByText('SGD 30.99')).toBeTruthy();
    expect(screen.getAllByText('Yes')).toHaveLength(2);
    expect(screen.getAllByText('No')).toHaveLength(2);
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });
});
