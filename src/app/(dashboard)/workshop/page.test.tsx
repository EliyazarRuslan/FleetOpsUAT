// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import WorkshopPage from './page';
vi.mock('@/hooks/useModulePermissions', () => ({useModulePermissions: () => ({canDo: () => true})}));
vi.mock('./_components/QuotationPanel', () => ({default: () => null}));
vi.mock('./_components/CheckInForm', () => ({default: () => null}));
vi.mock('@/components/fleet/WorkshopHistoryPanel', () => ({default: () => null}));
vi.mock('./_components/WorkshopSummary', () => ({default: () => <p>Summary</p>}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it('uses the true total, pages older jobs and resets pagination on search', async () => {
  const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () => new Response(JSON.stringify({success:true,data:[],meta:{total:310,page:1,limit:50}})));
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><WorkshopPage /></QueryClientProvider>);
  await waitFor(() => expect(screen.getByText('310 active jobs')).toBeTruthy());
  fireEvent.click(screen.getByRole('button',{name:'Next page'}));
  await waitFor(() => expect(fetchMock.mock.calls.some(call => String(call[0]).includes('page=2'))).toBe(true));
  fireEvent.change(screen.getByRole('searchbox',{name:'Search workshop jobs'}),{target:{value:'TEST1'}});
  await waitFor(() => expect(fetchMock.mock.calls.some(call => String(call[0]).includes('page=1') && String(call[0]).includes('q=TEST1'))).toBe(true));
});
it('returns to a valid page when the last page disappears', async () => {
  let total = 51;
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({success:true,data:[],meta:{total,page:1,limit:50}})));
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><WorkshopPage /></QueryClientProvider>);
  await waitFor(() => expect(screen.getByText('51 active jobs')).toBeTruthy());
  total = 50;
  fireEvent.click(screen.getByRole('button',{name:'Next page'}));
  await waitFor(() => expect(screen.getByText('50 active jobs')).toBeTruthy());
  await waitFor(() => expect(screen.queryByRole('navigation',{name:'Pagination'})).toBeNull());
});
