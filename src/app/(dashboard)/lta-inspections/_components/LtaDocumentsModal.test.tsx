// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import LtaDocumentsModal from './LtaDocumentsModal';
import type { LtaInspection } from './types';

vi.mock('@/components/ui/Toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const DOC = {
  id: 'doc-1',
  docType: 'ROAD_TAX',
  originalName: 'road-tax-2026.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 2048,
  url: '/uploads/lta/road-tax-2026.pdf',
};

const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
  const body = init?.method === 'DELETE' ? { success: true, data: null } : { success: true, data: [DOC] };
  return new Response(JSON.stringify(body), { status: 200 });
});

beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderModal() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const inspection = { id: 'lta-1', vehicleNumber: 'SBA1234A' } as LtaInspection;
  render(
    <QueryClientProvider client={client}>
      <LtaDocumentsModal inspection={inspection} onClose={() => undefined} />
    </QueryClientProvider>,
  );
}

const deleteCalls = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE');

describe('LtaDocumentsModal delete', () => {
  it('asks for confirmation naming the document before deleting', async () => {
    renderModal();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete road-tax-2026.pdf' }));

    expect(screen.getByText('Delete document?')).toBeTruthy();
    expect(screen.getByText('road-tax-2026.pdf (Road tax) will be removed from SBA1234A. This can\'t be undone.')).toBeTruthy();
    expect(deleteCalls()).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Delete document' }));
    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    expect(deleteCalls()[0][0]).toBe('/api/lta-inspections/lta-1/documents/doc-1');
  });

  it('keeps the document when the confirmation is cancelled', async () => {
    renderModal();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete road-tax-2026.pdf' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Delete document?')).toBeNull());
    expect(deleteCalls()).toHaveLength(0);
  });
});
