import { render } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import { createVendorQueryClient } from '../_lib/vendorQueryClient';

export interface Route {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

/** Stub fetch by "METHOD path"; each key holds a queue (last entry repeats). */
export function stubVendorFetch(routes: Record<string, Route | Route[]>) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url}`;
    const entry = routes[key];
    if (!entry) throw new Error(`unexpected fetch ${key}`);
    const queue = Array.isArray(entry) ? entry : [entry];
    const next = queue.length > 1 ? queue.shift()! : queue[0];
    return new Response(JSON.stringify(next.body), {
      status: next.status,
      headers: { 'Content-Type': 'application/json', ...next.headers },
    });
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

export function renderWithVendorClient(ui: React.ReactElement) {
  const client = createVendorQueryClient(vi.fn());
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

export const ANON: Route = { status: 401, body: { success: false, error: 'Not signed in' } };
