import { visibleColumns, type ColumnVisibility } from '@/components/ui/table';
import type { WorkshopJob } from './workshopJobs';

export type WorkshopColumnKey = 'vehicle' | 'workshop' | 'type' | 'status' | 'duration' | 'ready' | 'next' | 'quote' | 'actions';

export interface WorkshopColumn extends ColumnVisibility<WorkshopJob> {
  key: WorkshopColumnKey;
  label: string;
  /** Responsive visibility for the live table's th + td. */
  className?: string;
}

// Width tiers, so the table fits its card from a 1024px viewport up (sidebar
// = 240px). Below 2xl, Type stacks under Workshop, Duration under Status and
// Next job under Est. ready; below xl the Quote column hides (the row's
// "Quote" action opens the quotations with amounts and status).
export const WIDE_COL = 'hidden 2xl:table-cell';
export const XL_COL = 'hidden xl:table-cell';
/** The stacked copies of those values, shown only below 2xl. */
export const BELOW_WIDE = '2xl:hidden';

/** Desktop table columns. Est. ready, Next job and Quote hide when empty for every row on the page. */
export const WORKSHOP_COLUMNS: WorkshopColumn[] = [
  { key: 'vehicle', label: 'Vehicle' },
  { key: 'workshop', label: 'Workshop' },
  { key: 'type', label: 'Type', className: WIDE_COL },
  { key: 'status', label: 'Status' },
  { key: 'duration', label: 'Duration', className: WIDE_COL },
  { key: 'ready', label: 'Est. ready', hideWhenEmpty: true, value: (j) => j.estimatedReadyAt },
  { key: 'next', label: 'Next job', hideWhenEmpty: true, value: (j) => j.nextWorkshopJob },
  { key: 'quote', label: 'Quote', className: XL_COL, hideWhenEmpty: true, value: (j) => j.quotationAmount || j.quotationStatus || null },
  { key: 'actions', label: 'Actions' },
];

export interface WorkshopColumnLayout {
  columns: WorkshopColumn[];
  /** Est. ready shows: below 2xl the next job stacks under it instead of its own column. */
  stackNext: boolean;
}

/** Visible columns for these jobs; Next job only folds into Est. ready when that column shows. */
export function workshopColumnLayout(jobs: WorkshopJob[]): WorkshopColumnLayout {
  const visible = visibleColumns(WORKSHOP_COLUMNS, jobs);
  const stackNext = visible.some((c) => c.key === 'ready');
  const columns = stackNext ? visible.map((c) => (c.key === 'next' ? { ...c, className: WIDE_COL } : c)) : visible;
  return { columns, stackNext };
}
