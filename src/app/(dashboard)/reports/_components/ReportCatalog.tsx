'use client';

import { useMemo } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import { filterReports, groupReports, type ReportMeta } from '../_lib/reportCatalog';
import ReportGroup, { type ReportRowActions } from './ReportGroup';

interface ReportCatalogProps extends ReportRowActions {
  reports: ReportMeta[];
  query: string;
  onClearQuery: () => void;
}

/** Both report groups in one panel, narrowed by the search box. */
export default function ReportCatalog({ reports, query, onClearQuery, ...actions }: ReportCatalogProps) {
  const groups = useMemo(() => groupReports(filterReports(reports, query)), [reports, query]);

  if (groups.length === 0) {
    return (
      <EmptyState
        compact
        title="No reports match"
        description={`Nothing found for “${query.trim()}”`}
        action={
          <button
            type="button"
            onClick={onClearQuery}
            className="interactive touch-hit rounded-md text-sm font-medium text-[var(--color-primary-accessible)] hover:underline"
          >
            Clear search
          </button>
        }
      />
    );
  }

  return (
    <div className="card overflow-hidden">
      {groups.map(({ group, reports: groupRows }, index) => (
        <ReportGroup key={group.id} group={group} reports={groupRows} first={index === 0} {...actions} />
      ))}
    </div>
  );
}
