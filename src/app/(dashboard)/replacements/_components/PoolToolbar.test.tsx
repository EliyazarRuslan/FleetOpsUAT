// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PoolFilters, PoolTools } from './PoolToolbar';

afterEach(cleanup);
it('exposes the status filter, the ready-date filter and reset', () => {
  const onReadyFilter = vi.fn(); const onReset = vi.fn();
  render(<PoolFilters statusFilter="Available" onStatusFilter={vi.fn()} readyOnly={true} onReadyFilter={onReadyFilter} onReset={onReset} />);
  fireEvent.click(screen.getByRole('button', { name: 'Ready to return' }));
  expect(onReadyFilter).toHaveBeenCalledWith(false);
  fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
  expect(onReset).toHaveBeenCalledOnce();
  expect(screen.getByRole('combobox', { name: 'Filter replacement status' })).toBeTruthy();
});
it('lists statuses in sentence case', () => {
  const onStatusFilter = vi.fn();
  render(<PoolFilters statusFilter="" onStatusFilter={onStatusFilter} readyOnly={false} onReadyFilter={vi.fn()} onReset={vi.fn()} />);
  fireEvent.click(screen.getByRole('combobox', { name: 'Filter replacement status' }));
  fireEvent.click(screen.getByRole('option', { name: 'Reserved for replacement' }));
  expect(onStatusFilter).toHaveBeenCalledWith('Reserved For Replacement');
});
it('keeps replacement history and driver custody reachable', () => {
  const onOpenHistory = vi.fn();
  render(<PoolTools readyOnly={false} onOpenHistory={onOpenHistory} onOpenCustody={vi.fn()} />);
  fireEvent.click(screen.getByText('History & driver custody'));
  fireEvent.click(screen.getByRole('button', { name: 'Replacement history' }));
  expect(onOpenHistory).toHaveBeenCalledOnce();
});
