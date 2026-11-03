'use client';

import { cn } from '@/lib/utils';
import type { ReportGroupMeta, ReportMeta } from '../_lib/reportCatalog';
import ReportRow from './ReportRow';

export interface ReportRowActions {
  downloadingKey: string | null;
  disabled: boolean;
  disabledReason?: string;
  onDownload: (report: ReportMeta) => void;
  /** Builds the dashboard link for a report, range included. */
  dashboardHref: (report: ReportMeta) => string | undefined;
}

interface ReportGroupProps extends ReportRowActions {
  group: ReportGroupMeta;
  reports: ReportMeta[];
  /** The first band drops its top rule — the card border already draws one. */
  first: boolean;
}

/** A light group band followed by its report rows. */
export default function ReportGroup({ group, reports, first, downloadingKey, disabled, disabledReason, onDownload, dashboardHref }: ReportGroupProps) {
  const headingId = `reports-group-${group.id}`;
  return (
    <section aria-labelledby={headingId}>
      <header className={cn('group-band flex min-w-0 items-baseline gap-2 px-5 py-2', first && 'border-t-0!')}>
        <h2 id={headingId} className="group-band-label shrink-0">
          {group.title}
        </h2>
        <span className="group-band-count shrink-0">{reports.length}</span>
        <p className="hidden min-w-0 truncate text-xs text-neutral-500 md:block">{group.blurb}</p>
      </header>

      <ul>
        {reports.map((report) => (
          <ReportRow
            key={report.key}
            report={report}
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
