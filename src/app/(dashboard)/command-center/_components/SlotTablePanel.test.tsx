// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { DetailingJob } from '../_lib/types';
import { COMMAND_CENTER_VIEWS_CONFIG } from '../_lib/slotTable.columns';
import { job, renderBoard, stubPrefServer } from './slotTable/slotTableTestHarness';

vi.mock('./JobDetailExpanded', () => ({
  default: ({ job: j }: { job: DetailingJob }) => <div data-testid="job-detail">Detail {j.vehicleNumber}</div>,
}));

const VIEW_ID = '33333333-3333-4333-8333-333333333333';
const JOBS = [
  job({ id: 'j1', vehicleNumber: 'SCC300C', company: 'Zeta', jobPic: 'Amy' }),
  job({ id: 'j2', vehicleNumber: 'SAA100A', company: 'Alpha', jobPic: 'Ben' }),
];
const GHOST = { id: 'g1', slot: '0930', movedToDate: '2026-09-12', vehicleNumber: 'SGG999G', vehicleModel: null, company: 'Ghost', jobScope: 'Service', jobPic: null };
const TWO_PANELS = [{ jobs: JOBS }, { jobs: JOBS, slot: { key: '1400', label: 'Afternoon' }, slotIndex: 1 }];

function savedView(partial: Record<string, unknown> = {}) {
  return {
    v: 1,
    activeViewId: VIEW_ID,
    views: [{
      id: VIEW_ID, name: 'Ops', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
      columns: [{ key: 'company', visible: false }, { key: 'remarks', visible: true }],
      sort: { key: 'vehicleNumber', dir: 'asc' }, filters: {},
      ...partial,
    }],
  };
}

