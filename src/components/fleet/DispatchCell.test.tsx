// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DispatchCell from './DispatchCell';

afterEach(cleanup);
it('groups dispatch choices and keeps Return secondary without changing permissions', () => {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  render(<QueryClientProvider client={client}><DispatchCell vehicleNumber="TEST123" mode="fleet" /></QueryClientProvider>);
  expect(screen.queryByRole('button', { name: /^Recovery$/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Dispatch TEST123' }));
  expect(screen.getByRole('option', { name: 'Recovery' })).toBeTruthy();
  expect(screen.getByRole('option', { name: 'Non-Recovery' })).toBeTruthy();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Dispatch TEST123' }), { key: 'Escape' });
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(screen.getByRole('button', { name: 'Vehicle Return' })).toBeTruthy();
});
