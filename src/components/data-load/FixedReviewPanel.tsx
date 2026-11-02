'use client';

import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';

/* ----------------------------------------------------------------------------
 * FixedReviewPanel — step 2 of FixedUploadSection: per-sheet counts + a sample
 * of parsed rows, with the commit action. Presentational; the parent owns the
 * file, preview data, and the commit/back handlers.
 * -------------------------------------------------------------------------- */

interface PreviewTab {
  name: string;
  rows: number;
  skipped: number;
  detail?: string;
}

export interface PreviewData {
  tabs: PreviewTab[];
  totalRows: number;
  newCount?: number;
  updateCount?: number;
  sample: { headers: string[]; rows: string[][] };
}

interface FixedReviewPanelProps {
  fileName?: string;
  preview: PreviewData;
  /** Short line describing the import semantics, shown in the warning callout. */
  commitNote: string;
  committing: boolean;
  onCommit: () => void;
  onBack: () => void;
}

export default function FixedReviewPanel({ fileName, preview, commitNote, committing, onCommit, onBack }: FixedReviewPanelProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-[var(--color-warm-border)] bg-muted-bg px-4 py-3 text-sm">
        <span className="font-semibold text-ink">{fileName}</span>
        <span className="text-neutral-400" aria-hidden>·</span>
        <span className="text-neutral-600">{preview.totalRows.toLocaleString('en-SG')} rows</span>
        {preview.newCount != null && (
          <>
            <span className="text-neutral-400" aria-hidden>·</span>
            <span className="text-[var(--status-success-fg)]">{preview.newCount.toLocaleString('en-SG')} new</span>
          </>
        )}
        {preview.updateCount != null && (
          <>
            <span className="text-neutral-400" aria-hidden>·</span>
            <span className="text-[var(--status-info-fg)]">{preview.updateCount.toLocaleString('en-SG')} will update</span>
          </>
        )}
      </div>

      {/* Per-sheet breakdown */}
      <div className="card overflow-hidden p-0">
        <div className="border-b border-neutral-100 bg-neutral-50/60 px-4 py-2.5">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-neutral-500">Sheets detected</p>
        </div>
        <div className="divide-y divide-neutral-100">
          {preview.tabs.map((t) => (
            <div key={t.name} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">{t.name}</p>
                {t.detail && <p className="text-xs text-neutral-500 mt-0.5">{t.detail}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <StatusBadge tone="info" size="sm">{t.rows.toLocaleString('en-SG')} rows</StatusBadge>
                {t.skipped > 0 && <StatusBadge tone="neutral" size="sm">{t.skipped.toLocaleString('en-SG')} skipped</StatusBadge>}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Sample rows */}
      {preview.sample.rows.length > 0 && (
        <div className="card overflow-hidden p-0">
          <div className="border-b border-neutral-100 bg-neutral-50/60 px-4 py-2.5">
            <p className="text-xs font-semibold uppercase tracking-[0.06em] text-neutral-500">
              Sample · first {preview.sample.rows.length} rows
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-neutral-100 text-left">
                  {preview.sample.headers.map((h) => (
                    <th key={h} className="whitespace-nowrap px-4 py-2 text-xs font-semibold text-ink">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-50">
                {/* row[0] is the vehicle plate — the parsers dedupe by plate, so it's unique. */}
                {preview.sample.rows.map((row) => (
                  <tr key={row[0]} className="hover:bg-neutral-50/50">
                    {row.map((cell, ci) => (
                      <td key={preview.sample.headers[ci] ?? ci} className="whitespace-nowrap px-4 py-2 text-neutral-600">
                        {cell || <span className="text-neutral-300">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="flex items-start gap-3 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/60 px-4 py-3">
        <svg className="size-5 shrink-0 text-[var(--status-warning-fg)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
        </svg>
        <p className="text-xs text-[var(--status-warning-fg)]">{commitNote}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="primary"
          onClick={onCommit}
          loading={committing}
          disabled={committing || preview.totalRows === 0}
        >
          {committing ? 'Importing…' : `Import ${preview.totalRows.toLocaleString('en-SG')} rows`}
        </Button>
        <Button type="button" variant="command" onClick={onBack} disabled={committing}>
          Back
        </Button>
      </div>
    </div>
  );
}
