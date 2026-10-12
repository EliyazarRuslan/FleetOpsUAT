// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AssignRegisterModal from './AssignRegisterModal';

afterEach(cleanup);

function renderModal(onConfirm = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  render(
    <QueryClientProvider client={client}>
      <AssignRegisterModal vehicleNumber="TEST123" isPending={false} onConfirm={onConfirm} onClose={() => {}} />
    </QueryClientProvider>,
  );
  return onConfirm;
}

it('defaults to the Replacement Pool and emits target + remarks on confirm', () => {
  const onConfirm = renderModal();
  fireEvent.change(screen.getByLabelText('Remarks'), { target: { value: 'spare unit' } });
  fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
  expect(onConfirm).toHaveBeenCalledWith({ target: 'pool', category: null, remarks: 'spare unit' });
});

it('hides the category picker for Long Term (flat register)', () => {
  renderModal();
  expect(screen.getByLabelText('Category')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Register'));
  fireEvent.click(screen.getByRole('option', { name: 'Long Term' }));
  expect(screen.queryByLabelText('Category')).toBeNull();
});
