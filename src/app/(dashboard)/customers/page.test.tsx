// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const m = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock('next/navigation', () => ({ useSearchParams: () => m.params, usePathname: () => '/customers', useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));

import CustomersPage from './page';

const CUSTOMERS = [
  { id: 'c1', code: 'ACME1', name: 'Acme One', agreementCount: 1 },
  { id: 'c2', code: 'ACME', name: 'Acme Pte Ltd', agreementCount: 3 },
];

function renderPage(query: string) {
  m.params = new URLSearchParams(query);
  const fetchMock = vi.fn(async (url: string) => ({
    ok: true,
    status: 200,
    json: async () => (String(url).startsWith('/api/customers?')
      ? { success: true, data: CUSTOMERS, meta: { total: 2, page: 1, limit: 100, totalPages: 1 } }
      : { success: true, data: [] }),
  }));
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><CustomersPage /></QueryClientProvider>);
  return fetchMock;
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('customers page ?code= deep link', () => {
  it('seeds the search with the code and expands the matching row', async () => {
    const fetchMock = renderPage('code=ACME');
    expect((screen.getByPlaceholderText('Search customer name, code or plate') as HTMLInputElement).value).toBe('ACME');
    await waitFor(() => expect(screen.getAllByRole('region', { name: 'Agreements' }).length).toBeGreaterThan(0));
    const listCall = fetchMock.mock.calls.map((c) => String(c[0])).find((u) => u.startsWith('/api/customers?'))!;
    expect(new URL(listCall, 'http://x').searchParams.get('q')).toBe('ACME');
    // Only the exact code expands, not the ACME1 prefix match.
    const panels = screen.getAllByRole('region', { name: 'Agreements' });
    const expandedRow = panels.map((p) => p.closest('td')).find(Boolean)!;
    expect(expandedRow.textContent).toContain('Acme Pte Ltd');
    expect(expandedRow.textContent).not.toContain('Acme One');
  });

  it('without a code, behaves as before: empty search, nothing expanded', async () => {
    renderPage('');
    await waitFor(() => expect(screen.getAllByText('Acme One').length).toBeGreaterThan(0));
    expect((screen.getByPlaceholderText('Search customer name, code or plate') as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('region', { name: 'Agreements' })).toBeNull();
  });
});

it('keeps a clipped customer name inside one native expand button for Enter and Space', async () => {
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(300);
  renderPage('');
  const name = (await screen.findAllByText('Acme One')).find(el => el.closest('td'))!;
  const button = name.closest('button')!;
  expect(button.querySelector('[tabindex]')).toBeNull();
  fireEvent.mouseEnter(name);
  expect(button.querySelector('[role="tooltip"]')).toBeNull();
  button.focus();
  for (const [key, expanded] of [['Enter', 'true'], [' ', 'false']]) {
    expect(document.activeElement).toBe(button);
    expect(fireEvent.keyDown(button, { key })).toBe(true);
    expect(fireEvent.keyUp(button, { key })).toBe(true);
    // jsdom does not synthesize the native click for uncancelled keyboard activation.
    fireEvent.click(button, { detail: 0 });
    expect(button.getAttribute('aria-expanded')).toBe(expanded);
  }
});
