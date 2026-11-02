// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { DetailingJob } from '../_lib/types';
import { job, renderBoard, stubPrefServer } from './slotTable/slotTableTestHarness';

/**
 * Characterization of one Command Center slot panel (desktop table + mobile
 * cards + row actions), written before saved views changed the table and
 * kept green through it. The panel's own sort is client-side and independent
 * per panel. Intentional change: the detail row spans the visible columns
 * (9 in the Standard/Essential view) instead of a fixed 13.
 */

vi.mock('./JobDetailExpanded', () => ({
  default: ({ job: j }: { job: DetailingJob }) => <div data-testid="job-detail">Detail {j.vehicleNumber}</div>,
}));

const JOBS = [
  job({ id: 'j1', vehicleNumber: 'SCC300C', company: 'Zeta', jobPic: 'Amy', jobScope: 'Polish' }),
  job({ id: 'j2', vehicleNumber: 'SAA100A', company: 'Alpha', jobPic: 'Ben', jobScope: 'Wash' }),
  job({ id: 'j3', vehicleNumber: 'SBB200B', company: 'Mid', jobPic: 'Cal', jobScope: 'Vacuum' }),
];

/** Vehicle numbers of the desktop body rows, in render order. */
function desktopOrder(table: HTMLElement): string[] {
  return within(table).getAllByRole('row').slice(1)
    .map((tr) => tr.querySelectorAll('td')[1]?.querySelector('.text-sm')?.textContent ?? '');
}

beforeEach(() => { stubPrefServer(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('SlotTablePanel (characterization)', () => {
  it('renders every job in board order on desktop and as mobile cards', () => {
    renderBoard({ panels: [{ jobs: JOBS }] });
    expect(desktopOrder(screen.getByRole('table'))).toEqual(['SCC300C', 'SAA100A', 'SBB200B']);
    const cards = screen.getAllByRole('button', { expanded: false }).filter((b) => b.closest('.md\\:hidden'));
    expect(cards).toHaveLength(3);
  });

  it('labels the sortable headers and an sr-only actions header', () => {
    renderBoard({ panels: [{ jobs: JOBS }] });
    const table = screen.getByRole('table');
    for (const label of ['Job PIC', 'Vehicle', 'Company', 'Job Scope', 'Status']) {
      expect(within(table).getByRole('button', { name: label })).toBeTruthy();
    }
    expect(within(table).getByText('Actions').className).toContain('sr-only');
  });

  it('cycles a column sort asc, desc, then back to board order', () => {
    renderBoard({ panels: [{ jobs: JOBS }] });
    const table = screen.getByRole('table');
    const vehicle = () => within(table).getByRole('button', { name: 'Vehicle' });
    fireEvent.click(vehicle());
    expect(desktopOrder(table)).toEqual(['SAA100A', 'SBB200B', 'SCC300C']);
    expect(vehicle().closest('th')?.getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(vehicle());
    expect(desktopOrder(table)).toEqual(['SCC300C', 'SBB200B', 'SAA100A']);
    fireEvent.click(vehicle());
    expect(desktopOrder(table)).toEqual(['SCC300C', 'SAA100A', 'SBB200B']);
  });

  it('sorts each panel independently', () => {
    renderBoard({ panels: [{ jobs: JOBS }, { jobs: JOBS, slot: { key: '1400', label: 'Afternoon' }, slotIndex: 1 }] });
    const [morning, afternoon] = screen.getAllByRole('table');
    fireEvent.click(within(morning).getByRole('button', { name: 'Company' }));
    expect(desktopOrder(morning)).toEqual(['SAA100A', 'SBB200B', 'SCC300C']);
    expect(desktopOrder(afternoon)).toEqual(['SCC300C', 'SAA100A', 'SBB200B']);
  });

  it('expands a row through setExpandedId and spans the detail row across the visible columns', () => {
    const setExpandedId = vi.fn();
    const { rerenderBoard } = renderBoard({ panels: [{ jobs: JOBS, setExpandedId }] });
    fireEvent.click(within(screen.getByRole('table')).getAllByRole('row')[1]);
    expect(setExpandedId).toHaveBeenCalledWith('j1');
    rerenderBoard({ panels: [{ jobs: JOBS, expandedId: 'j1' }] });
    const detail = within(screen.getByRole('table')).getByTestId('job-detail');
    expect(detail.closest('td')?.getAttribute('colspan')).toBe('9');
  });

  it('keeps the per-row edit and replacement actions without expanding the row', () => {
    const setExpandedId = vi.fn();
    const handleSave = vi.fn();
    renderBoard({ panels: [{ jobs: JOBS, setExpandedId, handleSave }] });
    const table = screen.getByRole('table');
    expect(within(table).getByRole('button', { name: 'Edit job SCC300C' })).toBeTruthy();
    fireEvent.click(within(table).getByRole('button', { name: 'Replacement needed for SAA100A' }));
    expect(handleSave).toHaveBeenCalledWith('j2', 'replacementDecision', 'NEEDED');
    expect(setExpandedId).not.toHaveBeenCalled();
  });

  it('renders carried-forward ghost rows and the inline new-job form', () => {
    renderBoard({ panels: [{
      jobs: JOBS,
      addingSlot: '0930',
      ghosts: [{ id: 'g1', slot: '0930', movedToDate: '2026-09-12', vehicleNumber: 'SGG999G', vehicleModel: null, company: 'Ghost', jobScope: null, jobPic: null }],
    }] });
    const table = screen.getByRole('table');
    expect(within(table).getByText('Carried forward → 2026-09-12')).toBeTruthy();
    expect(within(table).getByLabelText('Vehicle Number')).toBeTruthy();
  });
});
