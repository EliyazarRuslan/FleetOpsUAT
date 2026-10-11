'use client';

import Link from 'next/link';
import type { ReportMeta } from '../_lib/reportCatalog';
import ExcelIconButton from './ExcelIconButton';

interface ReportRowProps {
  report: ReportMeta;
  downloading: boolean;
  disabled: boolean;
  disabledReason?: string;
  onDownload: () => void;
  /** Present only for reports with a dashboard, already carrying the range. */
  dashboardHref?: string;
}

function ReportText({ report }: { report: ReportMeta }) {
  return (
    <>
      <span className="block truncate text-base font-medium text-charcoal">{report.label}</span>
      <span className="block truncate text-sm text-neutral-500" title={report.description}>
        {report.description}
      </span>
    </>
  );
}

/**
 * One report. Where a dashboard exists the whole row opens it: the name cell is
 * a real link whose ::after stretches over the row (so the row is one tab stop
 * and Enter works natively), and the Excel button sits above that overlay
 * rather than inside the link.
 */
export default function ReportRow({ report, downloading, disabled, disabledReason, onDownload, dashboardHref }: ReportRowProps) {
  return (
    <li
      className={`relative flex items-center gap-3 border-b border-[var(--color-warm-border)] px-5 py-3 last:border-b-0 ${
        dashboardHref ? 'transition-colors hover:bg-[var(--color-muted-bg)]' : ''
      }`}
    >
      {dashboardHref ? (
        <Link
          href={dashboardHref}
          className="min-w-0 flex-1 outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[var(--color-primary)]"
        >
          <ReportText report={report} />
        </Link>
      ) : (
        <div className="min-w-0 flex-1">
          <ReportText report={report} />
        </div>
      )}

      <ExcelIconButton
        className="relative z-[1]"
        reportLabel={report.label}
        downloading={downloading}
        disabled={disabled}
        disabledReason={disabledReason}
        onClick={onDownload}
      />

      {dashboardHref && (
        <svg className="size-4 shrink-0 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
        </svg>
      )}
    </li>
  );
}
