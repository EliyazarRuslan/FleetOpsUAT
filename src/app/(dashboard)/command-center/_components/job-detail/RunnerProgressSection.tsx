'use client';

import { useState } from 'react';
import ScopeProgress from '@/components/command-center/ScopeProgress';
import type { DetailingJob } from '../../_lib/types';

interface RunnerProgressSectionProps {
  jobId: string;
  workshopScopes: NonNullable<DetailingJob['workshopScopes']>;
  latestJobRef: string | null | undefined;
}

/**
 * Runner progress — manager-side view of handoff status. Collapsed by
 * default: the link feed can run long; expand on demand.
 */
export default function RunnerProgressSection({ jobId, workshopScopes, latestJobRef }: RunnerProgressSectionProps) {
  const [runnerCollapsed, setRunnerCollapsed] = useState(true);
  return (
    <div className="mt-4 rounded-lg border border-neutral-200 overflow-hidden">
      <div className={`bg-neutral-50 px-4 py-2 flex items-center justify-between gap-2 ${runnerCollapsed ? '' : 'border-b border-neutral-200'}`}>
        <button
          type="button"
          onClick={() => setRunnerCollapsed((c) => !c)}
          aria-expanded={!runnerCollapsed}
          aria-controls={`runner-progress-${jobId}`}
          className="interactive flex min-w-0 items-baseline gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40"
        >
          <svg className={`size-3 shrink-0 self-center text-neutral-400 transition-transform ${runnerCollapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          <h4 className="text-xs font-semibold text-charcoal">CCR/SRT Progress</h4>
          {latestJobRef && (
            <span className="font-mono text-2xs font-semibold tracking-wider text-neutral-500 truncate">
              · {latestJobRef}
            </span>
          )}
        </button>
      </div>
      {!runnerCollapsed && (
        <div id={`runner-progress-${jobId}`} className="px-4 py-3">
          <ScopeProgress jobId={jobId} workshopScopes={workshopScopes} />
        </div>
      )}
    </div>
  );
}
