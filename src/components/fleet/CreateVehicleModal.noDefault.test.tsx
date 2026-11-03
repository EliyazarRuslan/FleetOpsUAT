// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CreateVehicleModal, { type CreateFieldDef } from './CreateVehicleModal';

afterEach(cleanup);

const OPTIONS = [{ value: 'OD', label: 'Own damage' }, { value: 'TP', label: 'Third party' }];

function renderWith(fields: CreateFieldDef[]) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CreateVehicleModal title="Log accident" endpoint="/api/accidents" fields={fields} open onClose={() => {}} onCreated={() => {}} />
    </QueryClientProvider>,
  );
}

it('a required noDefault select starts empty and blocks Create', () => {
  renderWith([{ key: 'claimType', label: 'Claim type', type: 'select', required: true, noDefault: true, placeholder: 'Select claim type', options: OPTIONS }]);
  expect(screen.getByText('Select claim type')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled).toBe(true);
});

it('other selects still default to their first option', () => {
  renderWith([{ key: 'claimType', label: 'Claim type', type: 'select', required: true, options: OPTIONS }]);
  expect(screen.getByText('Own damage')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled).toBe(false);
});
