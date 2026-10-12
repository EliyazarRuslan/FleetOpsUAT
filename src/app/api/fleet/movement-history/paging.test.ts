import { describe, expect, it } from 'vitest';
import { pageMovementRows } from './paging';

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
