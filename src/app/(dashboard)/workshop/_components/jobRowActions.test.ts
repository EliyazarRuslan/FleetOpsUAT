// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { buildRowActions, type JobRowActions } from './jobRowActions';
import type { WorkshopJob } from './workshopJobs';

const job = {
  id: 'j1', status: 'ONGOING', repairType: 'SERVICING', workshopName: 'W', estimatedReadyAt: null, notes: null,
  vehicle: { vehicleNumber: 'SNC1A', model: 'M', vehicleType: null, cceOwner: null },
} as unknown as WorkshopJob;

const actions = (): JobRowActions => ({
  onOpen: vi.fn(), onSearchVehicle: vi.fn(), onUpdate: vi.fn(), onQuote: vi.fn(), onHistory: vi.fn(), onEditField: vi.fn(), onCustomerUpdate: vi.fn(),
});

describe('buildRowActions', () => {
  it('keeps Send update visible and every other action in the menu, each a verb', () => {
    const a = actions();
    const { primary, items } = buildRowActions(job, a);
    expect(primary.label).toBe('Send update');
    expect(items.map((i) => i.label)).toEqual([
      'Open job details', 'Mark complete', 'Request additional quote', 'View quotations', 'View workshop history',
      'Show all jobs for SNC1A', 'Edit est. ready date', 'Edit next job',
    ]);
    items[0].onClick();
    expect(a.onOpen).toHaveBeenCalledWith(job);
    items[1].onClick();
    expect(a.onUpdate).toHaveBeenCalledWith('j1', { status: 'COMPLETED' });
    items[4].onClick();
    expect(a.onHistory).toHaveBeenCalledWith('SNC1A');
    items[5].onClick();
    expect(a.onSearchVehicle).toHaveBeenCalledWith('SNC1A');
    items[6].onClick();
    expect(a.onEditField).toHaveBeenCalledWith(job, 'ready');
  });

  it('opens the WhatsApp preview instead of sending straight away', () => {
    const a = actions();
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    buildRowActions(job, a).primary.onClick();
    expect(a.onCustomerUpdate).toHaveBeenCalledWith(job);
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });
});
