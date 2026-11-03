// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CreateVehicleModal, { type CreateFieldDef } from './CreateVehicleModal';

afterEach(cleanup);

const FIELDS: CreateFieldDef[] = [{ key: 'vehicleNo', label: 'Vehicle no', required: true }];

function renderModal() {
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CreateVehicleModal title="Log accident" endpoint="/api/accidents" fields={FIELDS} open onClose={onClose} onCreated={() => {}} />
    </QueryClientProvider>,
  );
  return onClose;
}

it('focuses the first field and closes on Escape while untouched', () => {
  const onClose = renderModal();
  const field = screen.getByLabelText(/Vehicle no/);
  expect(document.activeElement).toBe(field);
  fireEvent.keyDown(field, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('asks "Discard changes?" once something is typed', () => {
  const onClose = renderModal();
  const field = screen.getByLabelText(/Vehicle no/);
  fireEvent.change(field, { target: { value: 'SBA1234A' } });
  fireEvent.keyDown(field, { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});
