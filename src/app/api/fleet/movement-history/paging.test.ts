import { describe, expect, it } from 'vitest';
import { pageMovementRows, sortMovementRows } from './paging';

const rows = Array.from({ length: 1234 }, (_, i) => i);

describe('pageMovementRows', () => {
  it('keeps the legacy first-500 response when no page is asked for', () => {
    const r = pageMovementRows(rows, new URLSearchParams());
    expect(r.data).toHaveLength(500);
    expect(r.meta).toEqual({ total: 1234, page: 1, pageSize: 500, pageCount: 3 });
  });
  it('returns the requested page with the true total', () => {
    const r = pageMovementRows(rows, new URLSearchParams({ page: '13', pageSize: '100' }));
    expect(r.data).toEqual(rows.slice(1200, 1234));
    expect(r.meta).toEqual({ total: 1234, page: 13, pageSize: 100, pageCount: 13 });
  });
  it('clamps bad and out-of-range values', () => {
    expect(pageMovementRows(rows, new URLSearchParams({ page: '99', pageSize: '100' })).meta.page).toBe(13);
    expect(pageMovementRows(rows, new URLSearchParams({ page: 'x', pageSize: '100000' })).meta).toMatchObject({ page: 1, pageSize: 500 });
    expect(pageMovementRows([], new URLSearchParams({ page: '1' })).meta).toEqual({ total: 0, page: 1, pageSize: 100, pageCount: 1 });
  });
});

describe('sortMovementRows', () => {
  const log = [
    { vehicleNumber: 'SBB2', movement: 'RETURNED', customer: 'Acme', date: '2026-01-02', actor: null },
    { vehicleNumber: 'SBA1', movement: 'RENTED_OUT', customer: null, date: '2026-03-01', actor: 'Zed' },
    { vehicleNumber: 'SBC3', movement: 'RENTED_OUT', customer: 'Beta', date: null, actor: 'Amy' },
  ];
  const plates = (rows: typeof log) => rows.map((r) => r.vehicleNumber);

  it('defaults to newest first with undated rows last', () => {
    expect(plates(sortMovementRows(log, new URLSearchParams()))).toEqual(['SBA1', 'SBB2', 'SBC3']);
  });
  it('sorts by a whitelisted column either way, blanks always last', () => {
    expect(plates(sortMovementRows(log, new URLSearchParams({ sort: 'vehicleNumber', dir: 'asc' })))).toEqual(['SBA1', 'SBB2', 'SBC3']);
    expect(plates(sortMovementRows(log, new URLSearchParams({ sort: 'customer', dir: 'desc' })))).toEqual(['SBC3', 'SBB2', 'SBA1']);
    expect(plates(sortMovementRows(log, new URLSearchParams({ sort: 'date', dir: 'asc' })))).toEqual(['SBB2', 'SBA1', 'SBC3']);
  });
  it('ignores unknown sort keys', () => {
    expect(plates(sortMovementRows(log, new URLSearchParams({ sort: 'id; DROP' })))).toEqual(['SBA1', 'SBB2', 'SBC3']);
  });
});
