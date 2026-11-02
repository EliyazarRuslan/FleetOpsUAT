// @vitest-environment jsdom
import React, { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useConfirmedUserId } from './useTableViewsDoc';

function Probe({ enabled, onId }: { enabled: boolean; onId: (id: number | null) => void }) {
  const { userId } = useConfirmedUserId(enabled);
  useEffect(() => { onId(userId); });
  return null;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('useConfirmedUserId', () => {
  it('resolves after being enabled later with a warm auth-me cache (Command Center Board → Table)', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: { id: 9 } })));
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // Another component already loaded auth-me (fresh by its own 5-minute staleTime).
    client.setQueryData(['auth-me'], { success: true, data: { id: 9 } });
    let latest: number | null = -1;
    const ui = (enabled: boolean) => (
      <QueryClientProvider client={client}><Probe enabled={enabled} onId={(id) => { latest = id; }} /></QueryClientProvider>
    );
    const { rerender } = render(ui(false));
    expect(latest).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    rerender(ui(true));
    await waitFor(() => expect(latest).toBe(9));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never trusts a cached id from before mount: waits for a fresh answer', async () => {
    let resolve: (r: Response) => void = () => {};
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => { resolve = r; })));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['auth-me'], { success: true, data: { id: 1 } });
    const seen: Array<number | null> = [];
    render(<QueryClientProvider client={client}><Probe enabled onId={(id) => seen.push(id)} /></QueryClientProvider>);
    expect(seen.every((id) => id === null)).toBe(true);
    resolve(new Response(JSON.stringify({ success: true, data: { id: 2 } })));
    await waitFor(() => expect(seen.at(-1)).toBe(2));
    expect(seen).not.toContain(1);
  });
});
