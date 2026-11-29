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
    <section className="cc-card overflow-hidden">
      <button
        type="button"
        onClick={() => setRunnerCollapsed((c) => !c)}
        aria-expanded={!runnerCollapsed}
        aria-controls={`runner-progress-${jobId}`}
        className={`interactive flex w-full min-w-0 items-center gap-3 px-4 py-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink ${runnerCollapsed ? '' : 'border-b border-[var(--color-warm-border)]'}`}
      >
        <span aria-hidden="true" className="cc-chevron">
          <svg className={`size-3.5 transition-transform ${runnerCollapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="m9 18 6-6-6-6" />
          </svg>
        </span>
        <h4 className="cc-panel-title">CCR/SRT progress</h4>
        {latestJobRef && <span className="cc-caption truncate tabular-nums">{latestJobRef}</span>}
      </button>
      {!runnerCollapsed && (
        <div id={`runner-progress-${jobId}`} className="px-4 py-3">
          <ScopeProgress jobId={jobId} workshopScopes={workshopScopes} />
        </div>
      )}
    </section>
  );
}
