// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import PoolToolbar from './PoolToolbar';

afterEach(cleanup);
it('exposes the ready-date filter and reset beside pool actions', () => {
  const onReadyFilter = vi.fn(); const onReset = vi.fn();
  render(<PoolToolbar statsLoading={false} isError={false} vehicleCount={5} canExport={false}
    onOpenHistory={vi.fn()} onOpenCustody={vi.fn()} statusFilter="Available" onStatusFilter={vi.fn()}
    readyOnly={true} onReadyFilter={onReadyFilter} onReset={onReset} canCreate={false} onCreate={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Ready to Return' }));
  expect(onReadyFilter).toHaveBeenCalledWith(false);
  fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
  expect(onReset).toHaveBeenCalledOnce();
  expect(screen.queryByRole('button', { name: /New Vehicle/ })).toBeNull();
  expect(screen.getByRole('combobox', { name: 'Filter replacement status' })).toBeTruthy();
  expect(screen.getByText('5 matching vehicles')).toBeTruthy();
});
it('retains secondary actions and permission-gated creation and export', () => {
  const onOpenHistory = vi.fn(); const onCreate = vi.fn();
  render(<PoolToolbar statsLoading={false} isError={false} vehicleCount={4} canExport={false}
    onOpenHistory={onOpenHistory} onOpenCustody={vi.fn()} statusFilter="" onStatusFilter={vi.fn()}
    readyOnly={false} onReadyFilter={vi.fn()} onReset={vi.fn()} canCreate={true} onCreate={onCreate} />);
  fireEvent.click(screen.getByRole('button', { name: '+ New Vehicle' }));
  expect(onCreate).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText('History, driver custody & export'));
  fireEvent.click(screen.getByRole('button', { name: 'Replacement History' }));
  expect(onOpenHistory).toHaveBeenCalledOnce();
  expect((screen.getByRole('button', { name: 'Export all' }) as HTMLButtonElement).disabled).toBe(true);
});
