// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const nav = vi.hoisted(() => ({ search: 'status=pending_approval' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => '/quotations',
  useRouter: () => ({ replace: (url: string) => { nav.search = url.split('?')[1] ?? ''; } }),
}));
vi.mock('@/hooks/useModulePermissions', () => ({ useModulePermissions: () => ({ canCreate: true, canDo: () => true }) }));

import QuotationsPage from './page';

const Q = { id: 1, quotation_ref: 'QT-20261012-0001', wo_num: null, customer_code: 'C1', customer_name: 'Acme', vehicle_regno: 'SNA1A', subtotal: 100, tax_amount: 9, total_amount: 109, status: 'draft', valid_until: null, notes: null, item_count: 1, created_at: '2026-10-12T01:00:00Z', created_by: null };

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ quotations: [Q], pagination: { page: 1, limit: 50, total: 1, pages: 1 } }))));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('asks the API for quotations pending approval when that filter is in the URL', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><QuotationsPage /></QueryClientProvider>);
  await waitFor(() => expect(screen.getAllByText('QT-20261012-0001').length).toBeGreaterThan(0));
  expect(String(vi.mocked(fetch).mock.calls[0][0])).toContain('status=pending_approval');
  expect(screen.getByRole('link', { name: /Export/ })).toBeTruthy();
});
