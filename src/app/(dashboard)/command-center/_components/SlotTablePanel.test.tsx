// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SlotTablePanel from './SlotTablePanel';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it('starts with essential columns and can reveal all columns without losing rows', () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  render(<QueryClientProvider client={client}><SlotTablePanel
    slot={{ key: '0930', label: 'Morning' }} slotIndex={0} date="2026-09-11" jobs={[]}
    ghosts={[{ id: 'old-job', slot: '0930', movedToDate: '2026-09-12', vehicleNumber: 'TEST123', vehicleModel: null, company: 'Example', jobScope: 'Service', jobPic: null }]}
    detail={{ pics: [] }} isLoading={false} isError={false} isFetching={false} refetch={vi.fn()}
    collapsed={false} onToggleCollapse={vi.fn()} expandedId={null} setExpandedId={vi.fn()}
    addingSlot={null} setAddingSlot={vi.fn()} setCreateModalSlot={vi.fn()} setShowCreateModal={vi.fn()}
    needsYouFilter={null} handleSave={vi.fn()} setSendTarget={vi.fn()} invalidateDetailing={vi.fn()}
  /></QueryClientProvider>);
  const table = screen.getByRole('table');
  expect(table.getAttribute('data-columns')).toBe('essential');
  fireEvent.click(screen.getByRole('button', { name: 'Show all columns for Morning' }));
  expect(table.getAttribute('data-columns')).toBe('all');
  expect(table.className).toContain('[&>thead>tr>th]:table-cell');
  expect(screen.getByText('Actions').closest('th')?.className).toContain('relative');
  expect(screen.getByText('TEST123')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Show essential columns for Morning' }));
  expect(table.getAttribute('data-columns')).toBe('essential');
});
