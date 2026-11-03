// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LegacyQuotationLinkSetting from './LegacyQuotationLinkSetting';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('LegacyQuotationLinkSetting', () => {
  it('shows the stored state and saves the flip', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => ({
      ok: true,
      json: async () => ({ success: true, data: { legacyLinkEnabled: init?.method === 'PATCH' ? false : true } }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><LegacyQuotationLinkSetting /></QueryClientProvider>);
    const sw = screen.getByRole('switch', { name: 'Legacy quotation links' });
    await waitFor(() => expect(sw.getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(sw);
    await waitFor(() => expect(sw.getAttribute('aria-checked')).toBe('false'));
    const call = fetchMock.mock.calls.find(([, i]) => i?.method === 'PATCH')!;
    expect(call[1]?.body).toBe(JSON.stringify({ legacyLinkEnabled: false }));
  });
});
