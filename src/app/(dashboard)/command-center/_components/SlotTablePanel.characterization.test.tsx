// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { DetailingJob } from '../_lib/types';
import SlotTablePanel from './SlotTablePanel';

/**
 * Characterization of one Command Center slot panel (desktop table + mobile
 * cards + row actions), written before saved views changed the table. The
 * panel's own sort is client-side and independent per panel.
 */

vi.mock('./JobDetailExpanded', () => ({
  default: ({ job }: { job: DetailingJob }) => <div data-testid="job-detail">Detail {job.vehicleNumber}</div>,
}));

function job(partial: Partial<DetailingJob> & { id: string }): DetailingJob {
  return {
    sn: 1, jobType: null, pitstopOrderId: null, jobPic: null, username: null, contactNumber: null,
    vehicleNumber: null, vehicleModel: null, replacementVehicle: null, replacementVehicleModel: null,
    backToBack: null, company: null, address: null, jobTime: null, jobScope: null, sendToWorkshop: null,
    pickUpBy: null, retBy: null, remarks: null, rplVehLocation: null, userEmail: null, detailId: null,
    detailLink: null, jobTiming: null, jobCreationDate: null, dateOfActualDetail: null, status: 'PENDING',
    taskStatus: null,
    ...partial,
  };
}

const JOBS = [
  job({ id: 'j1', vehicleNumber: 'SCC300C', company: 'Zeta', jobPic: 'Amy', jobScope: 'Polish' }),
  job({ id: 'j2', vehicleNumber: 'SAA100A', company: 'Alpha', jobPic: 'Ben', jobScope: 'Wash' }),
  job({ id: 'j3', vehicleNumber: 'SBB200B', company: 'Mid', jobPic: 'Cal', jobScope: 'Vacuum' }),
];

type PanelProps = React.ComponentProps<typeof SlotTablePanel>;

function panelProps(overrides: Partial<PanelProps> = {}): PanelProps {
  return {
    slot: { key: '0930', label: 'Morning' }, slotIndex: 0, date: '2026-09-11', jobs: JOBS, ghosts: [],
    detail: { pics: [] }, isLoading: false, isError: false, isFetching: false, refetch: vi.fn(),
    collapsed: false, onToggleCollapse: vi.fn(), expandedId: null, setExpandedId: vi.fn(),
    addingSlot: null, setAddingSlot: vi.fn(), setCreateModalSlot: vi.fn(), setShowCreateModal: vi.fn(),
    needsYouFilter: null, handleSave: vi.fn(), setSendTarget: vi.fn(), invalidateDetailing: vi.fn(),
    ...overrides,
  };
}

function wrap(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

/** Vehicle numbers of the desktop body rows, in render order. */
function desktopOrder(table: HTMLElement): string[] {
  return within(table).getAllByRole('row').slice(1)
    .map((tr) => tr.querySelectorAll('td')[1]?.querySelector('.text-sm')?.textContent ?? '');
}

beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('SlotTablePanel (characterization)', () => {
  it('renders every job in board order on desktop and as mobile cards', () => {
    wrap(<SlotTablePanel {...panelProps()} />);
    expect(desktopOrder(screen.getByRole('table'))).toEqual(['SCC300C', 'SAA100A', 'SBB200B']);
    const cards = screen.getAllByRole('button', { expanded: false }).filter((b) => b.closest('.md\\:hidden'));
    expect(cards).toHaveLength(3);
  });

  it('labels the sortable headers and an sr-only actions header', () => {
    wrap(<SlotTablePanel {...panelProps()} />);
    const table = screen.getByRole('table');
    for (const label of ['Job PIC', 'Vehicle', 'Company', 'Job Scope', 'Status']) {
      expect(within(table).getByRole('button', { name: label })).toBeTruthy();
    }
    expect(within(table).getByText('Actions').className).toContain('sr-only');
  });

  it('cycles a column sort asc, desc, then back to board order', () => {
    wrap(<SlotTablePanel {...panelProps()} />);
    const table = screen.getByRole('table');
    const vehicle = within(table).getByRole('button', { name: 'Vehicle' });
    fireEvent.click(vehicle);
    expect(desktopOrder(table)).toEqual(['SAA100A', 'SBB200B', 'SCC300C']);
    expect(vehicle.closest('th')?.getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(vehicle);
    expect(desktopOrder(table)).toEqual(['SCC300C', 'SBB200B', 'SAA100A']);
    fireEvent.click(vehicle);
    expect(desktopOrder(table)).toEqual(['SCC300C', 'SAA100A', 'SBB200B']);
  });

  it('sorts each panel independently', () => {
    wrap(<>
      <SlotTablePanel {...panelProps()} />
      <SlotTablePanel {...panelProps({ slot: { key: '1400', label: 'Afternoon' }, slotIndex: 1 })} />
    </>);
    const [morning, afternoon] = screen.getAllByRole('table');
    fireEvent.click(within(morning).getByRole('button', { name: 'Company' }));
    expect(desktopOrder(morning)).toEqual(['SAA100A', 'SBB200B', 'SCC300C']);
    expect(desktopOrder(afternoon)).toEqual(['SCC300C', 'SAA100A', 'SBB200B']);
  });

  it('expands a row through setExpandedId and spans the detail row across all columns', () => {
    const setExpandedId = vi.fn();
    const { rerender } = wrap(<SlotTablePanel {...panelProps({ setExpandedId })} />);
    const table = screen.getByRole('table');
    fireEvent.click(within(table).getAllByRole('row')[1]);
    expect(setExpandedId).toHaveBeenCalledWith('j1');
    const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
    rerender(<QueryClientProvider client={client}><SlotTablePanel {...panelProps({ expandedId: 'j1' })} /></QueryClientProvider>);
    const detail = within(screen.getByRole('table')).getByTestId('job-detail');
    expect(detail.closest('td')?.getAttribute('colspan')).toBe('13');
  });

  it('keeps the per-row edit and replacement actions without expanding the row', () => {
    const setExpandedId = vi.fn();
    const handleSave = vi.fn();
    wrap(<SlotTablePanel {...panelProps({ setExpandedId, handleSave })} />);
    const table = screen.getByRole('table');
    expect(within(table).getByRole('button', { name: 'Edit job SCC300C' })).toBeTruthy();
    fireEvent.click(within(table).getByRole('button', { name: 'Replacement needed for SAA100A' }));
    expect(handleSave).toHaveBeenCalledWith('j2', 'replacementDecision', 'NEEDED');
    expect(setExpandedId).not.toHaveBeenCalled();
  });

  it('renders carried-forward ghost rows and the inline new-job form', () => {
    wrap(<SlotTablePanel {...panelProps({
      addingSlot: '0930',
      ghosts: [{ id: 'g1', slot: '0930', movedToDate: '2026-09-12', vehicleNumber: 'SGG999G', vehicleModel: null, company: 'Ghost', jobScope: null, jobPic: null }],
    })} />);
    const table = screen.getByRole('table');
    expect(within(table).getByText('Carried forward → 2026-09-12')).toBeTruthy();
    expect(within(table).getByLabelText('Vehicle Number')).toBeTruthy();
  });
});
