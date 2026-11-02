// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import HistoryTimeline from './HistoryTimeline';
import TypeFilterBand from './TypeFilterBand';
import VehicleHeaderCard from './VehicleHeaderCard';
import PlateSearchInput from './PlateSearchInput';
import VehicleHistoryView from './VehicleHistoryView';
import { TYPE_ORDER } from '../_lib/eventTypes';
import type { VehicleHistorySummary } from '../_lib/types';
vi.mock('./PhotoLightbox', () => ({ default: () => null }));
vi.mock('@/hooks/useModulePermissions', () => ({ useModulePermissions: () => ({ canDo: () => true }) }));
afterEach(cleanup);
const counts = Object.fromEntries(TYPE_ORDER.map(t => [t, t === 'job' ? 2 : 0])) as VehicleHistorySummary['counts'];
const event = { id: 'job:1', type: 'job' as const, at: '2026-09-02T02:24:00Z', title: 'Detailing job created', meta: { Scope: 'Inspection' }, link: '/command-center?job=1' };
const timeline = { events: [event], loading: false, error: null, onRetry: vi.fn(), hasMore: false, loadingMore: false, onLoadMore: vi.fn(), filtered: false };
it('preserves records and blocks export when summary sources fail', () => {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });
  client.setQueryData(['vh-summary', 'TEST123'], { vehicle: null, totalEvents: 0, counts, firstEventAt: '2026-09-03T00:00:00Z', failedSources: ['wash'] });
  client.setQueryData(['vh-events', 'TEST123', null, null, ''], { pages: [{ events: [event], nextBefore: null }], pageParams: [null] });
  render(<QueryClientProvider client={client}><VehicleHistoryView vehicleNumber="TEST123" /></QueryClientProvider>);
  expect(screen.getByText(/Incomplete history — unavailable sources/)).toBeTruthy();
  expect(screen.getByText('Detailing job created')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Export' }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByText('Nothing on record for TEST123')).toBeNull();
});
it('shows relevant filters first and exposes other types on demand', () => {
  render(<TypeFilterBand counts={counts} selected={[]} onToggle={vi.fn()} onClear={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'All activity' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByRole('button', { name: /Workshop/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /More filters/ }));
  expect(screen.getByRole('button', { name: /Workshop/ })).toBeTruthy();
});
it('lets a selected zero-count filter be removed', () => {
  const toggle = vi.fn();
  render(<TypeFilterBand counts={counts} selected={['wash']} onToggle={toggle} onClear={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Wash/ }));
  expect(toggle).toHaveBeenCalledWith('wash');
});
it('keeps a failed summary source selectable with an unknown count', () => {
  const toggle = vi.fn();
  render(<TypeFilterBand counts={counts} failedSources={['wash']} selected={[]} onToggle={toggle} onClear={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /More filters/ }));
  fireEvent.click(screen.getByRole('button', { name: /Wash.*—/ }));
  expect(toggle).toHaveBeenCalledWith('wash');
});
it('retains pagination when the server has more than the loaded records', () => {
  render(<HistoryTimeline {...timeline} hasMore />);
  expect(screen.getByRole('button', { name: 'Older' })).toBeTruthy();
});
it('labels vehicle identity fields individually', () => {
  render(<VehicleHeaderCard vehicleNumber="TEST123" loading={false} summary={{ vehicle: { vehicleNumber: 'TEST123', model: 'Test car', company: 'Test customer', cceOwner: 'Owner', status: null }, totalEvents: 2, firstEventAt: null, counts }} />);
  expect(screen.getByText('Model')).toBeTruthy();
  expect(screen.getByText('Customer')).toBeTruthy();
  expect(screen.getByText('CCE')).toBeTruthy();
});
it('shows a missing identity fact as an em dash named "Not recorded", with the plate as the h2', () => {
  render(<VehicleHeaderCard vehicleNumber="TEST123" loading={false} summary={{ vehicle: { vehicleNumber: 'TEST123', model: 'Test car', company: null, cceOwner: '', status: 'ACTIVE' }, totalEvents: 2, firstEventAt: '2026-09-02T02:24:00Z', counts }} />);
  expect(screen.getByRole('heading', { level: 2, name: 'TEST123' })).toBeTruthy();
  expect(screen.getAllByText('Not recorded')).toHaveLength(2);
  expect(screen.getByText('Active')).toBeTruthy();
  expect(screen.getByText('since 02 Sep 2026')).toBeTruthy();
});
it('removes unnecessary pagination and gives event actions visible labels', () => {
  render(<HistoryTimeline {...timeline} />);
  expect(screen.queryByRole('button', { name: 'Newer' })).toBeNull();
  expect(screen.queryByText('Beginning of history')).toBeNull();
  expect(screen.getByRole('link', { name: /Open source/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Show details/ }));
  expect(screen.getByText('Inspection')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Hide details/ })).toBeTruthy();
});
it('does not claim no history when a source failed', () => {
  render(<HistoryTimeline {...timeline} events={[]} incomplete />);
  expect(screen.queryByText('Nothing recorded yet')).toBeNull();
  expect(screen.getByText('History is incomplete')).toBeTruthy();
});
it('offers explicit search submission with a visible label', () => {
  const select = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });
  render(<QueryClientProvider client={client}><PlateSearchInput onSelect={select} /></QueryClientProvider>);
  fireEvent.change(screen.getByRole('combobox'), { target: { value: ' test123 ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(select).toHaveBeenCalledWith('TEST123');
  expect(screen.getByText('Vehicle number').className).not.toContain('sr-only');
});
