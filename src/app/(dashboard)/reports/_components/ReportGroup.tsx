'use client';

import ReportRow, { type ReportMeta } from './ReportRow';

interface ReportGroupProps {
  eyebrow: string;
  title: string;
  blurb: string;
  reports: ReportMeta[];
  downloadingKey: string | null;
  disabled: boolean;
  disabledReason?: string;
  onDownload: (report: ReportMeta) => void;
  /** Builds the dashboard link for a report, range included. */
  dashboardHref: (report: ReportMeta) => string | undefined;
}

/**
 * A titled band of reports. The gold-accented header band is the Command
 * Center panel treatment (DESIGN_SYSTEM §6) — it gives the two groups real
 * separation without turning the page into a card grid.
 */
export default function ReportGroup({
  eyebrow,
  title,
  blurb,
  reports,
  downloadingKey,
  disabled,
  disabledReason,
  onDownload,
  dashboardHref,
}: ReportGroupProps) {
  return (
    <section className="card overflow-hidden" aria-labelledby={`${eyebrow.toLowerCase().replace(/\s+/g, '-')}-heading`}>
      <header className="border-b-[3px] border-[var(--color-primary)] bg-[var(--color-band-bg)] px-5 py-4 text-[var(--color-band-fg)]">
        <p className="text-xs font-semibold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">{eyebrow}</p>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id={`${eyebrow.toLowerCase().replace(/\s+/g, '-')}-heading`} className="text-lg font-semibold">
            {title}
          </h2>
          <span className="text-xs tabular-nums text-[var(--color-band-fg-muted)]">
            {reports.length} {reports.length === 1 ? 'report' : 'reports'}
          </span>
        </div>
        <p className="mt-1 max-w-2xl text-sm text-[var(--color-band-fg-muted)]">{blurb}</p>
      </header>

      <ul className="divide-y-0">
        {reports.map((report, index) => (
          <ReportRow
            key={report.key}
            report={report}
            index={index + 1}
            downloading={downloadingKey === report.key}
            disabled={disabled}
            disabledReason={disabledReason}
            onDownload={() => onDownload(report)}
            dashboardHref={dashboardHref(report)}
          />
        ))}
      </ul>
    </section>
  );
}
