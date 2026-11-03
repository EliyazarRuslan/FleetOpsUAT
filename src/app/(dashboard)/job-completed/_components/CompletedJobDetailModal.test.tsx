// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CompletedJobDetailModal from './CompletedJobDetailModal';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderDrawer(onClose: () => void) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ success: false, error: 'nope' }), { status: 200 })),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CompletedJobDetailModal jobId="J1" onClose={onClose} />
    </QueryClientProvider>,
  );
}

describe('CompletedJobDetailModal', () => {
  it('closes on Escape', async () => {
    const onClose = vi.fn();
    renderDrawer(onClose);
    await screen.findByRole('dialog');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
