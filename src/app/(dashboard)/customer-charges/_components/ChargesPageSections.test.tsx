// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ChargesListSection } from './ChargesPageSections';

afterEach(cleanup);

it('offers a retry instead of the empty-state create action after a failed load', async () => {
  const refetch = vi.fn();
  const query = { isError: true, isPending: false, error: new Error('Offline'), refetch };
  render(<ChargesListSection query={query} charges={[]} hasFilters={false} busy={false} canDo={() => true}
    onNew={vi.fn()} onEdit={vi.fn()} onSend={vi.fn()} onMarkPaid={vi.fn()} onWaive={vi.fn()} onDispute={vi.fn()} />);
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(screen.queryByText('No customer charges')).toBeNull();
  expect(screen.queryByRole('button', { name: /New Charge/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(refetch).toHaveBeenCalledOnce());
});
