// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CreateVehicleModal, { type CreateFieldDef } from './CreateVehicleModal';
import { vehiclePlateError } from '@/lib/vehiclePlate';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FIELDS: CreateFieldDef[] = [
  { key: 'vehicleNo', label: 'Vehicle no', required: true, validate: vehiclePlateError },
];

function renderModal() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <CreateVehicleModal title="Log accident" endpoint="/api/accidents" fields={FIELDS} open onClose={() => {}} onCreated={() => {}} />
    </QueryClientProvider>,
  );
}

it('shows the plate message inline and blocks submit for an invalid plate', () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  renderModal();
  fireEvent.change(screen.getByLabelText(/Vehicle no/), { target: { value: '<script>alert(0)</script>' } });
  expect(screen.getByText('Enter a valid vehicle plate, e.g. SBA1234A')).toBeTruthy();
  const submit = screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  fireEvent.submit(submit.form ?? document.querySelector('form')!);
  expect(fetchMock).not.toHaveBeenCalled();
});

it('accepts a valid plate without an inline error', () => {
  renderModal();
  fireEvent.change(screen.getByLabelText(/Vehicle no/), { target: { value: 'sba 1234 a' } });
  expect(screen.queryByText('Enter a valid vehicle plate, e.g. SBA1234A')).toBeNull();
  expect((screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled).toBe(false);
});
