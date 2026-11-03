// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DispatchCell from './DispatchCell';

afterEach(cleanup);

function renderCell(mode: 'fleet' | 'idle') {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  render(<QueryClientProvider client={client}><DispatchCell vehicleNumber="TEST123" mode={mode} /></QueryClientProvider>);
}

it('groups dispatch choices and keeps Return secondary without changing permissions', () => {
  renderCell('fleet');
  expect(screen.queryByRole('button', { name: /^Recovery$/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Dispatch TEST123' }));
  expect(screen.getByRole('option', { name: 'Recovery' })).toBeTruthy();
  expect(screen.getByRole('option', { name: 'Non-Recovery' })).toBeTruthy();
  expect(screen.getByRole('option', { name: 'Availability / Replacement' })).toBeTruthy();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Dispatch TEST123' }), { key: 'Escape' });
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(screen.getByRole('button', { name: 'Vehicle Return' })).toBeTruthy();
});

it('opens the register modal from the dispatch menu', () => {
  renderCell('fleet');
  fireEvent.click(screen.getByRole('button', { name: 'Dispatch TEST123' }));
  fireEvent.click(screen.getByRole('option', { name: 'Availability / Replacement' }));
  expect(screen.getByRole('dialog', { name: /Add to availability \/ replacement · TEST123/  })).toBeTruthy();
});

it('idle mode offers the register action next to Open rental', () => {
  renderCell('idle');
  expect(screen.getByRole('button', { name: /Open rental/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Availability / Replacement' }));
  expect(screen.getByRole('dialog', { name: /Add to availability \/ replacement · TEST123/  })).toBeTruthy();
});
