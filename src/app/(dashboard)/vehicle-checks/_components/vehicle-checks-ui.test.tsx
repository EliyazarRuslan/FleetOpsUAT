// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BASELINE_ID, CHECK_ID, DETAIL, PAGE } from './fixtures';

const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push, replace: nav.push }),
}));
vi.mock('@/hooks/useModulePermissions', () => ({ useModulePermissions: () => ({ loaded: true, canView: true, canDo: () => false }) }));

import VehicleChecksPage from '../page';
import ReadOnlyDiagram from './ReadOnlyDiagram';
import { PhotoGrid } from './DetailSections';

const fetchMock = vi.fn();
function respond(url: string) {
  if (url.startsWith('/api/vehicle-checks/')) return { success: true, data: DETAIL };
  return { success: true, data: PAGE };
}

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <VehicleChecksPage />
    </QueryClientProvider>,
  );

beforeEach(() => {
  nav.search = '';
  nav.push.mockReset();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => ({ ok: true, status: 200, json: async () => respond(url) }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Vehicle checks page', () => {
  it('renders the table with damage + comparison summaries', async () => {
    renderPage();
    await screen.findAllByText('SNB4821K');
    const table = screen.getByRole('table');
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(within(rows[1]).getByText('SNB4821K')).toBeTruthy();
    expect(within(rows[1]).getByText('Check-in')).toBeTruthy();
    expect(within(rows[1]).getByText('1 major · 2 minor new')).toBeTruthy();
    expect(within(rows[1]).getByText('3 pre-existing')).toBeTruthy();
    expect(within(rows[1]).getByText('−2/8 fuel · 412 km')).toBeTruthy();
    expect(within(rows[1]).getByText('Emailed')).toBeTruthy();
    expect(within(rows[2]).getByText('Check-out')).toBeTruthy();
    expect(within(rows[2]).getByText('Not sent')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('/api/vehicle-checks');
  });

  it('reads filters from the URL into the API query and the form', async () => {
    nav.search = 'plate=SNB4821K&role=CHECK_IN&newDamage=1&page=2';
    renderPage();
    await screen.findByRole('table');
    expect(fetchMock).toHaveBeenCalledWith('/api/vehicle-checks?plate=SNB4821K&role=CHECK_IN&newDamage=1&page=2');
    expect((screen.getByLabelText('Plate') as HTMLInputElement).value).toBe('SNB4821K');
    expect(screen.getByRole('button', { name: 'Check-in' }).getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByRole('switch') as HTMLInputElement).checked).toBe(true);
  });

  it('writes filter changes to the URL (page reset, plate normalised)', async () => {
    nav.search = 'page=3';
    renderPage();
    fireEvent.change(screen.getByLabelText('Plate'), { target: { value: 'snb 4821k' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(nav.push).toHaveBeenLastCalledWith('/vehicle-checks?plate=SNB4821K', { scroll: false });
    fireEvent.click(screen.getByRole('button', { name: 'Checklist' }));
    expect(nav.push).toHaveBeenLastCalledWith('/vehicle-checks?role=CHECKLIST', { scroll: false });
    fireEvent.click(screen.getByRole('switch'));
    expect(nav.push).toHaveBeenLastCalledWith('/vehicle-checks?newDamage=1', { scroll: false });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-10-01' } });
    expect(nav.push).toHaveBeenLastCalledWith('/vehicle-checks?from=2026-10-01', { scroll: false });
  });

  it('opens a row into ?id=', async () => {
    renderPage();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Open details for SNB4821K check' }))[0]);
    expect(nav.push).toHaveBeenLastCalledWith(`/vehicle-checks?id=${CHECK_ID}`, { scroll: false });
  });

  it('a ?id= deep link opens the drawer straight away', async () => {
    nav.search = `id=${CHECK_ID}`;
    renderPage();
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('heading', { name: 'SNB4821K' })).toBeTruthy();
    await within(dialog).findByText('Fist-sized dent');
    expect(within(dialog).getByText(/Locked/)).toBeTruthy();
    const gps = within(dialog).getByRole('link', { name: /GPS 1\.35210, 103\.81980/ });
    expect(gps.getAttribute('target')).toBe('_blank');
    expect(gps.getAttribute('rel')).toContain('noopener');
    expect(within(dialog).getByText('ops@acme.com')).toBeTruthy();
    expect(within(dialog).getByText('Tan Ah Kow')).toBeTruthy();
    expect(within(dialog).getByRole('link', { name: 'Open PDF' }).getAttribute('href')).toBe(DETAIL.voucher!.pdfUrl);
    expect(fetchMock).toHaveBeenCalledWith(`/api/vehicle-checks/${CHECK_ID}`);
    // The condition's capturedAt comes from the phone — labelled as device time (review L7).
    expect(within(dialog).getByText(/^Device time /)).toBeTruthy();
  });

  it('drawer: baseline link and Escape close update the URL', async () => {
    nav.search = `id=${CHECK_ID}`;
    renderPage();
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'View baseline check-out' }));
    expect(nav.push).toHaveBeenLastCalledWith(`/vehicle-checks?id=${BASELINE_ID}`, { scroll: false });
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(nav.push).toHaveBeenLastCalledWith('/vehicle-checks', { scroll: false }));
  });

  it('empty state when nothing matches', async () => {
    fetchMock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: { rows: [], total: 0, page: 1, pageSize: 50 } }) }));
    renderPage();
    expect(await screen.findByText('No vehicle checks found')).toBeTruthy();
  });
});

describe('ReadOnlyDiagram', () => {
  const numbers = new Map(DETAIL.marks.map((m, i) => [m.id, i + 1]));
  it('draws the registry view with numbered pins and no edit affordance', () => {
    render(<ReadOnlyDiagram diagramType="VAN" marks={DETAIL.marks} numbers={numbers} />);
    const svg = screen.getByTestId('readonly-diagram');
    expect(svg.getAttribute('aria-label')).toBe('Left view, 2 marks');
    expect(svg.querySelectorAll('[data-pin]')).toHaveLength(2);
    expect(svg.querySelector('[data-pin="2"] title')?.textContent).toContain('Dent — Cargo panel (L) (New)');
    expect(screen.queryByRole('button', { name: /add|delete|move/i })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Front/ }));
    expect(svg.querySelectorAll('[data-pin]')).toHaveLength(1);
    expect(svg.querySelector('[data-pin="3"]')).toBeTruthy();
  });
});

describe('PhotoGrid', () => {
  it('links the original only when one is stored', () => {
    render(<PhotoGrid photos={DETAIL.photos} numbers={new Map([['m2', 2]])} />);
    const originals = screen.getAllByRole('link', { name: 'Original' });
    expect(originals).toHaveLength(1);
    expect(originals[0].getAttribute('href')).toBe('/api/vehicle-checks/photos/p1/original');
    expect(screen.getByText('Mark 2')).toBeTruthy();
    expect(screen.getByText('Walk-around · front')).toBeTruthy();
  });

  it('shows the server-recorded takenAt as the evidence time (review L7)', () => {
    const photos = [{ ...DETAIL.photos[0], takenAt: '2026-10-20T06:05:00.000Z' }, DETAIL.photos[1]];
    render(<PhotoGrid photos={photos} numbers={new Map([['m2', 2]])} />);
    const time = screen.getByText(/Taken 20 Oct/);
    expect(time.closest('time')?.getAttribute('dateTime')).toBe('2026-10-20T06:05:00.000Z');
    expect(time.closest('time')?.getAttribute('title')).toMatch(/server/i);
    expect(screen.getAllByText(/^Taken /)).toHaveLength(1);
  });
});