const headers = (table: HTMLElement) => within(table).getAllByRole('columnheader').map((th) => th.textContent?.trim());
const order = (table: HTMLElement) => within(table).getAllByRole('row').slice(1)
  .map((tr) => tr.querySelectorAll('td')[1]?.querySelector('.text-sm')?.textContent ?? '');

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Command Center table with saved views', () => {
  it('Standard equals the old Essential set: 9 of 13 columns', async () => {
    stubPrefServer();
    renderBoard({ panels: [{ jobs: JOBS }] });
    const table = screen.getByRole('table');
    expect(headers(table)).toEqual(['Job PIC', 'Vehicle', 'Company', 'Job Scope', 'CCR/SRT', 'Job Time', 'Repl. Vehicle', 'Status', 'Actions']);
    expect(within(table).getByText(/Showing 9 of 13 columns/)).toBeTruthy();
    expect(COMMAND_CENTER_VIEWS_CONFIG.columns.filter((c) => c.defaultVisible === false).map((c) => c.key))
      .toEqual(['workshop', 'address', 'remarks', 'vehReplRemarks']);
    expect(await screen.findByRole('button', { name: 'Views: Standard' })).toBeTruthy();
  });

  it('"All columns" is a page-level working edit that marks the view unsaved', async () => {
    const server = stubPrefServer();
    renderBoard({ panels: TWO_PANELS });
    await waitFor(() => expect(server.calls.some((c) => c.url.startsWith('/api/user-preferences'))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'All columns' }));
    for (const table of screen.getAllByRole('table')) expect(headers(table)).toHaveLength(13);
    expect(screen.getByRole('button', { name: 'Views: Standard, unsaved changes' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Essential columns' }));
    expect(screen.getByRole('button', { name: 'Views: Standard' })).toBeTruthy();
    expect(server.calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('one set of columns drives every panel; spans follow the visible count', async () => {
    stubPrefServer(savedView());
    renderBoard({ panels: [{ jobs: JOBS, ghosts: [GHOST], addingSlot: '0930', expandedId: 'j1' }, { jobs: JOBS, slot: { key: '1400', label: 'Afternoon' }, slotIndex: 1 }] });
    await screen.findByRole('button', { name: 'Views: Ops' });
    const [morning, afternoon] = screen.getAllByRole('table');
    for (const table of [morning, afternoon]) {
      expect(headers(table)).not.toContain('Company');
      expect(headers(table)).toContain('Remarks');
      expect(headers(table)).toHaveLength(9);
    }
    expect(within(morning).getByTestId('job-detail').closest('td')?.getAttribute('colspan')).toBe('9');
    expect(within(morning).getByLabelText('Vehicle Number').closest('td')?.getAttribute('colspan')).toBe('9');
    const ghostRow = within(morning).getByText('Carried forward → 2026-09-12').closest('tr')!;
    const spans = [...ghostRow.querySelectorAll('td')].reduce((n, td) => n + Number(td.getAttribute('colspan') ?? 1), 0);
    expect(spans).toBe(9);
    // The merged Status+Actions cell must not take one column's fixed width.
    const merged = within(ghostRow).getByText('Carried forward → 2026-09-12').closest('td')!;
    expect(merged.getAttribute('colspan')).toBe('2');
    expect(merged.className).not.toMatch(/\bfc-cw-/);
  });

  it('the view default sort applies to every panel on load; a panel re-sort stays local and is never unsaved', async () => {
    stubPrefServer(savedView());
    renderBoard({ panels: TWO_PANELS });
    await screen.findByRole('button', { name: 'Views: Ops' });
    const [morning, afternoon] = screen.getAllByRole('table');
    expect(order(morning)).toEqual(['SAA100A', 'SCC300C']);
    expect(order(afternoon)).toEqual(['SAA100A', 'SCC300C']);
    // asc → desc on Morning only: a session tweak, not an unsaved change.
    fireEvent.click(within(morning).getByRole('button', { name: 'Vehicle' }));
    expect(order(morning)).toEqual(['SCC300C', 'SAA100A']);
    expect(order(afternoon)).toEqual(['SAA100A', 'SCC300C']);
    expect(screen.getByRole('button', { name: 'Views: Ops' })).toBeTruthy();
  });

  it('Update keeps a panel re-sort on screen; discarding changes clears it', async () => {
    stubPrefServer(savedView());
    renderBoard({ panels: TWO_PANELS });
    await screen.findByRole('button', { name: 'Views: Ops' });
    const [morning] = screen.getAllByRole('table');
    fireEvent.click(within(morning).getByRole('button', { name: 'Vehicle' }));
    fireEvent.click(screen.getByRole('button', { name: 'All columns' }));
    fireEvent.click(screen.getByRole('button', { name: 'Views: Ops, unsaved changes' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Update "Ops"' }));
    await screen.findByRole('button', { name: 'Views: Ops' });
    expect(order(screen.getAllByRole('table')[0])).toEqual(['SCC300C', 'SAA100A']);
    // Make it dirty again, then discard: the panel returns to the view's default sort.
    fireEvent.click(screen.getByRole('button', { name: 'Essential columns' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discard changes' }));
    expect(order(screen.getAllByRole('table')[0])).toEqual(['SAA100A', 'SCC300C']);
  });

  it('resetting to Standard restores board order in every panel', async () => {
    stubPrefServer(savedView());
    renderBoard({ panels: TWO_PANELS });
    fireEvent.click(await screen.findByRole('button', { name: 'Views: Ops' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset to Standard' }));
    for (const table of screen.getAllByRole('table')) expect(order(table)).toEqual(['SCC300C', 'SAA100A']);
  });

  it('a saved PIC is applied even when today\'s board has no jobs for it (PIC lists are per date)', async () => {
    const onPic = vi.fn();
    stubPrefServer(savedView({ filters: { pic: 'Gone' } }));
    renderBoard({ panels: [{ jobs: JOBS }], onPic, pics: ['Amy'] });
    fireEvent.click(await screen.findByRole('button', { name: 'Views: Ops' }));
    expect(onPic).toHaveBeenLastCalledWith('Gone');
    expect(within(screen.getByRole('dialog')).queryByText(/no longer available/)).toBeNull();
  });

  it('a saved PIC that is blank after trimming is dropped with a notice', async () => {
    const onPic = vi.fn();
    stubPrefServer(savedView({ filters: { pic: '   ' } }));
    renderBoard({ panels: [{ jobs: JOBS }], onPic });
    fireEvent.click(await screen.findByRole('button', { name: 'Views: Ops' }));
    expect(within(screen.getByRole('dialog')).getByText(/is no longer available and was removed/)).toBeTruthy();
    expect(onPic).toHaveBeenLastCalledWith('');
  });

  it('changing the date (a new PIC list) neither dirties the view nor raises a notice', async () => {
    stubPrefServer(savedView({ filters: { pic: 'Ben' } }));
    const { rerenderBoard } = renderBoard({ panels: [{ jobs: JOBS }], pics: ['Amy', 'Ben'] });
    await screen.findByRole('button', { name: 'Views: Ops' });
    rerenderBoard({ panels: [{ jobs: [] }], pics: ['Amy'] });
    expect(screen.getByRole('button', { name: 'Views: Ops' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Views: Ops' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('status').textContent).toBe('Saved');
    expect(within(dialog).queryByText(/no longer available/)).toBeNull();
  });

  it('renders widths through classes only: no style attributes, fc-cw classes on cells', async () => {
    stubPrefServer();
    const { container } = renderBoard({ panels: [{ jobs: JOBS, ghosts: [GHOST] }] });
    await screen.findByRole('button', { name: 'Views: Standard' });
    const table = screen.getByRole('table');
    expect(table.className).toMatch(/\bfc-rt\b/);
    expect(within(table).getAllByRole('columnheader')[0].className).toContain('fc-cw-0');
    expect(within(table).getAllByRole('row')[1].querySelectorAll('td')[0].className).toContain('fc-cw-0');
    // (WideTableScroller's proxy spacer keeps its pre-existing CSSOM width; the table is clean.)
    expect(table.hasAttribute('style')).toBe(false);
    expect(table.querySelectorAll('[style]')).toHaveLength(0);
    expect(container.querySelectorAll('table [style], th[style], td[style]')).toHaveLength(0);
    // Actions rail: not resizable; every other visible column is.
    expect(within(table).getAllByRole('separator')).toHaveLength(8);
  });

  it('does not fetch views when the table view is not shown', async () => {
    const server = stubPrefServer();
    renderBoard({ panels: [{ jobs: JOBS }], enabled: false });
    await new Promise((r) => setTimeout(r, 20));
    expect(server.calls.filter((c) => c.url.startsWith('/api/user-preferences') || c.url.startsWith('/api/auth/me'))).toHaveLength(0);
  });

  it('keeps mobile cards and their actions', () => {
    stubPrefServer();
    renderBoard({ panels: [{ jobs: JOBS }] });
    const mobile = document.querySelector('.md\\:hidden') as HTMLElement;
    expect(within(mobile).getByRole('button', { name: 'Add Job' })).toBeTruthy();
    expect(within(mobile).getByText('SCC300C')).toBeTruthy();
  });
});
