// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import GroupedAccidentTable from './GroupedAccidentTable';
import type { AccidentRow } from './types';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200 })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const row = {
  id: 'a1', vehicleNo: 'SBA1234A', vehicleModel: 'Toyota Hiace', section: 'Active Backlog', claimType: 'OD',
  mxAccidentNo: 'MX9', isOverdue: false, daysInWs: null,
} as unknown as AccidentRow;

function renderTable(onPatch = vi.fn(async () => {})) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <GroupedAccidentTable rows={[row]} register="BACKLOG" page={1} onPage={() => {}} onPatch={onPatch} onAction={async () => {}} />
    </QueryClientProvider>,
  );
  return onPatch;
}

it('shows the claim type spelled out and opens the case drawer read-only', () => {
  renderTable();
  expect(screen.getAllByText('Own damage').length).toBeGreaterThan(0);
  fireEvent.click(screen.getAllByRole('button', { name: 'Open details for SBA1234A' })[0]);
  const drawer = screen.getByRole('dialog');
  expect(within(drawer).getByText('Accident case')).toBeTruthy();
  expect(within(drawer).queryByRole('textbox')).toBeNull();
  expect(within(drawer).getByRole('button', { name: 'Mark repair done for SBA1234A' })).toBeTruthy();
});

it('Edit then Save sends only the changed fields', async () => {
  const onPatch = renderTable();
  fireEvent.click(screen.getAllByRole('button', { name: 'Open details for SBA1234A' })[0]);
  fireEvent.click(screen.getByRole('button', { name: 'Edit case details' }));
  fireEvent.change(screen.getByLabelText('MX accident no'), { target: { value: 'MX10' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Case' }));
  await vi.waitFor(() => expect(onPatch).toHaveBeenCalledWith('a1', { mxAccidentNo: 'MX10' }));
});
