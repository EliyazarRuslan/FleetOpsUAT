// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PreopenQcSection from './PreopenQcSection';

vi.mock('@/components/ui/Toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const SAVED = { enforcement: 'warn', tyreMaxAgeYears: 5, treadReplaceMm: 3, legalTreadMm: 1.6 };

type Reply = { status: number; body: unknown };
const ok = (data: unknown): Reply => ({ status: 200, body: { success: true, data } });

function mockFetch(patchReply: (body: Record<string, unknown>) => Reply = (b) => ok({ ...SAVED, ...b })) {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    const reply = init?.method === 'PATCH' ? patchReply(JSON.parse(String(init.body))) : ok(SAVED);
    return { ok: reply.status < 400, status: reply.status, json: async () => reply.body };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const patchBodies = (fetchMock: ReturnType<typeof mockFetch>) =>
  fetchMock.mock.calls.filter(([, i]) => i?.method === 'PATCH').map(([url, i]) => [url, JSON.parse(String(i?.body))]);

const renderSection = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><PreopenQcSection /></QueryClientProvider>);
};

beforeEach(() => vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true'));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('PreopenQcSection', () => {
  it('renders nothing and fetches nothing while the flag is off', () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', '');
    const fetchMock = mockFetch();
    const { container } = renderSection();
    expect(container).toBeEmptyDOMElement();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the enforcement choice, both thresholds and the fixed legal minimum', async () => {
    mockFetch();
    renderSection();
    const mode = await screen.findByRole('combobox', { name: 'Handover enforcement' });
    expect(mode).toHaveTextContent('Warn');
    expect(screen.getByText(
      'Warn lets deliveries go ahead and logs them. Block stops a delivery without a QC-passed pre-open; a manager can override.',
    )).toBeInTheDocument();
    fireEvent.click(mode);
    expect(screen.getByRole('option', { name: 'Warn' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Block' })).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: /Replace tyres older than/ })).toHaveValue(5);
    expect(screen.getByRole('spinbutton', { name: /Replace tread below/ })).toHaveValue(3);
    expect(screen.getByText(/Legal minimum tread: 1\.6 mm/)).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton', { name: /Legal/ })).toBeNull();
  });

  // tyreFlags uses a strict '<' (exactly 1.6 mm is REPLACE_SOON, not LEGAL).
  it('describes the legal tread rule as strictly below, matching tyreFlags', async () => {
    mockFetch();
    renderSection();
    expect(await screen.findByText('Tread below the legal minimum always fails.')).toBeInTheDocument();
    expect(screen.queryByText(/at or below/)).toBeNull();
  });

  it('saves only the keys that changed', async () => {
    const fetchMock = mockFetch();
    renderSection();
    const save = await screen.findByRole('button', { name: 'Save pre-open settings' });
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole('combobox', { name: 'Handover enforcement' }));
    fireEvent.click(screen.getByRole('option', { name: 'Block' }));
    fireEvent.change(screen.getByRole('spinbutton', { name: /Replace tread below/ }), { target: { value: '2.5' } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(patchBodies(fetchMock)).toEqual([
      ['/api/settings/preopen-qc', { enforcement: 'block', treadReplaceMm: 2.5 }],
    ]));
  });

  it('will not save a threshold outside its range', async () => {
    const fetchMock = mockFetch();
    renderSection();
    const tread = await screen.findByRole('spinbutton', { name: /Replace tread below/ });
    fireEvent.change(tread, { target: { value: '1.2' } });
    expect(screen.getByRole('button', { name: 'Save pre-open settings' })).toBeDisabled();
    expect(screen.getByText(/Between 1\.6 and 10/)).toBeInTheDocument();
    expect(patchBodies(fetchMock)).toEqual([]);
  });

  it('shows an inline alert when the save is refused with 503', async () => {
    mockFetch(() => ({ status: 503, body: { success: false, error: 'Settings are unavailable right now — try again shortly' } }));
    renderSection();
    fireEvent.change(await screen.findByRole('spinbutton', { name: /Replace tyres older than/ }), { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save pre-open settings' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Settings are unavailable right now — try again shortly');
  });

  it('shows an inline alert when the settings cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, json: async () => ({ success: false, error: 'Settings are unavailable right now — try again shortly' }) })));
    renderSection();
    expect(await screen.findByRole('alert')).toHaveTextContent('Settings are unavailable right now — try again shortly');
  });
});
