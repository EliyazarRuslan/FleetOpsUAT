/* ----------------------------------------------------------------------------
 * Data Load loaders — one spec per loader so every card has the same parts:
 * name, what it loads, steps 1-2-3, template, exact sheet names, last load.
 * JSX-free so the page, the cards and the tests share it.
 * -------------------------------------------------------------------------- */

export const LOADER_KEYS = ['fleet', 'replacement-pool', 'vehicle-availability'] as const;
export type LoaderKey = (typeof LOADER_KEYS)[number];

/** Same three steps on every loader (the step rail and the numbered list). */
export const LOADER_STEP_LABELS = ['Upload', 'Review', 'Result'] as const;

export interface LoaderSpec {
  key: LoaderKey;
  /** Tab label and card title. */
  name: string;
  /** What the loader writes, in one sentence. */
  loads: string;
  /** What each step does for this loader. */
  steps: readonly [string, string, string];
  /** Download link, or a note saying where the template comes from. */
  template: { href?: string; note?: string };
  /** Exact sheet names (spaces are significant). Empty = first sheet, any name. */
  sheets: readonly string[];
  /** Shown when `sheets` is empty, or as a footnote under the sheet names. */
  sheetNote?: string;
}

export const LOADERS: readonly LoaderSpec[] = [
  {
    key: 'fleet',
    name: 'Fleet listing',
    loads: 'The vehicle register. New vehicles are added and existing ones updated by vehicle number.',
    steps: [
      'Upload the fleet workbook (.xlsx or .xls).',
      'Check how each column maps to a fleet field and preview the rows.',
      'Import, then review created, updated and skipped counts.',
    ],
    template: { href: '/api/fleet/upload/template' },
    sheets: [],
    sheetNote: 'The first sheet is read, whatever its name.',
  },
  {
    key: 'replacement-pool',
    name: 'Replacement pool',
    loads: 'The replacement pool and the Close Rental list. Pool vehicles are updated from the sheet and new plates added; live assignments and vehicles missing from the sheet stay as they are. The "Closed Rental List" sheet fully replaces the Close Rental list.',
    steps: [
      'Upload the "Replacement Pool Vehicle Availability List" workbook.',
      'Check the sheet row counts and sample rows.',
      'Import, then review the added and updated counts.',
    ],
    template: { href: '/api/replacements/upload/template' },
    sheets: ['Replacement Pool', 'Closed Rental List'],
    sheetNote: 'Columns are matched by header name, so their order can change. Without a "Closed Rental List" sheet, or with no vehicles on it, the Close Rental list is left as it is.',
  },
  {
    key: 'vehicle-availability',
    name: 'Vehicle availability',
    loads: 'The vehicle availability list. Each sheet fully replaces its tab (Available, LOUST, Long term); edits made in the app since the last load are overwritten.',
    steps: [
      'Upload the "Availability As Of" workbook.',
      'Check the row counts per sheet and the sample rows.',
      'Import, then review the rows loaded per tab.',
    ],
    template: { note: 'No blank template: start from the latest "Availability As Of" ops workbook.' },
    sheets: ['Available  ST  TD  Workshop', 'LOUST', 'Long Term '],
    sheetNote: 'Columns are matched by header name, so their order can change. Only Vehicle No. is required; Review lists any column the sheet no longer has (loaded blank).',
  },
];

export function loaderSpec(key: LoaderKey): LoaderSpec {
  return LOADERS.find((l) => l.key === key) ?? LOADERS[0];
}

/** Spacing a reader cannot see in the sheet name, spelled out. */
export function sheetNameNotes(name: string): string[] {
  const notes: string[] = [];
  if (/^\s/.test(name)) notes.push('leading space');
  if (/\S\s{2,}\S/.test(name)) notes.push('double spaces');
  if (/\s$/.test(name)) notes.push('trailing space');
  return notes;
}
