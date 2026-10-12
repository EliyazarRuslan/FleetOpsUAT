import type { ExportButtonItem } from '@/components/ui/exportScope';
import { fmtDate } from '@/lib/format/date';

export interface BoardExportInput {
  /** Board date, yyyy-mm-dd. */
  date: string;
  picFilter: string;
  search: string;
  /** The board's day total (non-cancelled jobs dated that day); undefined while loading. */
  dayTotal: number | undefined;
}

/**
 * The Command Center export follows the board: the selected day's jobs,
 * narrowed by the board's PIC filter and search. The row count is only known
 * for the unfiltered day (the board's day total), so it is left out when a
 * filter applies rather than shown wrong.
 */
export function boardExport({ date, picFilter, search, dayTotal }: BoardExportInput): { item: ExportButtonItem; rowCount: number | undefined } {
  const pic = picFilter.trim();
  const q = search.trim();
  const filtered = pic !== '' || q !== '';
  const day = fmtDate(date, date);
  return {
    item: {
      type: 'command-center',
      label: 'Command Center jobs',
      params: { date, pic, q },
      scope: filtered ? `${day}, filtered` : day,
    },
    rowCount: filtered ? undefined : dayTotal,
  };
}
