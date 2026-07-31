'use client';

import { useMemo, useState } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import { cellText } from '../_lib/vizFormat';
import type { ReportSheet } from '../_lib/vizTypes';

type SortDirection = 'asc' | 'desc';

interface SortState {
  key: string;
  direction: SortDirection;
}

/** Numeric-ish cells sort and align as numbers, everything else as text. */
function numericValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.replace(/,/g, '').trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** A column is numeric when the first cell that has a value reads as a number. */
function isNumericColumn(rows: readonly Record<string, unknown>[], key: string): boolean {
  for (const row of rows) {
    const value = row[key];
    if (value === null || value === undefined || value === '') continue;
    return numericValue(value) !== null;
  }
  return false;
}

function compare(a: unknown, b: unknown): number {
  const na = numericValue(a);
  const nb = numericValue(b);
  if (na !== null && nb !== null) return na - nb;
  return cellText(a).localeCompare(cellText(b), 'en-SG', { numeric: true, sensitivity: 'base' });
}

interface DetailTableProps {
  sheet: ReportSheet;
}

/**
 * The underlying rows behind the charts. Collapsed by default — the dashboard is
 * the answer and the table is the evidence — and sortable on any column so a
 * manager can find the row a chart pointed them at.
 */
export default function DetailTable({ sheet }: DetailTableProps) {
  const [open, setOpen] = useState(false);
  const [sort, setSort] = useState<SortState | null>(null);

  const numericColumns = useMemo(
    () => new Set(sheet.columns.flatMap((c) => (isNumericColumn(sheet.rows, c.key) ? [c.key] : []))),
    [sheet],
  );

  const rows = useMemo(() => {
    if (!sort) return sheet.rows;
    // Sort a copy — the payload rows stay in the order the server sent.
    const sorted = [...sheet.rows].sort((a, b) => compare(a[sort.key], b[sort.key]));
    return sort.direction === 'asc' ? sorted : sorted.reverse();
  }, [sheet.rows, sort]);

  function toggleSort(key: string) {
    setSort((current) =>
      current?.key === key
        ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: 'asc' },
    );
  }

  const panelId = 'report-detail-rows';

  return (
    <section className="card overflow-hidden" aria-labelledby="report-detail-heading">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--color-warm-border)] px-5 py-3">
        <div className="min-w-0 flex-1">
          <p className="label-eyebrow text-[var(--color-primary-accessible)]">Underlying rows</p>
          <h2 id="report-detail-heading" className="mt-0.5 text-sm font-semibold text-charcoal">
            {sheet.name}
          </h2>
        </div>
        <span className="text-xs tabular-nums text-neutral-500">
          {sheet.rows.length.toLocaleString('en-SG')} {sheet.rows.length === 1 ? 'row' : 'rows'}
        </span>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={panelId}
          className="interactive inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--color-warm-border)] bg-white px-3 text-sm font-medium text-charcoal hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-50)]"
        >
          {open ? 'Hide rows' : 'Show rows'}
          <svg
            className={`size-4 text-neutral-400 transition-transform ${open ? 'rotate-180' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
          </svg>
        </button>
      </div>

      {open && (
        <div id={panelId}>
          {sheet.rows.length === 0 ? (
            <EmptyState bare title="No rows in this range" description="Widen the date range to see detail here." />
          ) : (
            <>
              {sheet.truncated && (
                <p className="border-b border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-5 py-2 text-xs text-neutral-500">
                  Showing the first {sheet.rows.length.toLocaleString('en-SG')} rows. Download the Excel for the full set.
                </p>
              )}
              <div className="max-h-[32rem] overflow-auto">
                <table className="w-full border-collapse text-sm">
                  <thead className="sticky top-0 z-10 bg-[var(--color-muted-bg)]">
                    <tr>
                      {sheet.columns.map((column) => {
                        const active = sort?.key === column.key;
                        const numeric = numericColumns.has(column.key);
                        return (
                          <th
                            key={column.key}
                            scope="col"
                            aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                            className={`border-b border-[var(--color-warm-border)] p-0 ${numeric ? 'text-right' : 'text-left'}`}
                          >
                            <button
                              type="button"
                              onClick={() => toggleSort(column.key)}
                              className={`interactive label-th flex w-full items-center gap-1 whitespace-nowrap px-4 py-2.5 hover:text-charcoal ${numeric ? 'justify-end' : 'justify-start'}`}
                            >
                              {column.label}
                              <span aria-hidden className={`text-[10px] ${active ? 'text-[var(--color-primary-accessible)]' : 'text-neutral-300'}`}>
                                {active && sort.direction === 'desc' ? '▼' : '▲'}
                              </span>
                            </button>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, rowIndex) => (
                      <tr
                        // Sheet rows carry no id, so identity comes from the row's own
                        // cells with the position as a tiebreaker for true duplicates.
                        key={`${sheet.columns.map((c) => cellText(row[c.key])).join('|')}#${rowIndex}`}
                        className="border-b border-[var(--color-warm-border)] transition-colors last:border-b-0 hover:bg-[var(--color-muted-bg)]"
                      >
                        {sheet.columns.map((column) => (
                          <td
                            key={column.key}
                            className={`whitespace-nowrap px-4 py-2 text-neutral-600 ${
                              numericColumns.has(column.key) ? 'text-right tabular-nums' : 'text-left'
                            }`}
                          >
                            {cellText(row[column.key])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
