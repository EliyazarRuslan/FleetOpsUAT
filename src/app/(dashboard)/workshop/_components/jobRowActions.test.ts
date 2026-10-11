import { describe, expect, it, vi } from 'vitest';
import { buildRowActions, type JobRowActions } from './jobRowActions';
import type { WorkshopJob } from './workshopJobs';

const job = {
  id: 'j1', status: 'ONGOING', repairType: 'SERVICING', workshopName: 'W', estimatedReadyAt: null, notes: null,
  vehicle: { vehicleNumber: 'SNC1A', model: 'M', vehicleType: null, cceOwner: null },
} as unknown as WorkshopJob;

const actions = (): JobRowActions => ({
  onSearchVehicle: vi.fn(), onUpdate: vi.fn(), onQuote: vi.fn(), onHistory: vi.fn(), onEditField: vi.fn(),
});

describe('buildRowActions', () => {
  it('keeps Update visible and every other action in the menu', () => {
    const a = actions();
    const { primary, items } = buildRowActions(job, a);
    expect(primary.label).toBe('Update');
    expect(items.map((i) => i.label)).toEqual(['Mark complete', 'Additional quote', 'Quote', 'History', 'Edit est. ready date', 'Edit next job']);
    items[0].onClick();
    expect(a.onUpdate).toHaveBeenCalledWith('j1', { status: 'COMPLETED' });
    items[3].onClick();
    expect(a.onHistory).toHaveBeenCalledWith('SNC1A');
    items[4].onClick();
    expect(a.onEditField).toHaveBeenCalledWith(job, 'ready');
  });
});
