import { describe, expect, it } from 'vitest';
import { exportHref } from '@/components/ui/exportScope';
import { boardExport } from './boardExport';

describe('boardExport', () => {
  it('exports the board date and labels it', () => {
    const { item, rowCount } = boardExport({ date: '2026-10-09', picFilter: '', search: '', dayTotal: 12 });
    expect(exportHref(item)).toBe('/api/export/command-center?date=2026-10-09');
    expect(item.scope).toBe('9 Oct 2026');
    expect(rowCount).toBe(12);
  });

  it('passes the board PIC filter and search through, and drops the unfiltered count', () => {
    const { item, rowCount } = boardExport({ date: '2026-10-09', picFilter: 'Ali', search: ' SBA ', dayTotal: 12 });
    expect(exportHref(item)).toBe('/api/export/command-center?date=2026-10-09&pic=Ali&q=SBA');
    expect(item.scope).toBe('9 Oct 2026, filtered');
    expect(rowCount).toBeUndefined();
  });

  it('a day with no jobs reports zero so the button disables', () => {
    expect(boardExport({ date: '2026-10-09', picFilter: '', search: '', dayTotal: 0 }).rowCount).toBe(0);
  });

  it('leaves the count unknown while the board loads', () => {
    expect(boardExport({ date: '2026-10-09', picFilter: '', search: '', dayTotal: undefined }).rowCount).toBeUndefined();
  });
});
