'use client';

import Link from 'next/link';
import Spinner from '@/components/ui/spinner';

export interface ReportMeta {
  key: string;
  group: 'management' | 'manager';
  label: string;
  description: string;
  /** Set when the report ships an interactive dashboard as well as the workbook. */
  hasDashboard?: boolean;
}

interface ReportRowProps {
  report: ReportMeta;
  index: number;
  downloading: boolean;
  disabled: boolean;
  disabledReason?: string;
  onDownload: () => void;
  /** Present only for reports with a dashboard, already carrying the range. */
  dashboardHref?: string;
}

/**
 * One report — an editorial list row rather than a card in a grid: the label
 * carries the weight, the description sits quietly under it, and the affordances
 * sit on the right where the eye lands last. Where a report has a dashboard,
 * that is the primary action and the workbook is the secondary one.
 */
export default function ReportRow({
  report,
  index,
  downloading,
  disabled,
  disabledReason,
  onDownload,
  dashboardHref,
}: ReportRowProps) {
  return (
    <li className="group flex flex-col gap-3 border-b border-[var(--color-warm-border)] px-5 py-4 transition-colors last:border-b-0 hover:bg-[var(--color-muted-bg)] sm:flex-row sm:items-center sm:gap-5">
      <span
        aria-hidden
        className="hidden w-7 shrink-0 text-right text-xs font-semibold tabular-nums text-neutral-300 transition-colors group-hover:text-[var(--color-primary-accessible)] sm:block"
      >
        {String(index).padStart(2, '0')}
      </span>

      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-ink">{report.label}</p>
        <p className="mt-0.5 text-sm text-neutral-500">{report.description}</p>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {dashboardHref && (
          <Link
            href={dashboardHref}
            title={`Open the ${report.label} dashboard`}
            className="interactive inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-[var(--color-primary)] px-3 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-dark)]"
          >
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
            </svg>
            Dashboard
          </Link>
        )}

        <button
          type="button"
          onClick={onDownload}
          disabled={disabled || downloading}
          title={disabled ? disabledReason : `Download ${report.label} as Excel`}
          className="interactive inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[var(--color-warm-border)] bg-surface-raised px-3 text-sm font-medium text-ink hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-50)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-[var(--color-warm-border)] disabled:hover:bg-surface-raised"
        >
          {downloading ? (
            <Spinner size="sm" />
          ) : (
            <svg className="size-4 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
            </svg>
          )}
          {downloading ? 'Preparing' : 'Excel'}
        </button>
      </div>
    </li>
  );
}
