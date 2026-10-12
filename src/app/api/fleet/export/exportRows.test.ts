import { describe, expect, it } from 'vitest';
import type { ColumnDef } from '@/components/fleet/tabs/genericFleetTypes';
import { fleetSheetRows, genericSheetRows, movementSheetRows } from './exportRows';

const name = (code: string) => (code === 'ALICEHUNGYN' ? 'Alice Hung' : code);

describe('genericSheetRows', () => {
  const cols: ColumnDef[] = [
    { key: 'vehicle', label: 'Vehicle', kind: 'plate' },
    { key: 'cce', label: 'CCE', kind: 'cce' },
    { key: 'due', label: 'Due', format: (v) => `d:${String(v)}` },
  ];
  const rows = [
    { vehicle: 'SBB2', cce: 'ALICEHUNGYN', due: '2026-01-01' },
    { vehicle: 'SBA1', cce: '#N/A', due: null },
  ];
  it('exports what the table shows: names, formatted values, search and sort applied', () => {
    expect(genericSheetRows(rows, cols, new URLSearchParams({ sort: 'vehicle', dir: 'asc' }), name)).toEqual([
      { Vehicle: 'SBA1', CCE: '', Due: '' },
      { Vehicle: 'SBB2', CCE: 'Alice Hung', Due: 'd:2026-01-01' },
    ]);
    expect(genericSheetRows(rows, cols, new URLSearchParams({ q: 'alice' }), name)).toHaveLength(1);
  });
});

describe('fleetSheetRows', () => {
  it('labels servicing, cleans day counts and resolves CCE names', () => {
    const [row] = fleetSheetRows([{ id: '1', vehicleNumber: 'SBA1', cceOwner: 'ALICEHUNGYN', servicingOverdue: '4.Overdue', servicingDaysToDue: '#N/A', ltaDaysToDue: '12' }], name);
    expect(row).toMatchObject({ Vehicle: 'SBA1', CCE: 'Alice Hung', Servicing: 'Overdue', 'Servicing days left': '', 'LTA days left': 12 });
  });
});

describe('movementSheetRows', () => {
  it('names the movement and marks active rentals', () => {
    expect(movementSheetRows([{ vehicleNumber: 'SBA1', vehicleModel: 'Vios', movement: 'RENTED_OUT', customer: 'Acme', date: '2026-03-01T00:00:00.000Z', active: true, actor: null }])).toEqual([
      { Vehicle: 'SBA1', Model: 'Vios', Movement: 'Rented out', Active: 'Yes', Customer: 'Acme', Date: '2026-03-01', By: '' },
    ]);
  });
});
